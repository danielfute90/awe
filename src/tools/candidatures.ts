// Outils du suivi des candidatures (étage B) : voir les opportunités trouvées par la veille,
// en suivre une, ajouter une candidature trouvée ailleurs, voir et mettre à jour ses dossiers.
import { z } from "zod";
import { STATUTS_CANDIDATURE } from "../db/index.js";
import {
  ajouterCandidatureLibre,
  LIBELLES_STATUT,
  listerCandidatures,
  mettreAJourCandidature,
  statistiques,
  suivreOpportunite,
} from "../services/candidatures.js";
import { analyseDe, analyserCandidature } from "../services/analyse.js";
import { demarrerEntretien } from "../services/entretien.js";
import { arreterProgramme, listerProgrammes, surveillerProgramme } from "../services/detection.js";
import { listerOpportunites } from "../services/opportunites.js";
import { brouillonsDe, preparerDossier, resumeVerification } from "../services/redaction.js";
import { definirOutil } from "./definir.js";

export const voirOpportunites = definirOutil({
  nom: "voir_opportunites",
  description:
    "Liste les dernières opportunités trouvées par la veille du matin (id, catégorie, titre, organisme, date limite, avantage). Sert à retrouver l'id d'une offre dont parle l'utilisateur.",
  parametres: z.object({}),
  executer: async (_args, ctx) =>
    (await listerOpportunites(ctx.utilisateur.id, 40)).map(({ id, categorie, titre, organisme, dateLimite, avantage }) => ({
      id,
      categorie,
      titre,
      organisme,
      dateLimite,
      avantage,
    })),
});

export const suivreOpportuniteOutil = definirOutil({
  nom: "suivre_opportunite",
  description:
    "Ajoute une opportunité trouvée par la veille au suivi des candidatures (statut « à préparer ») et programme les rappels avant sa date limite. Utilise l'id donné par voir_opportunites.",
  parametres: z.object({ opportunite_id: z.number().int().positive() }),
  executer: async ({ opportunite_id }, ctx) => {
    const r = await suivreOpportunite(ctx.utilisateur.id, opportunite_id, ctx.utilisateur.fuseau);
    if (!r.candidature) return "REFUSÉ : opportunité introuvable. Vérifie l'id avec voir_opportunites.";
    return { candidature_id: r.candidature.id, deja_suivie: !r.nouvelle, rappels_programmes: r.rappels };
  },
});

export const ajouterCandidature = definirOutil({
  nom: "ajouter_candidature",
  description:
    "Ajoute au suivi une candidature que la veille n'a pas trouvée (l'utilisateur en a entendu parler ailleurs). N'invente aucune information : ce que l'utilisateur ne donne pas reste null.",
  parametres: z.object({
    titre: z.string().min(3).max(200),
    organisme: z.string().max(120).nullable(),
    lien: z.string().max(500).nullable(),
    date_limite: z.string().nullable().describe("AAAA-MM-JJ, ou null si inconnue"),
  }),
  executer: async (args, ctx) => {
    const r = await ajouterCandidatureLibre(ctx.utilisateur.id, args, ctx.utilisateur.fuseau);
    return { candidature_id: r.candidature.id, rappels_programmes: r.rappels };
  },
});

export const voirCandidatures = definirOutil({
  nom: "voir_candidatures",
  description:
    "Affiche le tableau de bord des candidatures : chiffres clés, puis chaque dossier (id, titre, statut, date limite, dernières notes).",
  parametres: z.object({}),
  executer: async (_args, ctx) => ({
    chiffres: await statistiques(ctx.utilisateur.id),
    candidatures: (await listerCandidatures(ctx.utilisateur.id)).map((c) => ({
      id: c.id,
      titre: c.titre,
      organisme: c.organisme,
      statut: LIBELLES_STATUT[c.statut],
      dateLimite: c.dateLimite,
      lien: c.lien,
      dernieresNotes: c.historique.slice(0, 3).map((h) => h.texte),
    })),
  }),
});

export const mettreAJourCandidatureOutil = definirOutil({
  nom: "mettre_a_jour_candidature",
  description:
    "Change le statut d'une candidature et/ou y ajoute une note (ex. « dossier envoyé le 3 décembre », « entretien prévu le 10 »). Statuts : a_preparer, envoyee, acceptee, refusee, abandonnee. Passer à envoyee, acceptee, refusee ou abandonnee annule les rappels de date limite.",
  parametres: z.object({
    candidature_id: z.number().int().positive(),
    statut: z.enum(STATUTS_CANDIDATURE).nullable().describe("Nouveau statut, ou null pour seulement ajouter une note"),
    note: z.string().max(1000).nullable(),
  }),
  executer: async ({ candidature_id, statut, note }, ctx) => {
    const c = await mettreAJourCandidature(ctx.utilisateur.id, candidature_id, { statut, note });
    if (!c) return "REFUSÉ : candidature introuvable. Vérifie l'id avec voir_candidatures.";
    return { id: c.id, titre: c.titre, statut: LIBELLES_STATUT[c.statut] };
  },
});

export const analyserCandidatureOutil = definirOutil({
  nom: "analyser_candidature",
  description:
    "Analyse (ou réanalyse) le dossier d'une candidature : ouvre l'offre et ses TDR, extrait critères, documents exigés et questions, compare au CV, liste les manques et propose une stratégie. Prend une à deux minutes. Les résultats viennent uniquement de l'offre et du CV : présente-les tels quels, sans rien ajouter.",
  parametres: z.object({ candidature_id: z.number().int().positive() }),
  executer: async ({ candidature_id }, ctx) => {
    const a = await analyserCandidature(ctx.utilisateur.id, candidature_id);
    return a ?? "REFUSÉ : candidature introuvable. Vérifie l'id avec voir_candidatures.";
  },
});

export const voirAnalyse = definirOutil({
  nom: "voir_analyse",
  description: "Affiche l'analyse déjà faite d'une candidature (critères, manques, stratégie), sans la refaire.",
  parametres: z.object({ candidature_id: z.number().int().positive() }),
  executer: async ({ candidature_id }, ctx) => {
    const [c] = (await listerCandidatures(ctx.utilisateur.id)).filter((x) => x.id === candidature_id);
    if (!c) return "REFUSÉ : candidature introuvable.";
    return (await analyseDe(c.id)) ?? "Pas encore d'analyse pour cette candidature : utilise analyser_candidature.";
  },
});

export const preparerDossierOutil = definirOutil({
  nom: "preparer_dossier",
  description:
    "Rédige les brouillons d'une candidature (lettre de motivation, réponses au formulaire), les vérifie (affirmations non prouvées par le CV, incohérences, trous à compléter, date limite, documents manquants) et les envoie en PDF. Prend une à deux minutes. « informations » : ce que l'utilisateur vient de te donner en plus de son CV (recopie-le fidèlement, n'ajoute rien).",
  parametres: z.object({
    candidature_id: z.number().int().positive(),
    informations: z.string().max(3000).nullable().describe("Informations données par l'utilisateur lui-même, ou null"),
  }),
  executer: async ({ candidature_id, informations }, ctx) => {
    const r = await preparerDossier(ctx.utilisateur.id, candidature_id, informations);
    if (!r) return "REFUSÉ : candidature introuvable. Vérifie l'id avec voir_candidatures.";
    return { pdf_envoye: true, a_completer: r.brouillon.a_completer, verification: resumeVerification(r.verification) };
  },
});

export const voirBrouillons = definirOutil({
  nom: "voir_brouillons",
  description: "Affiche les derniers brouillons d'une candidature (lettre, réponses) et leur vérification, sans les refaire.",
  parametres: z.object({ candidature_id: z.number().int().positive() }),
  executer: async ({ candidature_id }, ctx) => {
    const [c] = (await listerCandidatures(ctx.utilisateur.id)).filter((x) => x.id === candidature_id);
    if (!c) return "REFUSÉ : candidature introuvable.";
    return (await brouillonsDe(c.id)) ?? "Pas encore de brouillons : utilise preparer_dossier.";
  },
});

export const simulerEntretien = definirOutil({
  nom: "simuler_entretien",
  description:
    "Prépare et lance une simulation d'entretien pour une candidature (recherche des anciennes questions de l'organisme, compétences évaluées, questions). Renvoie le message d'ouverture avec la première question : transmets-le TEL QUEL, sans rien ajouter. Ensuite, les messages de l'utilisateur seront ses réponses (« stop » pour finir).",
  parametres: z.object({ candidature_id: z.number().int().positive() }),
  executer: async ({ candidature_id }, ctx) => {
    const ouverture = await demarrerEntretien(ctx.utilisateur.id, candidature_id);
    return ouverture ?? "REFUSÉ : candidature introuvable. Vérifie l'id avec voir_candidatures.";
  },
});

export const surveillerProgrammeOutil = definirOutil({
  nom: "surveiller_programme",
  description:
    "Surveille un programme qui revient chaque année (ex. Tony Elumelu Foundation Entrepreneurship Programme) : chaque semaine, Awé vérifie si la prochaine édition est annoncée ou ouverte et prévient l'utilisateur.",
  parametres: z.object({
    nom: z.string().min(3).max(200),
    organisme: z.string().max(120).nullable(),
    lien: z.string().max(500).nullable().describe("Page officielle si l'utilisateur la donne, sinon null"),
  }),
  executer: async (args, ctx) => {
    const p = await surveillerProgramme(ctx.utilisateur.id, args);
    return { id: p.id, nom: p.nom, verification: "chaque semaine, après la veille du matin" };
  },
});

export const voirProgrammes = definirOutil({
  nom: "voir_programmes",
  description: "Liste les programmes récurrents surveillés et le dernier état connu de leur prochaine édition.",
  parametres: z.object({}),
  executer: async (_args, ctx) =>
    (await listerProgrammes(ctx.utilisateur.id)).map((p) => ({ id: p.id, nom: p.nom, organisme: p.organisme, prochaineEdition: p.derniereInfo })),
});

export const arreterProgrammeOutil = definirOutil({
  nom: "arreter_programme",
  description: "Arrête la surveillance d'un programme récurrent (id donné par voir_programmes).",
  parametres: z.object({ programme_id: z.number().int().positive() }),
  executer: async ({ programme_id }, ctx) =>
    (await arreterProgramme(ctx.utilisateur.id, programme_id)) ? { arrete: true } : "REFUSÉ : programme introuvable.",
});
