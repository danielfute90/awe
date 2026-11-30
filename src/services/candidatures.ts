// =====================================================================
// Suivi des candidatures (étage B).
//
// Une opportunité qui intéresse l'utilisateur devient une candidature :
//   - un statut : à préparer → envoyée → acceptée / refusée (ou abandonnée) ;
//   - un historique : chaque changement et chaque note, daté ;
//   - des rappels automatiques 14, 7, 3 et 1 jour(s) avant la date limite,
//     à 9 h (heure locale), supprimés dès que la candidature est envoyée
//     ou abandonnée (inutile de rappeler une date limite déjà réglée).
// =====================================================================
import { and, count, desc, eq, inArray } from "drizzle-orm";
import { analyses, brouillons, candidatureHistorique, candidatures, db, opportunites, reminders, STATUTS_CANDIDATURE } from "../db/index.js";
import { lancerAnalyseAuto } from "./analyse.js";
import { emettre } from "./events.js";
import { nettoyerLien } from "./opportunites.js";
import { creerRappel } from "./rappels.js";
import { heureLocaleVersUtc } from "./temps.js";

export type Statut = (typeof STATUTS_CANDIDATURE)[number];
export const LIBELLES_STATUT: Record<Statut, string> = {
  a_preparer: "À préparer",
  envoyee: "Envoyée, en attente de réponse",
  acceptee: "Acceptée",
  refusee: "Refusée",
  abandonnee: "Abandonnée",
};

/** Jours avant la date limite où Awé envoie un rappel. */
export const JOURS_DE_RAPPEL = [14, 7, 3, 1];
const HEURE_RAPPEL = "09:00";

type Candidature = typeof candidatures.$inferSelect;

/** "2027-01-29" → "29/01/2027". */
const dateFr = (d: string) => d.split("-").reverse().join("/");

async function noter(candidatureId: number, texte: string) {
  await db.insert(candidatureHistorique).values({ candidatureId, texte });
}

/** Programme les rappels avant la date limite (seulement ceux qui sont encore dans le futur). */
export async function programmerRappels(c: Candidature, fuseau: string, maintenant = new Date()) {
  if (!c.dateLimite) return 0;
  let programmes = 0;
  for (const jours of JOURS_DE_RAPPEL) {
    const jour = new Date(`${c.dateLimite}T12:00:00Z`);
    jour.setUTCDate(jour.getUTCDate() - jours);
    const quand = heureLocaleVersUtc(`${jour.toISOString().slice(0, 10)}T${HEURE_RAPPEL}`, fuseau);
    if (!quand || quand <= maintenant) continue;
    const rappel = await creerRappel(
      c.userId,
      `Candidature « ${c.titre} » : date limite dans ${jours} jour${jours > 1 ? "s" : ""} (${dateFr(c.dateLimite)}). Où en es-tu ? Dis-moi si tu veux de l'aide pour le dossier.`,
      quand,
    );
    await db.update(reminders).set({ candidatureId: c.id }).where(eq(reminders.id, rappel.id));
    programmes++;
  }
  return programmes;
}

/** Supprime les rappels pas encore envoyés d'une candidature. */
async function annulerRappels(candidatureId: number) {
  await db.delete(reminders).where(and(eq(reminders.candidatureId, candidatureId), eq(reminders.envoye, false)));
}

/**
 * « Ça m'intéresse » : transforme une opportunité en candidature suivie.
 * Si elle est déjà suivie, renvoie la candidature existante (pas de doublon).
 */
export async function suivreOpportunite(userId: number, opportuniteId: number, fuseau: string) {
  const [opp] = await db
    .select()
    .from(opportunites)
    .where(and(eq(opportunites.id, opportuniteId), eq(opportunites.userId, userId)))
    .limit(1);
  if (!opp) return { candidature: null, nouvelle: false, rappels: 0 };

  const [existante] = await db
    .select()
    .from(candidatures)
    .where(and(eq(candidatures.userId, userId), eq(candidatures.opportuniteId, opportuniteId)))
    .limit(1);
  if (existante) return { candidature: existante, nouvelle: false, rappels: 0 };

  const [c] = await db
    .insert(candidatures)
    .values({ userId, opportuniteId, titre: opp.titre, organisme: opp.organisme, lien: opp.lien, dateLimite: opp.dateLimite })
    .returning();
  await noter(c.id, "Ajoutée au suivi.");
  const rappels = await programmerRappels(c, fuseau);
  emettre(userId, { type: "candidatures" });
  lancerAnalyseAuto(userId, c.id, c.titre); // étage C : analyse du dossier en arrière-plan, résultat sur Telegram
  return { candidature: c, nouvelle: true, rappels };
}

/** Ajoute au suivi une candidature trouvée ailleurs que dans la veille. */
export async function ajouterCandidatureLibre(
  userId: number,
  infos: { titre: string; organisme: string | null; lien: string | null; date_limite: string | null },
  fuseau: string,
) {
  const dateLimite = infos.date_limite && /^\d{4}-\d{2}-\d{2}$/.test(infos.date_limite) ? infos.date_limite : null;
  const [c] = await db
    .insert(candidatures)
    .values({ userId, titre: infos.titre.trim(), organisme: infos.organisme?.trim() || null, lien: infos.lien ? nettoyerLien(infos.lien) : null, dateLimite }) // lien affiché sur le site : http(s) uniquement
    .returning();
  await noter(c.id, "Ajoutée au suivi (trouvée hors de la veille).");
  const rappels = await programmerRappels(c, fuseau);
  emettre(userId, { type: "candidatures" });
  lancerAnalyseAuto(userId, c.id, c.titre);
  return { candidature: c, rappels };
}

/** Change le statut (et/ou ajoute une note). Renvoie null si la candidature n'est pas à cet utilisateur. */
export async function mettreAJourCandidature(userId: number, id: number, maj: { statut?: Statut | null; note?: string | null }) {
  const [c] = await db
    .select()
    .from(candidatures)
    .where(and(eq(candidatures.id, id), eq(candidatures.userId, userId)))
    .limit(1);
  if (!c) return null;

  const valeurs: Partial<Candidature> = { updatedAt: new Date() };
  if (maj.statut && maj.statut !== c.statut) {
    valeurs.statut = maj.statut;
    if (maj.statut === "envoyee") valeurs.envoyeeLe = new Date();
    if (maj.statut === "acceptee" || maj.statut === "refusee") valeurs.reponseLe = new Date();
    await noter(id, `Statut : ${LIBELLES_STATUT[maj.statut]}.`);
    // Plus besoin de rappeler la date limite d'un dossier envoyé, abandonné ou terminé.
    if (maj.statut !== "a_preparer") await annulerRappels(id);
    // Étage F : un programme raté cette année peut revenir l'an prochain.
    if (maj.statut === "refusee" || maj.statut === "abandonnee") {
      emettre(userId, {
        type: "notification",
        texte: `« ${c.titre} » : ${maj.statut === "refusee" ? "dommage pour cette fois" : "c'est noté"}. Si ce programme revient chaque année, je peux surveiller sa prochaine édition et te prévenir dès qu'elle est annoncée.`,
        boutons: [{ texte: "Surveiller la prochaine édition", donnees: `prog:suivre:${id}` }],
      });
    }
  }
  const note = maj.note?.trim();
  if (note) await noter(id, note);

  const [misAJour] = await db.update(candidatures).set(valeurs).where(eq(candidatures.id, id)).returning();
  emettre(userId, { type: "candidatures" });
  return misAJour;
}

/** Toutes les candidatures, avec leur historique (du plus récent au plus ancien). */
export async function listerCandidatures(userId: number) {
  const liste = await db.select().from(candidatures).where(eq(candidatures.userId, userId)).orderBy(desc(candidatures.updatedAt));
  const ids = liste.map((c) => c.id);
  const historique = ids.length
    ? await db.select().from(candidatureHistorique).where(inArray(candidatureHistorique.candidatureId, ids)).orderBy(desc(candidatureHistorique.createdAt), desc(candidatureHistorique.id))
    : [];
  const lesAnalyses = ids.length ? await db.select().from(analyses).where(inArray(analyses.candidatureId, ids)) : [];
  const lesBrouillons = ids.length ? await db.select().from(brouillons).where(inArray(brouillons.candidatureId, ids)) : [];
  return liste.map((c) => {
    const a = lesAnalyses.find((x) => x.candidatureId === c.id);
    return {
      ...c,
      historique: historique.filter((h) => h.candidatureId === c.id),
      analyse: a ? (JSON.parse(a.contenu) as unknown) : null,
      analyseLe: a?.createdAt ?? null,
      dossier: (() => {
        const b = lesBrouillons.find((x) => x.candidatureId === c.id);
        return b
          ? { brouillon: JSON.parse(b.contenu) as unknown, verification: b.verification ? (JSON.parse(b.verification) as unknown) : null, documentId: b.documentId, createdAt: b.createdAt }
          : null;
      })(),
    };
  });
}

/** Les chiffres du tableau de bord. */
export async function statistiques(userId: number) {
  const [{ detectees }] = await db.select({ detectees: count() }).from(opportunites).where(eq(opportunites.userId, userId));
  const parStatut = await db
    .select({ statut: candidatures.statut, n: count() })
    .from(candidatures)
    .where(eq(candidatures.userId, userId))
    .groupBy(candidatures.statut);
  const n = (s: Statut) => parStatut.find((l) => l.statut === s)?.n ?? 0;
  return {
    detectees,
    aTraiter: n("a_preparer"),
    envoyees: n("envoyee") + n("acceptee") + n("refusee"),
    enAttente: n("envoyee"),
    acceptees: n("acceptee"),
    refusees: n("refusee"),
  };
}
