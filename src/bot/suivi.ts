// =====================================================================
// Bouton « Suivre n » sous le résumé du matin : ajoute l'opportunité au
// suivi des candidatures (avec les rappels avant la date limite).
// Le bouton contient "opp:suivre:<id de l'opportunité>". suivreOpportunite()
// vérifie que l'opportunité appartient bien à cet utilisateur.
// =====================================================================
import type { Bot } from "grammy";
import { suivreOpportunite } from "../services/candidatures.js";
import { preparerDossier, resumeVerification } from "../services/redaction.js";
import { demarrerEntretien } from "../services/entretien.js";
import { surveillerDepuisCandidature } from "../services/detection.js";
import { enregistrerMessage } from "../services/messages.js";
import { InlineKeyboard } from "grammy";
import { log } from "../logger.js";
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

  // « Préparer le dossier » (sous l'analyse) : rédaction + vérification, puis PDF.
  bot.callbackQuery(/^dossier:preparer:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery({ text: "C'est parti." });
    await ctx.editMessageReplyMarkup().catch(() => {});
    await ctx.reply("Je prépare les brouillons (lettre, réponses au formulaire) puis je vérifie tout. Compte une à deux minutes.");
    const userId = ctx.utilisateur.id;
    // En arrière-plan : Telegram n'attend pas plus de quelques secondes la fin d'un clic.
    void preparerDossier(userId, Number(ctx.match[1]))
      .then(async (r) => {
        if (!r) return ctx.reply("Candidature introuvable.");
        await ctx.reply(
          `Brouillons prêts : je t'envoie le PDF.\n${r.brouillon.a_completer.length ? `Il te reste ${r.brouillon.a_completer.length} information(s) à compléter.\n` : ""}${resumeVerification(r.verification)}`,
          { reply_markup: new InlineKeyboard().text("Simuler l'entretien", `entretien:lancer:${ctx.match[1]}`) },
        );
      })
      .catch(async (err) => {
        log.error({ err, userId }, "Préparation du dossier impossible");
        await ctx.reply(`Je n'ai pas pu préparer le dossier. Raison : ${err instanceof Error ? err.message : String(err)}`.slice(0, 500)).catch(() => {});
      });
  });

  // « Simuler l'entretien » : préparation (recherche des anciennes questions), puis première question.
  bot.callbackQuery(/^entretien:lancer:(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery({ text: "Je prépare l'entretien." });
    await ctx.editMessageReplyMarkup().catch(() => {});
    await ctx.reply("Je cherche les questions que pose cet organisme et je prépare ton entretien. Une minute...");
    const userId = ctx.utilisateur.id;
    void demarrerEntretien(userId, Number(ctx.match[1]))
      .then(async (ouverture) => {
        if (!ouverture) return ctx.reply("Candidature introuvable.");
        await enregistrerMessage(userId, "telegram", "assistant", ouverture, true);
        await ctx.reply(ouverture);
      })
      .catch(async (err) => {
        log.error({ err, userId }, "Préparation de l'entretien impossible");
        await ctx.reply(`Je n'ai pas pu préparer l'entretien. Raison : ${err instanceof Error ? err.message : String(err)}`.slice(0, 500)).catch(() => {});
      });
  });

  // « Surveiller la prochaine édition » (candidature refusée ou abandonnée).
  bot.callbackQuery(/^prog:suivre:(\d+)$/, async (ctx) => {
    await ctx.editMessageReplyMarkup().catch(() => {});
    const programme = await surveillerDepuisCandidature(ctx.utilisateur.id, Number(ctx.match[1]));
    await ctx.answerCallbackQuery({ text: programme ? "Surveillance activée." : "Candidature introuvable." });
    if (programme) await ctx.reply(`Je surveille « ${programme.nom} » : chaque semaine, je vérifie si la prochaine édition est annoncée ou ouverte, et je te préviens.`);
  });
}
