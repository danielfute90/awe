// =====================================================================
// pnpm opportunites : lance la veille des opportunités UNE fois, à la main,
// et affiche ce qui a été trouvé et ce que ça a coûté.
//
//   pnpm opportunites                    → utilise le profil enregistré
//   pnpm opportunites -- --profil "..."  → enregistre d'abord ce profil (base locale)
//
// Ne démarre PAS le bot Telegram : aucun conflit avec Awé en ligne.
// =====================================================================
process.env.LOG_LEVEL ??= "silent";

const { migrerDb, fermerDb } = await import("../db/index.js");
const { assurerAdmin, modifierReglages } = await import("../services/users.js");
const { veilleDuJour, CATEGORIES } = await import("../services/opportunites.js");

await migrerDb();
let moi = await assurerAdmin();

const i = process.argv.indexOf("--profil");
if (i !== -1 && process.argv[i + 1]) {
  moi = await modifierReglages(moi.id, { profil: process.argv[i + 1].trim() });
  console.log("\nProfil enregistré dans la base locale.");
}
if (!moi.profil) {
  console.log('\nAucun profil enregistré. Lance : pnpm opportunites -- --profil "ton profil"\n');
  await fermerDb();
  process.exit(1);
}

console.log(`\nVeille en cours pour ${moi.prenom} (${Object.keys(CATEGORIES).length} catégories, une recherche web et la lecture des pages d'offres)...\n`);
const debut = Date.now();
const { nouvelles, cout, erreurs } = await veilleDuJour(moi);

for (const o of nouvelles) {
  console.log(`[${o.categorie}] ${o.titre}${o.organisme ? ` (${o.organisme})` : ""}`);
  console.log(`   ${o.resume}`);
  if (o.avantage) console.log(`   Avantage : ${o.avantage}`);
  if (o.conditions) console.log(`   Conditions : ${o.conditions}`);
  console.log(`   Ouverture : ${o.dateOuverture ?? "non indiquée"}  |  Date limite : ${o.dateLimite ?? "non indiquée"}`);
  console.log(`   ${o.lien}\n`);
}
for (const e of erreurs) console.log(`ERREUR ${e}`);
console.log(`${nouvelles.length} nouvelle(s) opportunité(s) en ${Math.round((Date.now() - debut) / 1000)} s.`);
console.log(`Coût estimé : ${cout.toFixed(3)} $ (détail par catégorie dans la page Admin, Journal des tâches).\n`);
await fermerDb();
