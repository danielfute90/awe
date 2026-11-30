// =====================================================================
// Rédaction d'un dossier de candidature (étage D).
//
//   1. Rédaction : lettre de motivation (si utile) et une réponse par question
//      du formulaire, à partir du CV, du profil, de l'analyse et des informations
//      que l'utilisateur donne lui-même. Une information absente n'est JAMAIS
//      inventée : elle devient un trou visible « [À COMPLÉTER : ...] ».
//   2. Vérification de cohérence, en deux contrôles :
//      - par Claude : chaque affirmation est-elle prouvée par le CV ou par
//        l'utilisateur ? dates et noms cohérents d'un texte à l'autre ?
//      - par le code (infaillible) : trous restants, date limite proche,
//        documents exigés encore à préparer.
//   3. Les brouillons sont mis en PDF (page Documents + Telegram).
// =====================================================================
import type Anthropic from "@anthropic-ai/sdk";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { config } from "../config.js";
import { brouillons, candidatureHistorique, candidatures, db, users } from "../db/index.js";
import { analyseDe, type Analyse } from "./analyse.js";
import { appelerClaude } from "./cv.js";
import { emettre } from "./events.js";
import { journaliser } from "./journal.js";
import { creerPdf } from "./pdf.js";

export const TROU = "[À COMPLÉTER";

export const Brouillon = z.object({
  lettre_motivation: z.string().nullable(),
  reponses: z.array(z.object({ question: z.string(), reponse: z.string() })),
  a_completer: z.array(z.string()),
});
export type Brouillon = z.infer<typeof Brouillon>;

const Probleme = z.object({ gravite: z.enum(["bloquant", "a_corriger", "conseil"]), texte: z.string() });
export const Verification = z.object({
  affirmations_non_prouvees: z.array(z.string()),
  problemes: z.array(Probleme),
});
export type Verification = z.infer<typeof Verification>;

const OUTIL_BROUILLONS: Anthropic.Tool = {
  name: "rendre_brouillons",
  description: "Rend les brouillons du dossier. Appelle cet outil UNE fois.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["lettre_motivation", "reponses", "a_completer"],
    properties: {
      lettre_motivation: { type: ["string", "null"], description: "Lettre complète, ou null si l'offre n'en demande pas et que l'utilisateur n'en a pas demandé." },
      reponses: {
        type: "array",
        description: "Une réponse par question du formulaire.",
        items: { type: "object", additionalProperties: false, required: ["question", "reponse"], properties: { question: { type: "string" }, reponse: { type: "string" } } },
      },
      a_completer: { type: "array", items: { type: "string" }, description: "Chaque information manquante que l'utilisateur doit fournir (une par trou [À COMPLÉTER])." },
    },
  },
};

const OUTIL_VERIFICATION: Anthropic.Tool = {
  name: "rendre_verification",
  description: "Rend le résultat de la vérification. Appelle cet outil UNE fois.",
  strict: true,
  input_schema: {
    type: "object",
    additionalProperties: false,
    required: ["affirmations_non_prouvees", "problemes"],
    properties: {
      affirmations_non_prouvees: {
        type: "array",
        items: { type: "string" },
        description: "Chaque phrase des brouillons qui affirme une expérience, compétence, formation, réalisation ou chiffre ABSENT du CV et des informations de l'utilisateur.",
      },
      problemes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["gravite", "texte"],
          properties: {
            gravite: { type: "string", enum: ["bloquant", "a_corriger", "conseil"] },
            texte: { type: "string", description: "Incohérence de dates ou de noms, critère non traité, longueur excessive, ton inadapté..." },
          },
        },
      },
    },
  },
};

function sources(profil: string | null, cv: string | null, infos: string | null) {
  return `<profil>
${profil ?? "(pas de profil)"}
</profil>

<cv>
${cv ?? "(CV NON FOURNI)"}
</cv>

<informations_donnees_par_l_utilisateur>
${infos?.trim() || "(aucune)"}
</informations_donnees_par_l_utilisateur>`;
}

/** Lit l'appel d'outil attendu dans la réponse de Claude. */
function lireOutil<T>(retour: Anthropic.Message, nom: string, schema: z.ZodType<T>): T {
  const appel = retour.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use" && b.name === nom);
  const lu = appel && schema.safeParse(appel.input);
  if (!lu?.success) throw new Error(`réponse illisible (${nom})`);
  return lu.data;
}

/** Les contrôles faits par le code : ils ne dépendent pas du modèle, donc ne peuvent pas être oubliés. */
export function controlesAutomatiques(b: Brouillon, analyse: Analyse | null, dateLimite: string | null, aujourdhui: string): Verification["problemes"] {
  const problemes: Verification["problemes"] = [];
  const textes = [b.lettre_motivation ?? "", ...b.reponses.map((r) => r.reponse)].join("\n");
  const trous = textes.split(TROU).length - 1;
  if (trous > 0) problemes.push({ gravite: "bloquant", texte: `${trous} information(s) à compléter avant l'envoi (repère « ${TROU} »).` });
  if (dateLimite) {
    const jours = Math.round((Date.parse(`${dateLimite}T00:00:00Z`) - Date.parse(`${aujourdhui}T00:00:00Z`)) / 86_400_000);
    if (jours < 0) problemes.push({ gravite: "bloquant", texte: "La date limite est dépassée." });
    else if (jours <= 3) problemes.push({ gravite: "bloquant", texte: `Date limite dans ${jours} jour(s) : envoie le dossier au plus vite.` });
  }
  for (const d of analyse?.documents_exiges ?? []) {
    if (d.dans_le_cv === "a_fournir") problemes.push({ gravite: "a_corriger", texte: `Document à préparer : ${d.document}.` });
  }
  return problemes;
}

/** Les brouillons mis en forme pour le PDF (« # » = intertitre, « - » = puce). */
export function texteDuPdf(titre: string, b: Brouillon, v: Verification) {
  const parties: string[] = [];
  if (b.lettre_motivation) parties.push(`# Lettre de motivation\n${b.lettre_motivation}`);
  if (b.reponses.length) parties.push(`# Réponses au formulaire\n${b.reponses.map((r, i) => `Question ${i + 1} : ${r.question}\n${r.reponse}`).join("\n\n")}`);
  if (b.a_completer.length) parties.push(`# À compléter par toi\n${b.a_completer.map((x) => `- ${x}`).join("\n")}`);
  const pb = [...v.affirmations_non_prouvees.map((a) => `- Non prouvé par ton CV : ${a}`), ...v.problemes.map((p) => `- ${p.gravite === "bloquant" ? "BLOQUANT" : p.gravite === "a_corriger" ? "À corriger" : "Conseil"} : ${p.texte}`)];
  parties.push(`# Vérification du dossier\n${pb.length ? pb.join("\n") : "Aucun problème repéré."}`);
  return `Brouillons pour : ${titre}\n\n${parties.join("\n\n")}`;
}

/** Résumé court de la vérification (pour Telegram et l'outil). */
export function resumeVerification(v: Verification) {
  const bloquants = v.problemes.filter((p) => p.gravite === "bloquant").length + v.affirmations_non_prouvees.length;
  if (bloquants === 0 && v.problemes.length === 0) return "Vérification : aucun problème repéré.";
  const lignes = [
    ...v.affirmations_non_prouvees.map((a) => `- Non prouvé par ton CV (à retirer ou à justifier) : ${a}`),
    ...v.problemes.map((p) => `- ${p.gravite === "bloquant" ? "BLOQUANT" : p.gravite === "a_corriger" ? "À corriger" : "Conseil"} : ${p.texte}`),
  ];
  return `Vérification : ${bloquants} point(s) bloquant(s).\n${lignes.join("\n")}`;
}

/**
 * Rédige le dossier, le vérifie et le met en PDF.
 * "infos" : ce que l'utilisateur ajoute lui-même (ex. « mon stage à l'INRAB en 2025 »).
 * Renvoie null si la candidature n'est pas à cet utilisateur.
 */
export async function preparerDossier(userId: number, candidatureId: number, infos: string | null = null) {
  const [ligne] = await db
    .select({ c: candidatures, profil: users.profil, cv: users.cvTexte, fuseau: users.fuseau, prenom: users.prenom })
    .from(candidatures)
    .innerJoin(users, eq(users.id, candidatures.userId))
    .where(and(eq(candidatures.id, candidatureId), eq(candidatures.userId, userId)))
    .limit(1);
  if (!ligne) return null;
  const { c } = ligne;
  const analyse = await analyseDe(candidatureId);
  const aujourdhui = new Intl.DateTimeFormat("fr-CA", { timeZone: ligne.fuseau }).format(new Date());
  const debut = Date.now();
  const offre = `Offre : ${c.titre}${c.organisme ? ` (${c.organisme})` : ""}\nAnalyse de l'offre : ${analyse ? JSON.stringify(analyse) : "(pas encore d'analyse)"}`;

  // 1. Rédaction.
  const redaction = await appelerClaude({
    model: config.ANTHROPIC_MODEL,
    max_tokens: 8000,
    system: `Tu rédiges les brouillons d'un dossier de candidature pour ${ligne.prenom}, en français (ou en anglais si l'offre est en anglais).
${sources(ligne.profil, ligne.cv, infos)}

Règles absolues :
- Tu utilises UNIQUEMENT le CV, le profil et les informations données par l'utilisateur. Tu n'inventes JAMAIS une expérience, une compétence, une formation, une réalisation, un chiffre, un nom ou une date.
- Quand une réponse a besoin d'une information que tu n'as pas, écris « ${TROU} : ce qu'il faut ] » à cet endroit, et ajoute-la à a_completer.
- Tu ne grossis rien : « participé à » reste « participé à », un projet étudiant reste un projet étudiant.
- Réponds à chaque question du formulaire repérée dans l'analyse ; écris une lettre de motivation si l'offre en demande une (ou si aucune question n'est connue).
- Style : sobre, précis, concret, adapté aux critères de sélection. Pas de formules creuses.
Termine en appelant rendre_brouillons.`,
    tools: [OUTIL_BROUILLONS],
    messages: [{ role: "user", content: offre }],
  });
  const brouillon = lireOutil(redaction, OUTIL_BROUILLONS.name, Brouillon);

  // 2. Vérification de cohérence (un autre appel, qui relit avec un œil critique).
  const relecture = await appelerClaude({
    model: config.ANTHROPIC_MODEL,
    max_tokens: 4000,
    system: `Tu vérifies un dossier de candidature avant envoi. Sois strict.
${sources(ligne.profil, ligne.cv, infos)}

1. Relève chaque phrase des brouillons qui affirme quelque chose d'ABSENT du CV et des informations de l'utilisateur (expérience, compétence, diplôme, réalisation, chiffre, nom, date). Les trous « ${TROU} » ne comptent pas.
2. Relève les incohérences (dates, noms, intitulés différents d'un texte à l'autre), les critères de sélection non traités, ce qui est trop long ou hors sujet.
Termine en appelant rendre_verification.`,
    tools: [OUTIL_VERIFICATION],
    messages: [{ role: "user", content: `${offre}\n\nBROUILLONS À VÉRIFIER :\n${JSON.stringify(brouillon)}` }],
  });
  const verification = lireOutil(relecture, OUTIL_VERIFICATION.name, Verification);
  verification.problemes.unshift(...controlesAutomatiques(brouillon, analyse, c.dateLimite, aujourdhui));

  // 3. PDF + rangement.
  const pdf = await creerPdf(userId, `Dossier - ${c.titre}`.slice(0, 120), texteDuPdf(c.titre, brouillon, verification), ligne.fuseau);
  const valeurs = { contenu: JSON.stringify(brouillon), verification: JSON.stringify(verification), documentId: pdf.id };
  await db
    .insert(brouillons)
    .values({ candidatureId, ...valeurs })
    .onConflictDoUpdate({ target: brouillons.candidatureId, set: { ...valeurs, createdAt: new Date() } });
  await db.insert(candidatureHistorique).values({ candidatureId, texte: "Brouillons du dossier préparés et vérifiés." });
  const u = (r: Anthropic.Message) => r.usage.input_tokens + (r.usage.cache_read_input_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0);
  await journaliser({
    userId,
    tacheId: `dossier-${candidatureId}`,
    etape: 0,
    outil: "rédaction du dossier",
    resultatResume: `${brouillon.reponses.length} réponse(s), ${brouillon.a_completer.length} trou(s), ${verification.affirmations_non_prouvees.length} affirmation(s) non prouvée(s)`,
    dureeMs: Date.now() - debut,
    tokensIn: u(redaction) + u(relecture),
    tokensOut: redaction.usage.output_tokens + relecture.usage.output_tokens,
  });
  emettre(userId, { type: "candidatures" });
  return { brouillon, verification, documentId: pdf.id };
}

/** Les derniers brouillons d'une candidature (null s'il n'y en a pas). */
export async function brouillonsDe(candidatureId: number) {
  const [b] = await db.select().from(brouillons).where(eq(brouillons.candidatureId, candidatureId)).limit(1);
  if (!b) return null;
  return {
    brouillon: Brouillon.parse(JSON.parse(b.contenu)),
    verification: b.verification ? Verification.parse(JSON.parse(b.verification)) : null,
    documentId: b.documentId,
    createdAt: b.createdAt,
  };
}
