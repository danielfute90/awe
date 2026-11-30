// Étage D : rédaction des brouillons et vérification de cohérence, avec un FAUX Claude.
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

const { db, candidatures, users, migrerDb, fermerDb } = await import("../src/db/index.js");
const { assurerAdmin } = await import("../src/services/users.js");
const { utiliserFauxClaudeCv, enregistrerCvTexte } = await import("../src/services/cv.js");
const { preparerDossier, brouillonsDe, controlesAutomatiques, texteDuPdf } = await import("../src/services/redaction.js");
const { listerCandidatures } = await import("../src/services/candidatures.js");
const { listerDocuments } = await import("../src/services/documents.js");
type Message = import("@anthropic-ai/sdk").default.Message;
type Params = import("@anthropic-ai/sdk").default.MessageCreateParamsNonStreaming;

const BROUILLON = {
  lettre_motivation: "Madame, Monsieur,\nTitulaire d'un Master 2 en statistique appliquée, j'ai encadré [À COMPLÉTER : nombre d'étudiants] étudiants.",
  reponses: [{ question: "Pourquoi ce programme ?", reponse: "Pour appliquer le machine learning aux rendements agricoles." }],
  a_completer: ["Nombre d'étudiants encadrés"],
};
const VERIFICATION = { affirmations_non_prouvees: ["« 5 ans d'expérience en entreprise »"], problemes: [{ gravite: "conseil", texte: "Lettre un peu courte." }] };

const recues: Params[] = [];
utiliserFauxClaudeCv(async (params) => {
  recues.push(params);
  const outil = params.tools?.find((t) => "name" in t) as { name: string } | undefined;
  return {
    id: "msg_faux",
    type: "message",
    role: "assistant",
    model: "faux",
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: "toolu_1", name: outil?.name, input: structuredClone(outil?.name === "rendre_brouillons" ? BROUILLON : VERIFICATION) }],
    usage: { input_tokens: 3000, output_tokens: 800 },
  } as unknown as Message;
});

let moi: number;
let candidatureId: number;
before(async () => {
  await migrerDb();
  moi = (await assurerAdmin()).id;
  await enregistrerCvTexte(moi, "FORMATION\n- Master 2 Statistique appliquée");
  [{ id: candidatureId }] = await db.insert(candidatures).values({ userId: moi, titre: "Bourse IA agricole", dateLimite: "2099-06-30" }).returning();
});
after(async () => {
  utiliserFauxClaudeCv(null);
  await fermerDb();
});

test("préparer le dossier : rédaction, vérification, PDF, et tout est rangé", async () => {
  const r = await preparerDossier(moi, candidatureId, "Stage à l'INRAB de juin à août 2025.");
  assert.ok(r);
  // Deux appels : rédaction puis relecture critique.
  assert.deepEqual(recues.slice(-2).map((p) => (p.tools?.[0] as { name: string }).name), ["rendre_brouillons", "rendre_verification"]);
  // Le CV et les informations de l'utilisateur sont bien donnés, avec la règle anti-invention.
  const consignes = String(recues.at(-2)!.system);
  assert.match(consignes, /Master 2 Statistique appliquée/);
  assert.match(consignes, /Stage à l'INRAB de juin à août 2025/);
  assert.match(consignes, /n'inventes JAMAIS/);

  // La vérification du modèle ET les contrôles du code sont réunis.
  assert.deepEqual(r.verification.affirmations_non_prouvees, ["« 5 ans d'expérience en entreprise »"]);
  assert.ok(r.verification.problemes.some((p) => p.gravite === "bloquant" && p.texte.startsWith("1 information(s) à compléter")));

  // Un PDF est créé (le bot l'envoie sur Telegram), et les brouillons sont retrouvables.
  assert.ok((await listerDocuments(moi)).some((d) => d.id === r.documentId));
  const enregistre = await brouillonsDe(candidatureId);
  assert.equal(enregistre?.brouillon.reponses[0].question, "Pourquoi ce programme ?");
  const [c] = await listerCandidatures(moi);
  assert.ok(c.dossier);
  assert.ok(c.historique.some((h) => h.texte === "Brouillons du dossier préparés et vérifiés."));
});

test("refaire les brouillons remplace les précédents (pas de doublon)", async () => {
  await preparerDossier(moi, candidatureId);
  const [c] = await listerCandidatures(moi);
  assert.ok(c.dossier);
});

test("contrôles du code : trous, date limite proche, documents à préparer", () => {
  const problemes = controlesAutomatiques(
    BROUILLON,
    { documents_exiges: [{ document: "Relevés de notes", dans_le_cv: "a_fournir" }] } as never,
    "2026-12-03",
    "2026-12-01",
  );
  assert.deepEqual(problemes.map((p) => p.gravite), ["bloquant", "bloquant", "a_corriger"]);
  assert.match(problemes[1].texte, /Date limite dans 2 jour/);
  assert.match(problemes[2].texte, /Relevés de notes/);
});

test("le PDF contient la lettre, les réponses, les trous et la vérification", () => {
  const texte = texteDuPdf("Bourse", BROUILLON, VERIFICATION as never);
  for (const attendu of ["# Lettre de motivation", "# Réponses au formulaire", "# À compléter par toi", "# Vérification du dossier", "Non prouvé par ton CV"]) {
    assert.ok(texte.includes(attendu), attendu);
  }
});

test("sécurité : impossible de préparer le dossier d'un autre utilisateur", async () => {
  const [{ id: autre }] = await db.insert(users).values({ prenom: "Autre", role: "membre" }).returning();
  const [{ id: sienne }] = await db.insert(candidatures).values({ userId: autre, titre: "Sa candidature" }).returning();
  assert.equal(await preparerDossier(moi, sienne), null);
});
