// demanderOutil : Claude a droit à une seconde chance (bug réel du 01/12/2026 :
// « Je n'ai pas pu préparer le dossier » quand la réponse s'arrêtait sans remplir l'outil).
import assert from "node:assert/strict";
import { test } from "node:test";
import { z } from "zod";

process.env.NODE_ENV = "test";
process.env.DATABASE_URL = "file::memory:";
delete process.env.ANTHROPIC_API_KEY;

const { utiliserFauxClaudeCv, demanderOutil } = await import("../src/services/cv.js");
type Message = import("@anthropic-ai/sdk").default.Message;
type Params = import("@anthropic-ai/sdk").default.MessageCreateParamsNonStreaming;

const message = (stop_reason: string, content: unknown[]) =>
  ({ id: "m", type: "message", role: "assistant", model: "faux", stop_reason, content, usage: { input_tokens: 10, output_tokens: 5 } }) as unknown as Message;
const PARAMS = { model: "faux", max_tokens: 100, messages: [{ role: "user" as const, content: "Fais-le." }] };
const Schema = z.object({ ok: z.boolean() });

test("réponse coupée puis texte sans outil : Awé insiste, et le 3e essai aboutit", async () => {
  const recues: Params[] = [];
  const reponses = [
    message("max_tokens", [{ type: "thinking", thinking: "", signature: "x" }]),
    message("end_turn", [{ type: "text", text: "Voici ma réponse en texte." }]),
    message("tool_use", [{ type: "tool_use", id: "t1", name: "rendre", input: { ok: true } }]),
  ];
  utiliserFauxClaudeCv(async (p) => (recues.push(structuredClone(p)), reponses.shift()!));
  const r = await demanderOutil(PARAMS, "rendre", Schema);
  assert.deepEqual(r.resultat, { ok: true });
  assert.deepEqual(r.usage, { tokensIn: 30, tokensOut: 15 });
  // Après la coupure : moins de réflexion. Après le texte : on lui demande d'appeler l'outil.
  assert.deepEqual(recues[1].output_config, { effort: "low" });
  assert.match(String(recues[2].messages.at(-1)!.content), /Tu n'as pas appelé l'outil rendre/);
});

test("format invalide : l'erreur lui est renvoyée pour qu'il corrige", async () => {
  const recues: Params[] = [];
  const reponses = [
    message("tool_use", [{ type: "tool_use", id: "t1", name: "rendre", input: { ok: "oui" } }]),
    message("tool_use", [{ type: "tool_use", id: "t2", name: "rendre", input: { ok: false } }]),
  ];
  utiliserFauxClaudeCv(async (p) => (recues.push(structuredClone(p)), reponses.shift()!));
  assert.deepEqual((await demanderOutil(PARAMS, "rendre", Schema)).resultat, { ok: false });
  const retour = recues[1].messages.at(-1)!.content as { type: string; is_error: boolean; content: string }[];
  assert.equal(retour[0].type, "tool_result");
  assert.match(retour[0].content, /Format invalide \(ok/);
});

test("après 3 échecs : une erreur au message clair (affichée à l'utilisateur)", async () => {
  utiliserFauxClaudeCv(async () => message("end_turn", [{ type: "text", text: "Non." }]));
  await assert.rejects(demanderOutil(PARAMS, "rendre", Schema), /Claude n'a pas rendu « rendre » \(dernier arrêt : end_turn\)/);
  utiliserFauxClaudeCv(null);
});
