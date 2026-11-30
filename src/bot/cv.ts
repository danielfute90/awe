// =====================================================================
// CV envoyé en PDF sur Telegram (étage C).
// Un PDF reçu → Awé demande « C'est ton CV ? » (boutons). Sur « Oui », il
// télécharge le fichier, le fait transcrire fidèlement et l'enregistre.
// =====================================================================
import { InlineKeyboard, type Bot } from "grammy";
import { ErreurCv, enregistrerCvPdf, TAILLE_MAX_CV } from "../services/cv.js";
import type { AweContext } from "./contexte.js";
import { afficherEcriture } from "./texte.js";

// Le dernier PDF reçu par utilisateur, en attente de la réponse « C'est ton CV ? ».
const enAttente = new Map<number, string>();

export function enregistrerCv(bot: Bot<AweContext>) {
  bot.on("message:document", async (ctx) => {
    const doc = ctx.message.document;
    if (doc.mime_type !== "application/pdf") {
      await ctx.reply("Je ne lis que les PDF pour l'instant.");
      return;
    }
    if ((doc.file_size ?? 0) > TAILLE_MAX_CV) {
      await ctx.reply("Ce PDF dépasse 5 Mo : envoie une version plus légère.");
      return;
    }
    enAttente.set(ctx.utilisateur.id, doc.file_id);
    await ctx.reply("C'est ton CV ? Je le lirai pour comparer ton parcours aux critères de tes candidatures.", {
      reply_markup: new InlineKeyboard().text("Oui, c'est mon CV", "cv:oui").text("Non", "cv:non"),
    });
  });

  bot.callbackQuery(/^cv:(oui|non)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.editMessageReplyMarkup().catch(() => {});
    const fichierId = enAttente.get(ctx.utilisateur.id);
    enAttente.delete(ctx.utilisateur.id);
    if (ctx.match[1] === "non" || !fichierId) {
      await ctx.reply(fichierId ? "D'accord. Pour l'instant, je sais seulement lire ton CV." : "Renvoie-moi le PDF, s'il te plaît.");
      return;
    }
    const arreter = afficherEcriture(ctx);
    try {
      const fichier = await ctx.api.getFile(fichierId);
      const telechargement = await fetch(`https://api.telegram.org/file/bot${ctx.api.token}/${fichier.file_path}`);
      if (!telechargement.ok) throw new Error(`téléchargement Telegram impossible (${telechargement.status})`);
      const texte = await enregistrerCvPdf(ctx.utilisateur.id, Buffer.from(await telechargement.arrayBuffer()));
      const rubriques = texte.split("\n").filter((l) => /^[A-ZÉÈÀ ]{4,}$/.test(l.trim())).join(", ");
      await ctx.reply(
        `CV enregistré${rubriques ? ` (${rubriques})` : ""}. Tu peux relire ce que j'en ai retenu dans Réglages, sur le site.\nJe m'en servirai pour chaque analyse de candidature, sans jamais y ajouter quoi que ce soit.`,
      );
    } catch (err) {
      if (err instanceof ErreurCv) {
        await ctx.reply(err.message);
        return;
      }
      throw err; // géré par bot.catch
    } finally {
      arreter();
    }
  });
}
