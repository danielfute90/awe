// Suivi des candidatures (étage B) : suivi, rappels, statuts, historique, chiffres, sécurité.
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

const { db, opportunites, reminders, users, migrerDb, fermerDb } = await import("../src/db/index.js");
const { assurerAdmin } = await import("../src/services/users.js");
const { suivreOpportunite, mettreAJourCandidature, listerCandidatures, statistiques, ajouterCandidatureLibre } = await import(
  "../src/services/candidatures.js"
);
const { verifierPermission } = await import("../src/security/permissions.js");
const { eq } = await import("drizzle-orm");

const FUSEAU = "Africa/Porto-Novo";
let moi: number;
let autre: number;

/** Une date AAAA-MM-JJ dans n jours. */
const dansJours = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function opportunite(userId: number, titre: string, dateLimite: string | null) {
  const [o] = await db
    .insert(opportunites)
    .values({ userId, categorie: "hackathon", titre, lien: `https://exemple.org/${encodeURIComponent(titre)}`, dateLimite, resume: "Une offre de test." })
    .returning();
  return o;
}
const rappelsDe = async (candidatureId: number) =>
  (await db.select().from(reminders).where(eq(reminders.candidatureId, candidatureId))).filter((r) => !r.envoye);

before(async () => {
  await migrerDb();
  moi = (await assurerAdmin()).id;
  [{ id: autre }] = await db.insert(users).values({ prenom: "Autre", role: "membre" }).returning();
});
after(async () => {
  await fermerDb();
});

test("« Ça m'intéresse » crée la candidature, son historique et 4 rappels (14, 7, 3, 1 jours avant)", async () => {
  const o = await opportunite(moi, "Hackathon lointain", dansJours(30));
  const r = await suivreOpportunite(moi, o.id, FUSEAU);
  assert.ok(r.candidature && r.nouvelle);
  assert.equal(r.rappels, 4);
  assert.equal((await rappelsDe(r.candidature.id)).length, 4);
  const [c] = (await listerCandidatures(moi)).filter((x) => x.id === r.candidature!.id);
  assert.equal(c.statut, "a_preparer");
  assert.equal(c.historique[0].texte, "Ajoutée au suivi.");

  // Deuxième clic : pas de doublon.
  const encore = await suivreOpportunite(moi, o.id, FUSEAU);
  assert.equal(encore.nouvelle, false);
  assert.equal(encore.candidature?.id, r.candidature.id);
});

test("date limite proche : seuls les rappels encore à venir sont programmés", async () => {
  const o = await opportunite(moi, "Bourse urgente", dansJours(5));
  const r = await suivreOpportunite(moi, o.id, FUSEAU);
  assert.ok(r.rappels >= 1 && r.rappels <= 2); // J-3 et J-1 (selon l'heure de lancement du test)
});

test("dossier envoyé : statut, date, note dans l'historique, et rappels de date limite annulés", async () => {
  const o = await opportunite(moi, "Stage FAO", dansJours(40));
  const { candidature } = await suivreOpportunite(moi, o.id, FUSEAU);
  const c = await mettreAJourCandidature(moi, candidature!.id, { statut: "envoyee", note: "Envoyé avec CV et lettre." });
  assert.equal(c?.statut, "envoyee");
  assert.ok(c?.envoyeeLe);
  assert.equal((await rappelsDe(candidature!.id)).length, 0);
  const [avecHistorique] = (await listerCandidatures(moi)).filter((x) => x.id === candidature!.id);
  assert.deepEqual(
    avecHistorique.historique.map((h) => h.texte).sort(),
    ["Ajoutée au suivi.", "Envoyé avec CV et lettre.", "Statut : Envoyée, en attente de réponse."].sort(),
  );
});

test("les chiffres du tableau de bord", async () => {
  const s = await statistiques(moi);
  assert.equal(s.detectees, 3);
  assert.equal(s.aTraiter, 2);
  assert.equal(s.envoyees, 1);
  assert.equal(s.enAttente, 1);
});

test("sécurité : impossible de suivre ou modifier le dossier d'un autre utilisateur", async () => {
  const sienne = await opportunite(autre, "Offre de quelqu'un d'autre", dansJours(20));
  assert.equal((await suivreOpportunite(moi, sienne.id, FUSEAU)).candidature, null);
  const { candidature } = await suivreOpportunite(autre, sienne.id, FUSEAU);
  assert.equal(await mettreAJourCandidature(moi, candidature!.id, { statut: "abandonnee" }), null);
});

test("candidature trouvée ailleurs : un lien piégé n'est pas enregistré", async () => {
  const { candidature } = await ajouterCandidatureLibre(moi, { titre: "Appel reçu par email", organisme: null, lien: "javascript:alert(1)", date_limite: null }, FUSEAU);
  assert.equal(candidature.lien, null);
});

test("les nouveaux outils sont autorisés sans validation (ils n'envoient rien à l'extérieur)", () => {
  for (const outil of ["voir_opportunites", "suivre_opportunite", "ajouter_candidature", "voir_candidatures", "mettre_a_jour_candidature"]) {
    assert.deepEqual(verifierPermission(outil, "admin"), { autorise: true, niveau: "auto" });
  }
});
