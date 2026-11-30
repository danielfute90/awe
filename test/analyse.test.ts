// Étage C : CV et analyse des dossiers, avec un FAUX Claude (aucun appel payant).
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

const { db, opportunites, users, migrerDb, fermerDb } = await import("../src/db/index.js");
const { assurerAdmin } = await import("../src/services/users.js");
const { utiliserFauxClaudeCv, enregistrerCvPdf, ErreurCv } = await import("../src/services/cv.js");
const { analyserCandidature, presenterAnalyse } = await import("../src/services/analyse.js");
const { suivreOpportunite, listerCandidatures } = await import("../src/services/candidatures.js");
const { ecouter } = await import("../src/services/events.js");
const { eq } = await import("drizzle-orm");
type Message = import("@anthropic-ai/sdk").default.Message;
type Params = import("@anthropic-ai/sdk").default.MessageCreateParamsNonStreaming;

const CV = "FORMATION\n- Master 2 Statistique appliquée à l'agriculture et au vivant\nCOMPÉTENCES\n- R, Python, machine learning";
const ANALYSE = {
  resume_offre: "Bourse de recherche en data science agricole.",
  date_limite: "2099-03-31",
  documents_lus: [{ titre: "TDR", lien: "https://exemple.org/tdr.pdf" }, { titre: "piège", lien: "javascript:alert(1)" }],
  criteres: [
    { critere: "Master en statistique", evaluation: "rempli", preuve: "Master 2 Statistique appliquée à l'agriculture et au vivant" },
    { critere: "3 ans d'expérience professionnelle", evaluation: "manquant", preuve: null },
  ],
  documents_exiges: [{ document: "Lettre de recommandation", dans_le_cv: "a_fournir" }],
  questions_formulaire: ["Pourquoi ce programme ?"],
  manques: ["3 ans d'expérience professionnelle"],
  strategie: ["Demander une lettre de recommandation à ton directeur de mémoire"],
  points_vigilance: ["Frais de dossier : non mentionnés"],
};

/** Faux Claude : transcrit le CV, ou rend l'analyse, selon la demande reçue. */
const recues: Params[] = [];
function fauxClaude(reponseCv = CV) {
  utiliserFauxClaudeCv(async (params) => {
    recues.push(params);
    const estAnalyse = params.tools?.some((t) => "name" in t && t.name === "rendre_analyse");
    return {
      id: "msg_faux",
      type: "message",
      role: "assistant",
      model: "faux",
      stop_reason: estAnalyse ? "tool_use" : "end_turn",
      content: estAnalyse
        ? [{ type: "tool_use", id: "toolu_1", name: "rendre_analyse", input: structuredClone(ANALYSE) }]
        : [{ type: "text", text: reponseCv }],
      usage: { input_tokens: 2000, output_tokens: 300 },
    } as unknown as Message;
  });
}

let moi: number;
before(async () => {
  await migrerDb();
  moi = (await assurerAdmin()).id;
});
after(async () => {
  utiliserFauxClaudeCv(null);
  await fermerDb();
});

const PDF = Buffer.from("%PDF-1.4 faux cv");

test("CV : un PDF est transcrit et enregistré ; le reste est refusé", async () => {
  fauxClaude();
  assert.equal(await enregistrerCvPdf(moi, PDF), CV);
  const [u] = await db.select().from(users).where(eq(users.id, moi));
  assert.equal(u.cvTexte, CV);

  await assert.rejects(enregistrerCvPdf(moi, Buffer.from("pas un pdf")), ErreurCv);
  fauxClaude("PAS_UN_CV");
  await assert.rejects(enregistrerCvPdf(moi, PDF), /ne ressemble pas à un CV/);
  fauxClaude();
});

test("suivre une offre lance l'analyse toute seule et l'envoie sur Telegram", async () => {
  const [o] = await db
    .insert(opportunites)
    .values({ userId: moi, categorie: "financement", titre: "Bourse data agricole", lien: "https://exemple.org/bourse", dateLimite: "2099-01-15", resume: "Une bourse." })
    .returning();
  const notifications: string[] = [];
  const arreter = ecouter(moi, (e) => {
    if (e.type === "notification") notifications.push(e.texte);
  });
  const { candidature } = await suivreOpportunite(moi, o.id, "Africa/Porto-Novo");
  // L'analyse tourne en arrière-plan : on attend qu'elle arrive.
  for (let i = 0; i < 50 && notifications.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
  arreter();

  assert.match(notifications[0], /^ANALYSE DU DOSSIER : Bourse data agricole/);
  assert.match(notifications.join("\n"), /\[OK\] Master en statistique\n   Preuve \(ton CV\) : Master 2 Statistique/);
  assert.match(notifications.join("\n"), /\[MANQUE\] 3 ans d'expérience/);

  // Le CV est bien donné à Claude, avec la règle « ne jamais inventer ».
  const demande = recues.at(-1)!;
  assert.match(String(demande.system), /Master 2 Statistique appliquée/);
  assert.match(String(demande.system), /n'inventes JAMAIS/);

  const [c] = (await listerCandidatures(moi)).filter((x) => x.id === candidature!.id);
  assert.ok(c.analyse);
  // La date limite des TDR (31 mars) remplace celle de la veille (15 janvier), et c'est noté.
  assert.equal(c.dateLimite, "2099-03-31");
  assert.ok(c.historique.some((h) => h.texte.startsWith("Date limite lue dans l'offre : 2099-03-31")));
  // Les liens qui ne sont pas des adresses web sont retirés.
  assert.deepEqual((c.analyse as { documents_lus: unknown[] }).documents_lus, [{ titre: "TDR", lien: "https://exemple.org/tdr.pdf" }]);
});

test("sécurité : impossible d'analyser le dossier d'un autre utilisateur", async () => {
  const [{ id: autre }] = await db.insert(users).values({ prenom: "Autre", role: "membre" }).returning();
  const [o] = await db.insert(opportunites).values({ userId: autre, categorie: "stage", titre: "Stage", lien: "https://exemple.org/s", resume: "x" }).returning();
  const { candidature } = await suivreOpportunite(autre, o.id, "Africa/Porto-Novo");
  assert.equal(await analyserCandidature(moi, candidature!.id), null);
});

test("présentation Telegram : chaque message reste sous la limite de Telegram", () => {
  const longue = { ...ANALYSE, manques: Array.from({ length: 80 }, (_, i) => `Manque numéro ${i} avec une explication assez longue pour remplir le message`) } as Parameters<typeof presenterAnalyse>[1];
  const messages = presenterAnalyse("Test", longue);
  assert.ok(messages.length > 1);
  assert.ok(messages.every((m) => m.length <= 4096));
  // Rien n'est perdu : le dernier manque est bien présent.
  assert.match(messages.join("\n"), /Manque numéro 79 /);
});
