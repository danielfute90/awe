// =====================================================================
// Bouton « Suivre n » sous le résumé du matin : ajoute l'opportunité au
// suivi des candidatures (avec les rappels avant la date limite).
// Le bouton contient "opp:suivre:<id de l'opportunité>". suivreOpportunite()
// vérifie que l'opportunité appartient bien à cet utilisateur.
// =====================================================================
import type { Bot } from "grammy";
import { suivreOpportunite } from "../services/candidatures.js";
import type { AweContext } from "./contexte.js";

export function enregistrerSuivi(bot: Bot<AweContext>) {
  bot.callbackQuery(/^opp:suivre:(\d+)$/, async (ctx) => {
    const { candidature, nouvelle, rappels } = await suivreOpportunite(ctx.utilisateur.id, Number(ctx.match[1]), ctx.utilisateur.fuseau);
    if (!candidature) {
      await ctx.answerCallbackQuery({ text: "Offre introuvable." });
      return;
    }
    await ctx.answerCallbackQuery({ text: nouvelle ? "Ajoutée à tes candidatures." : "Déjà dans tes candidatures." });
    if (nouvelle) {
      const suite = candidature.dateLimite
        ? rappels > 0
          ? `Je te rappellerai la date limite (${rappels} rappel${rappels > 1 ? "s" : ""} programmé${rappels > 1 ? "s" : ""}).`
          : "La date limite est très proche : ne tarde pas."
        : "Pas de date limite connue : pas de rappel automatique.";
      await ctx.reply(`« ${candidature.titre} » ajoutée à tes candidatures. ${suite}\nDis-moi quand tu l'as envoyée, ou demande-moi de l'aide pour le dossier.`);
    }
  });
}
