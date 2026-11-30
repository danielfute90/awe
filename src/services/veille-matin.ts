// =====================================================================
// La veille du matin : chaque jour, à partir de 7 h (heure locale de
// l'utilisateur), Awé lance la recherche d'opportunités puis envoie
// un résumé sur Telegram (et dans la conversation du site).
//
// Appelée chaque minute par l'horloge des rappels (services/rappels.ts).
// "À partir de 7 h" plutôt que "à 7 h pile" : si le serveur était arrêté
// à 7 h, la veille est rattrapée dès qu'il redémarre.
// Une veille déjà faite aujourd'hui (trace dans le journal) n'est jamais relancée.
// =====================================================================
import { and, eq, gte, isNotNull, like } from "drizzle-orm";
import { debutDeJournee } from "./temps.js";
import { config } from "../config.js";
import { agentLogs, db, opportunites, users } from "../db/index.js";
import { log } from "../logger.js";
import { emettre } from "./events.js";
import { enregistrerMessage } from "./messages.js";
import { lireNewsletters, surveillanceHebdomadaire } from "./detection.js";
import { CATEGORIES, opportunitesNonEnvoyees, veilleDuJour, veillePossible, type Categorie } from "./opportunites.js";

export const HEURE_VEILLE = 7;
/** Telegram refuse les messages de plus de 4 096 caractères : on garde une marge. */
const TAILLE_MAX_MESSAGE = 3800;

const TITRES: Record<Categorie, string> = {
  stage: "STAGES",
  freelance: "MISSIONS FREELANCE",
  concours: "CONCOURS",
  hackathon: "HACKATHONS",
  evenement: "CONFÉRENCES ET FORUMS",
  entrepreneuriat: "ENTREPRENEURIAT",
  financement: "BOURSES ET FINANCEMENTS",
  formation: "FORMATIONS",
};

/** La date du jour (AAAA-MM-JJ) et l'heure, dans le fuseau de l'utilisateur. */
export function momentLocal(fuseau: string, maintenant = new Date()) {
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: fuseau }).format(maintenant);
  // formatToParts donne l'heure seule ("07"), sans le " h" du format français.
  const heure = Number(
    new Intl.DateTimeFormat("en-GB", { timeZone: fuseau, hour: "2-digit", hourCycle: "h23" })
      .formatToParts(maintenant)
      .find((p) => p.type === "hour")?.value,
  );
  return { jour, heure };
}

/** "2027-01-29" → "29/01/2027". */
const dateFr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "non indiquée");

type Opportunite = typeof opportunites.$inferSelect;

/** Une opportunité, présentée pour Telegram. */
export function presenter(o: Opportunite, numero: number) {
  const lignes = [`${numero}. ${o.titre}${o.organisme ? ` (${o.organisme})` : ""}`, o.resume];
  if (o.avantage) lignes.push(`Avantage : ${o.avantage}`);
  if (o.conditions) lignes.push(`Conditions : ${o.conditions}`);
  lignes.push(`Ouverture : ${dateFr(o.dateOuverture)} | Date limite : ${dateFr(o.dateLimite)}`);
  lignes.push(o.lien);
  return lignes.join("\n");
}

/** Un message du résumé, avec ses boutons Telegram (« Suivre 1 », « Suivre 2 »...). */
export type MessageResume = { texte: string; boutons: { texte: string; donnees: string }[] };

/**
 * Le résumé du matin, découpé en messages : un par catégorie (coupé en
 * plusieurs si trop long), précédé d'un message d'en-tête.
 * Sous chaque message, un bouton « Suivre n » par offre : un clic l'ajoute au suivi des candidatures.
 */
export function composerResume(liste: Opportunite[], jour: string): MessageResume[] {
  if (liste.length === 0) {
    return [{ texte: `Veille du ${dateFr(jour)} : rien de nouveau aujourd'hui. Je recommence demain matin.`, boutons: [] }];
  }
  const messages: MessageResume[] = [
    {
      texte: `Veille du ${dateFr(jour)} : ${liste.length} nouvelle(s) opportunité(s).\nTouche « Suivre » sous une offre qui t'intéresse : je l'ajoute à tes candidatures et je te rappelle la date limite.`,
      boutons: [],
    },
  ];
  for (const categorie of Object.keys(CATEGORIES) as Categorie[]) {
    const dansCategorie = liste.filter((o) => o.categorie === categorie);
    if (dansCategorie.length === 0) continue;
    let courant: MessageResume = { texte: `${TITRES[categorie]} (${dansCategorie.length})`, boutons: [] };
    dansCategorie.forEach((o, i) => {
      const bloc = presenter(o, i + 1);
      if (courant.texte.length + bloc.length + 2 > TAILLE_MAX_MESSAGE) {
        messages.push(courant);
        courant = { texte: `${TITRES[categorie]} (suite)`, boutons: [] };
      }
      courant.texte += `\n\n${bloc}`;
      courant.boutons.push({ texte: `Suivre ${i + 1}`, donnees: `opp:suivre:${o.id}` });
    });
    messages.push(courant);
  }
  return messages;
}

/** Les opportunités trouvées aujourd'hui (jour local de l'utilisateur), pour /opportunites. */
export async function opportunitesDuJour(userId: number, fuseau: string, maintenant = new Date()) {
  return db
    .select()
    .from(opportunites)
    .where(and(eq(opportunites.userId, userId), gte(opportunites.createdAt, debutDeJournee(fuseau, maintenant))))
    .orderBy(opportunites.categorie, opportunites.id);
}

/** Envoie le résumé (opportunités pas encore présentées), puis les marque comme envoyées. */
export async function envoyerResume(userId: number, jour: string) {
  const liste = await opportunitesNonEnvoyees(userId);
  for (const { texte, boutons } of composerResume(liste, jour)) {
    // Visible dans la conversation du site, mais hors de la mémoire de Claude (trop long, coûterait à chaque message).
    await enregistrerMessage(userId, "telegram", "assistant", texte, true);
    emettre(userId, { type: "notification", texte, boutons }); // le bot l'envoie sur Telegram, avec les boutons
  }
  for (const o of liste) await db.update(opportunites).set({ envoyee: true }).where(eq(opportunites.id, o.id));
  return liste.length;
}

/** A-t-on déjà fait la veille de ce jour pour cet utilisateur ? (trace dans le journal) */
async function dejaFaite(userId: number, jour: string) {
  const [trace] = await db
    .select({ id: agentLogs.id })
    .from(agentLogs)
    .where(and(eq(agentLogs.userId, userId), like(agentLogs.tacheId, `veille-${jour}`)))
    .limit(1);
  return Boolean(trace);
}

// Une veille dure 2 à 3 minutes : l'horloge (chaque minute) ne doit pas en relancer une en parallèle.
const enCours = new Set<number>();

/**
 * Appelée chaque minute. Pour chaque administrateur qui a un profil :
 * s'il est 7 h passées chez lui et que la veille du jour n'est pas faite, on la lance.
 * (Réservé à l'admin pour l'instant : chaque veille coûte environ 0,15 $.)
 */
export async function lancerVeillesDuMatin(maintenant = new Date()) {
  const lancees: Promise<void>[] = []; // rendues pour les tests (le serveur, lui, n'attend pas)
  if (config.DEMO || !veillePossible()) return lancees;
  const candidats = await db.select().from(users).where(and(eq(users.role, "admin"), isNotNull(users.profil)));
  for (const u of candidats) {
    const { jour, heure } = momentLocal(u.fuseau, maintenant);
    if (heure < HEURE_VEILLE || enCours.has(u.id) || (await dejaFaite(u.id, jour))) continue;

    enCours.add(u.id);
    log.info({ userId: u.id, jour }, "Veille du matin : démarrage");
    const veille = veilleDuJour(u, jour)
      .then(async ({ nouvelles, cout, erreurs }) => {
        // Étage F : les newsletters et alertes Gmail du jour rejoignent le résumé.
        const parEmail = await lireNewsletters(u.id, u.profil ?? "", jour);
        const envoyees = await envoyerResume(u.id, jour);
        log.info({ userId: u.id, nouvelles: nouvelles.length, parEmail: parEmail.length, envoyees, cout, erreurs }, "Veille du matin : terminée");
        // Étage F : offres suivies et programmes récurrents, revérifiés une fois par semaine.
        const surveillance = await surveillanceHebdomadaire(u, jour);
        log.info({ userId: u.id, ...surveillance }, "Surveillance hebdomadaire : terminée");
      })
      .catch((err) => log.error({ err, userId: u.id }, "Veille du matin : échec"))
      .finally(() => enCours.delete(u.id));
    lancees.push(veille);
  }
  return lancees;
}
