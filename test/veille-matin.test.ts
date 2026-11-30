// Veille du matin : l'heure de déclenchement, le résumé Telegram et l'anti-doublon,
// avec un FAUX Claude (aucun appel payant).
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
const { utiliserFauxClaude, listerOpportunites } = await import("../src/services/opportunites.js");
const { lancerVeillesDuMatin, momentLocal, composerResume, opportunitesDuJour } = await import("../src/services/veille-matin.js");
const { ecouter } = await import("../src/services/events.js");
type Message = import("@anthropic-ai/sdk").default.Message;

let moiId: number;
let appels = 0;
before(async () => {
  await migrerDb();
  moiId = (await modifierReglages((await assurerAdmin()).id, { profil: "Master 2 statistique", fuseau: "Africa/Porto-Novo" })).id;
  utiliserFauxClaude(async () => {
    appels++;
    return {
      id: "msg_faux",
      type: "message",
      role: "assistant",
      model: "faux",
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "toolu_1",
          name: "noter_opportunites",
          input: {
            opportunites: [
              {
                titre: "Hackathon IA agricole",
                organisme: "Organisme test",
                lien: "https://exemple.org/hackathon",
                date_ouverture: "2026-11-01",
                date_limite: "2099-01-15",
                avantage: "1 000 $ de prix",
                conditions: "Gratuit, ouvert à toute l'Afrique",
                benin_eligible: "oui",
                resume: "Un hackathon sur l'IA appliquée à l'agriculture.",
              },
            ],
          },
        },
      ],
      usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 1 } },
    } as unknown as Message;
  });
});
after(async () => {
  utiliserFauxClaude(null);
  await fermerDb();
});

// Porto-Novo est en UTC+1 : 05:30 UTC = 06:30 au Bénin, 06:30 UTC = 07:30 au Bénin.
const SIX_H_30 = new Date("2026-12-01T05:30:00Z");
const SEPT_H_30 = new Date("2026-12-01T06:30:00Z");

test("momentLocal donne le jour et l'heure au Bénin", () => {
  assert.deepEqual(momentLocal("Africa/Porto-Novo", SEPT_H_30), { jour: "2026-12-01", heure: 7 });
});

test("avant 7 h, rien ne se lance", async () => {
  assert.equal((await lancerVeillesDuMatin(SIX_H_30)).length, 0);
  assert.equal(appels, 0);
});

test("à 7 h passées : la veille tourne, le résumé part sur Telegram, une seule fois par jour", async () => {
  const recus: string[] = [];
  const boutons: string[] = [];
  const arreter = ecouter(moiId, (e) => {
    if (e.type === "notification") {
      recus.push(e.texte);
      boutons.push(...(e.boutons ?? []).map((b) => b.donnees));
    }
  });
  await Promise.all(await lancerVeillesDuMatin(SEPT_H_30));
  // La même minute (ou la suivante) : déjà faite, on ne relance pas.
  assert.equal((await lancerVeillesDuMatin(SEPT_H_30)).length, 0);
  arreter();

  assert.ok(appels > 0);
  assert.match(recus[0], /Veille du 01\/12\/2026 : 1 nouvelle\(s\) opportunité\(s\)/);
  // Le faux Claude renvoie la même offre partout : elle est rangée dans la première catégorie, les stages.
  assert.match(recus[1], /^STAGES \(1\)/);
  assert.match(recus[1], /Avantage : 1 000 \$ de prix/);
  assert.match(recus[1], /Date limite : 15\/01\/2099/);
  // Un bouton « Suivre » par offre, qui porte l'id de l'opportunité.
  assert.match(boutons[0], /^opp:suivre:\d+$/);
  // Les opportunités présentées sont marquées comme envoyées.
  assert.ok((await listerOpportunites(moiId)).every((o) => o.envoyee));
  // /opportunites : les offres trouvées aujourd'hui peuvent être renvoyées, même déjà envoyées.
  assert.equal((await opportunitesDuJour(moiId, "Africa/Porto-Novo")).length, 1);
  // Le lendemain, la liste du jour repart de zéro.
  assert.equal((await opportunitesDuJour(moiId, "Africa/Porto-Novo", new Date(Date.now() + 86_400_000))).length, 0);
});

test("résumé vide : un message court, pour savoir que la veille a bien tourné", () => {
  assert.deepEqual(composerResume([], "2026-12-02"), [
    { texte: "Veille du 02/12/2026 : rien de nouveau aujourd'hui. Je recommence demain matin.", boutons: [] },
  ]);
});
