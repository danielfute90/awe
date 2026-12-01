// =====================================================================
// Le CV de l'utilisateur (étage C).
//
// Le PDF est lu UNE fois par Claude, qui le transcrit fidèlement en texte
// structuré. Seul ce texte est conservé (dans users.cv_texte) : c'est la
// source de vérité sur le parcours de l'utilisateur pour toutes les
// analyses de candidature. Rien n'y est ajouté, reformulé à la hausse ou deviné.
// =====================================================================
import Anthropic from "@anthropic-ai/sdk";
import { eq } from "drizzle-orm";
import { config } from "../config.js";
import { db, users } from "../db/index.js";
import { journaliser } from "./journal.js";

/** Au-delà, on refuse (un CV fait rarement plus de quelques centaines de Ko). */
export const TAILLE_MAX_CV = 5 * 1024 * 1024;
const LONGUEUR_MAX_TEXTE = 20_000;

// Client Claude remplaçable (les tests utilisent un faux, sans appel payant).
type Createur = (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message>;
let faux: Createur | null = null;
export function utiliserFauxClaudeCv(f: Createur | null) {
  faux = f;
}
export const appelerClaude: Createur = (params) =>
  faux ? faux(params) : new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }).messages.create(params);
export const claudeDisponible = () => Boolean(config.ANTHROPIC_API_KEY || faux);

/**
 * Demande à Claude de rendre son résultat via UN outil précis (ex. rendre_brouillons),
 * et insiste si besoin, au lieu d'abandonner au premier raté :
 *   - réponse coupée (max_tokens, souvent à cause de la réflexion) → on recommence avec moins de réflexion ;
 *   - réponse en texte sans appel de l'outil → on lui demande de l'appeler ;
 *   - format invalide → on lui renvoie l'erreur pour qu'il corrige.
 * Lève une erreur au message clair si rien n'aboutit après 3 essais.
 */
export async function demanderOutil<T>(
  params: Anthropic.MessageCreateParamsNonStreaming,
  nom: string,
  schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } } },
) {
  const messages = [...params.messages];
  let reglages: Partial<Anthropic.MessageCreateParamsNonStreaming> = {};
  const usage = { tokensIn: 0, tokensOut: 0 };
  let dernierArret = "inconnu";
  for (let essai = 1; essai <= 3; essai++) {
    const retour = await appelerClaude({ ...params, ...reglages, messages });
    usage.tokensIn += retour.usage.input_tokens + (retour.usage.cache_read_input_tokens ?? 0) + (retour.usage.cache_creation_input_tokens ?? 0);
    usage.tokensOut += retour.usage.output_tokens;
    dernierArret = retour.stop_reason ?? "inconnu";

    const appel = retour.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === nom);
    if (appel) {
      const lu = schema.safeParse(appel.input);
      if (lu.success) return { resultat: lu.data, usage };
      const probleme = lu.error.issues[0];
      messages.push({ role: "assistant", content: retour.content });
      messages.push({
        role: "user",
        content: [{ type: "tool_result", tool_use_id: appel.id, is_error: true, content: `Format invalide (${probleme?.path.join(".")} : ${probleme?.message}). Rappelle ${nom} avec un format correct.` }],
      });
      continue;
    }
    if (retour.stop_reason === "max_tokens") {
      // Coupé avant la fin : on recommence en réfléchissant moins (la réflexion consomme la place).
      reglages = { output_config: { effort: "low" } };
      continue;
    }
    if (retour.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: retour.content });
      continue;
    }
    if (retour.stop_reason === "refusal") break;
    messages.push({ role: "assistant", content: retour.content });
    messages.push({ role: "user", content: `Tu n'as pas appelé l'outil ${nom}. Appelle-le maintenant avec ton résultat complet.` });
  }
  throw new Error(`Claude n'a pas rendu « ${nom} » (dernier arrêt : ${dernierArret})`);
}

const CONSIGNES = `Tu transcris un CV en texte, pour qu'un assistant puisse ensuite comparer ce parcours aux critères d'offres (bourses, stages, concours...).
Règles absolues :
- Recopie fidèlement ce qui est écrit : intitulés, établissements, entreprises, dates, chiffres, outils.
- N'ajoute RIEN, ne déduis rien, n'embellis rien. Si une information n'est pas dans le CV, elle n'apparaît pas.
- Organise sous ces titres (seulement ceux qui ont du contenu) : IDENTITÉ (sans adresse ni téléphone), FORMATION, EXPÉRIENCES, COMPÉTENCES, LANGUES, PROJETS ET RÉALISATIONS, PUBLICATIONS, CERTIFICATIONS, PRIX, ENGAGEMENTS, AUTRES.
- Texte brut, une ligne par élément, en commençant chaque élément par « - ».
Si le document n'est pas un CV, réponds seulement : PAS_UN_CV`;

export class ErreurCv extends Error {}

/** Lit un CV en PDF et enregistre sa transcription. Renvoie le texte. */
export async function enregistrerCvPdf(userId: number, pdf: Buffer) {
  if (pdf.length > TAILLE_MAX_CV) throw new ErreurCv("Ton CV dépasse 5 Mo : envoie une version plus légère.");
  if (pdf.subarray(0, 4).toString() !== "%PDF") throw new ErreurCv("Ce fichier n'est pas un PDF.");
  if (!claudeDisponible()) throw new ErreurCv("Je ne peux pas lire de PDF sans ANTHROPIC_API_KEY.");

  const debut = Date.now();
  const retour = await appelerClaude({
    model: config.ANTHROPIC_MODEL_FAST,
    max_tokens: 8000,
    system: CONSIGNES,
    messages: [
      {
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") } },
          { type: "text", text: "Transcris ce CV selon les règles." },
        ],
      },
    ],
  });
  await journaliser({
    userId,
    tacheId: `cv-${Date.now()}`,
    etape: 0,
    outil: "lecture du CV",
    resultatResume: "CV transcrit",
    dureeMs: Date.now() - debut,
    tokensIn: retour.usage.input_tokens,
    tokensOut: retour.usage.output_tokens,
  });

  const texte = retour.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!texte || texte.startsWith("PAS_UN_CV")) throw new ErreurCv("Ce document ne ressemble pas à un CV.");
  return enregistrerCvTexte(userId, texte);
}

/** Enregistre (ou remplace) le CV sous forme de texte. */
export async function enregistrerCvTexte(userId: number, texte: string) {
  const propre = texte.trim().slice(0, LONGUEUR_MAX_TEXTE);
  await db.update(users).set({ cvTexte: propre, cvMisAJour: new Date() }).where(eq(users.id, userId));
  return propre;
}

export async function supprimerCv(userId: number) {
  await db.update(users).set({ cvTexte: null, cvMisAJour: null }).where(eq(users.id, userId));
}
