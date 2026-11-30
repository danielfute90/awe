// Étage E : simulation d'entretien de bout en bout, avec un FAUX Claude (aucun appel payant).
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "file::memory:";
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "awe-test-"));
delete process.env.ANTHROPIC_API_KEY;
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.ADMIN_TELEGRAM_ID;

const { db, candidatures, entretiens, users, migrerDb, fermerDb } = await import("../src/db/index.js");
const { assurerAdmin } = await import("../src/services/users.js");
const { utiliserFauxClaudeCv, enregistrerCvTexte } = await import("../src/services/cv.js");
const { demarrerEntretien, entretienEnCours } = await import("../src/services/entretien.js");
const { handleUserMessage } = await import("../src/agent/awe.js");
const { memoireConversation } = await import("../src/services/messages.js");
const { listerCandidatures } = await import("../src/services/candidatures.js");
const { eq } = await import("drizzle-orm");
type Message = import("@anthropic-ai/sdk").default.Message;
type Params = import("@anthropic-ai/sdk").default.MessageCreateParamsNonStreaming;

const PREPARATION = {
  organisme: "FAO",
  competences_evaluees: ["Statistique appliquée", "Motivation"],
  questions: [
    { type: "motivation", question: "Pourquoi la FAO ?" },
    { type: "technique", question: "Comment traiter des données manquantes ?" },
  ],
  sources: ["https://exemple.org/questions"],
};
let evaluations = 0;
const recues: Params[] = [];
utiliserFauxClaudeCv(async (params) => {
  recues.push(params);
  const nom = (params.tools?.find((t) => "name" in t && t.name.startsWith("rendre_")) as { name: string }).name;
  let input: unknown;
  if (nom === "rendre_preparation") input = structuredClone(PREPARATION);
  else if (nom === "rendre_evaluation") {
    evaluations++;
    input = {
      note: 2,
      points_forts: ["Sincère"],
      faiblesses: ["Aucun exemple concret"],
      ameliorations: ["Citer ton mémoire de Master"],
      exemple_meilleure_reponse: "Mon Master 2 en statistique appliquée m'a préparé à... [À COMPLÉTER : sujet du mémoire]",
      relance: "Peux-tu donner un exemple précis ?", // ignorée pour une relance (pas de relance de relance)
    };
  } else input = { note_globale: 2.5, points_solides: ["Motivation"], a_travailler: ["Exemples concrets"], plan: ["Préparer 3 exemples tirés du mémoire"] };
  return {
    id: "msg_faux",
    type: "message",
    role: "assistant",
    model: "faux",
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "toolu_1", name: nom, input }],
    usage: { input_tokens: 1500, output_tokens: 400, server_tool_use: { web_search_requests: nom === "rendre_preparation" ? 1 : 0 } },
  } as unknown as Message;
});

let moi: number;
let candidatureId: number;
before(async () => {
  await migrerDb();
  moi = (await assurerAdmin()).id;
  await enregistrerCvTexte(moi, "FORMATION\n- Master 2 Statistique appliquée");
  [{ id: candidatureId }] = await db.insert(candidatures).values({ userId: moi, titre: "Stage FAO", organisme: "FAO" }).returning();
});
after(async () => {
  utiliserFauxClaudeCv(null);
  await fermerDb();
});

test("un entretien complet : ouverture, relance, question suivante, « stop », bilan", async () => {
  const ouverture = await demarrerEntretien(moi, candidatureId);
  assert.match(ouverture!, /Compétences que le jury évaluera :\n- Statistique appliquée/);
  assert.match(ouverture!, /Question 1\/2 \(motivation\) : Pourquoi la FAO \?/);
  // La préparation a bien droit à UNE recherche web.
  assert.ok(recues[0].tools?.some((t) => "type" in t && t.type === "web_search_20250305"));

  // Réponse vague → évaluation + relance du jury (les messages passent par l'aiguillage normal).
  const r1 = await handleUserMessage(moi, "Parce que j'aime l'agriculture.", "web");
  assert.match(r1, /^Note : 2\/5/);
  assert.match(r1, /Relance du jury : Peux-tu donner un exemple précis \?/);
  // La réponse modèle ne doit pas inventer : elle garde ses trous.
  assert.match(r1, /\[À COMPLÉTER : sujet du mémoire\]/);
  // Le CV est donné au jury, avec la règle anti-invention.
  assert.match(String(recues.at(-1)!.system), /Master 2 Statistique appliquée/);
  assert.match(String(recues.at(-1)!.system), /n'inventes jamais/);

  // Réponse à la relance → pas de relance de relance : question suivante.
  const r2 = await handleUserMessage(moi, "Mon mémoire portait sur les rendements.", "web");
  assert.match(r2, /Question 2\/2 \(technique\) : Comment traiter des données manquantes \?/);

  // « stop » → bilan, fin de la simulation, trace dans l'historique.
  const r3 = await handleUserMessage(moi, "stop", "web");
  assert.match(r3, /^BILAN DE L'ENTRETIEN : 2.5\/5/);
  assert.match(r3, /Préparer 3 exemples tirés du mémoire/);
  assert.equal(evaluations, 2);
  assert.equal(await entretienEnCours(moi), null);
  const [c] = await listerCandidatures(moi);
  assert.ok(c.historique.some((h) => h.texte === "Entretien simulé : 2 réponse(s), note 2.5/5."));

  // Les échanges d'entretien sont visibles mais hors de la mémoire de Claude.
  const memoire = JSON.stringify(await memoireConversation(moi));
  assert.ok(!memoire.includes("Parce que j'aime l'agriculture"));
});

test("une simulation sans réponse depuis 24 h est fermée", async () => {
  await demarrerEntretien(moi, candidatureId);
  await db.update(entretiens).set({ updatedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) }).where(eq(entretiens.userId, moi));
  assert.equal(await entretienEnCours(moi), null);
});

test("sécurité : impossible de lancer un entretien sur la candidature d'un autre", async () => {
  const [{ id: autre }] = await db.insert(users).values({ prenom: "Autre", role: "membre" }).returning();
  const [{ id: sienne }] = await db.insert(candidatures).values({ userId: autre, titre: "Sa candidature" }).returning();
  assert.equal(await demarrerEntretien(moi, sienne), null);
});
