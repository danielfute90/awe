// Veille des opportunités : tri, doublons et coût, avec un FAUX Claude (aucun appel payant).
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

const { migrerDb, fermerDb } = await import("../src/db/index.js");
const { assurerAdmin, modifierReglages } = await import("../src/services/users.js");
const { veilleDuJour, utiliserFauxClaude, nettoyerLien, listerOpportunites, CATEGORIES, ilYA } = await import("../src/services/opportunites.js");
type Message = import("@anthropic-ai/sdk").default.Message;

let moi: Awaited<ReturnType<typeof assurerAdmin>>;
before(async () => {
  await migrerDb();
  moi = await modifierReglages((await assurerAdmin()).id, { profil: "Master 2 statistique, data science", fuseau: "Africa/Porto-Novo" });
});
after(async () => {
  utiliserFauxClaude(null);
  await fermerDb();
});

/** Un faux Claude qui fait « une recherche » et rend toujours les mêmes trouvailles. */
function fauxClaude(trouvailles: object[]) {
  let appels = 0;
  utiliserFauxClaude(async () => {
    appels++;
    return {
      id: "msg_faux",
      type: "message",
      role: "assistant",
      model: "faux",
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "toolu_1", name: "noter_opportunites", input: { opportunites: trouvailles } }],
      usage: { input_tokens: 10_000, output_tokens: 500, server_tool_use: { web_search_requests: 1 } },
    } as unknown as Message;
  });
  return () => appels;
}

const offre = (titre: string, lien: string, date_limite: string | null = "2099-01-01", benin_eligible = "oui", date_ouverture = "2026-01-01") => ({
  titre,
  organisme: "Organisme test",
  lien,
  date_ouverture,
  date_limite,
  avantage: "5 000 $ de capital d'amorçage",
  conditions: "Gratuit, ouvert à toute l'Afrique",
  benin_eligible,
  resume: "Une offre qui correspond au profil.",
});

test("nettoyerLien : garde http(s), retire le suivi publicitaire, refuse le reste", () => {
  assert.equal(nettoyerLien("https://exemple.org/offre/?utm_source=x&id=3#haut"), "https://exemple.org/offre/?id=3");
  assert.equal(nettoyerLien("javascript:alert(1)"), null);
  assert.equal(nettoyerLien("pas une adresse"), null);
});

test("ilYA : recule d'un nombre de jours, même à cheval sur deux mois", () => {
  assert.equal(ilYA("2026-11-30", 90), "2026-09-01");
  assert.equal(ilYA("2026-03-01", 1), "2026-02-28");
});

test("la veille interroge chaque catégorie, garde le valable et calcule le coût", async () => {
  const appels = fauxClaude([
    offre("Stage data science", "https://exemple.org/stage"),
    offre("Offre expirée", "https://exemple.org/vieille", "2001-01-01"),
    offre("Lien piégé", "javascript:alert(1)"),
    offre("Réservé à un autre pays", "https://exemple.org/ailleurs", "2099-01-01", "non"),
    offre("Vieille annonce sans date limite", "https://exemple.org/perimee", null, "oui", "2001-01-01"),
  ]);
  const { nouvelles, cout } = await veilleDuJour(moi);
  assert.equal(appels(), Object.keys(CATEGORIES).length); // une requête par catégorie
  // La même offre revient dans toutes les catégories : elle n'est gardée qu'une fois.
  assert.equal(nouvelles.length, 1);
  assert.equal(nouvelles[0].titre, "Stage data science");
  assert.equal(nouvelles[0].avantage, "5 000 $ de capital d'amorçage");
  assert.equal(nouvelles[0].dateOuverture, "2026-01-01");
  // Par catégorie : (10 000 × 0,10 $ + 500 × 0,50 $) / 1 000 000, plus 1 recherche à 0,01 $
  const n = Object.keys(CATEGORIES).length;
  assert.ok(Math.abs(cout - n * ((10_000 * 0.1 + 500 * 0.5) / 1_000_000 + 0.01)) < 1e-9);
});

test("une offre sans précision sur le Bénin est gardée, avec la mention", async () => {
  fauxClaude([offre("Programme sans pays précisé", "https://exemple.org/sans-pays", "2099-01-01", "inconnu")]);
  const { nouvelles } = await veilleDuJour(moi);
  assert.equal(nouvelles.length, 1);
  assert.match(nouvelles[0].conditions ?? "", /Éligibilité du Bénin non indiquée\.$/);
});

test("le lendemain, une offre déjà vue n'est pas proposée à nouveau", async () => {
  fauxClaude([offre("Stage data science", "https://exemple.org/stage/"), offre("Hackathon IA", "https://exemple.org/hackathon")]);
  const { nouvelles } = await veilleDuJour(moi);
  assert.deepEqual(nouvelles.map((o) => o.titre), ["Hackathon IA"]);
  assert.equal((await listerOpportunites(moi.id)).length, 3);
});

test("sans profil, la veille refuse de partir (et ne dépense rien)", async () => {
  const appels = fauxClaude([]);
  await assert.rejects(veilleDuJour({ ...moi, profil: null }), /Pas de profil/);
  assert.equal(appels(), 0);
});
