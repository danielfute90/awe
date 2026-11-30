// =====================================================================
// Schéma de la base — version SQLite (développement).
//
// IMPORTANT : ce fichier a un jumeau, schema.pg.ts (Postgres, production).
// Les deux doivent TOUJOURS avoir les mêmes tables et les mêmes colonnes.
// Après une modification : pnpm db:generate (crée les migrations des deux côtés).
// =====================================================================
import { blob, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

// Petits raccourcis pour garder le schéma lisible.
const maintenant = () => new Date();
const dateHeure = (nom: string) => integer(nom, { mode: "timestamp_ms" });
const booleen = (nom: string) => integer(nom, { mode: "boolean" });

export const ROLES = ["admin", "membre", "invite"] as const;

// Les utilisateurs de Awé.
export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  // Texte car les ID Telegram sont très grands. Vide tant que le compte n'est pas relié à Telegram.
  telegramId: text("telegram_id").unique(),
  prenom: text("prenom").notNull(),
  role: text("role", { enum: ROLES }).notNull().default("membre"),
  voixActivee: booleen("voix_activee").notNull().default(true),
  fuseau: text("fuseau").notNull().default("Europe/Paris"),
  // Le profil en quelques lignes (études, compétences, ce qu'il cherche) : sert à trier les opportunités.
  profil: text("profil"),
  // Le CV transcrit fidèlement en texte (étage C) : seule source de vérité sur le parcours de l'utilisateur.
  cvTexte: text("cv_texte"),
  cvMisAJour: dateHeure("cv_mis_a_jour"),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Codes d'invitation (inscription via /start <code>).
export const invitations = sqliteTable("invitations", {
  code: text("code").primaryKey(),
  role: text("role", { enum: ROLES }).notNull(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: dateHeure("expires_at").notNull(),
  usedBy: integer("used_by").references(() => users.id, { onDelete: "set null" }),
  usedAt: dateHeure("used_at"),
});

// Historique de conversation (Telegram et web mélangés).
export const messages = sqliteTable(
  "messages",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["telegram", "web"] }).notNull(),
    role: text("role", { enum: ["user", "assistant"] }).notNull(),
    texte: text("texte").notNull(),
    // Vrai pour les échanges ratés à cause d'une panne (crédit, clé...) : affichés, mais oubliés par Awé.
    horsMemoire: booleen("hors_memoire").notNull().default(false),
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
  },
  (t) => [index("messages_user_date_idx").on(t.userId, t.createdAt)],
);

// Liste de courses.
export const shoppingItems = sqliteTable("shopping_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  nom: text("nom").notNull(),
  quantite: text("quantite"), // texte libre : "2", "500 g", "1 paquet"...
  fait: booleen("fait").notNull().default(false),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Rappels.
export const reminders = sqliteTable(
  "reminders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    texte: text("texte").notNull(),
    dueAt: dateHeure("due_at").notNull(),
    envoye: booleen("envoye").notNull().default(false),
    // Rappel automatique d'une candidature (supprimé si la candidature est envoyée ou abandonnée).
    // Pas de clé étrangère : la table candidatures est définie plus bas.
    candidatureId: integer("candidature_id"),
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
  },
  (t) => [index("reminders_echeance_idx").on(t.envoye, t.dueAt)],
);

// Documents PDF créés par Awé (fichiers dans storage/<userId>/).
export const documents = sqliteTable("documents", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  titre: text("titre").notNull(),
  chemin: text("chemin").notNull(), // nom du fichier (anciens PDF : chemin sur le disque)
  // Le PDF lui-même, rangé DANS la base : il survit aux redéploiements (le disque de Render est effacé).
  contenu: blob("contenu", { mode: "buffer" }),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Comptes Gmail connectés (le jeton est chiffré, jamais en clair).
export const gmailAccounts = sqliteTable("gmail_accounts", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  refreshTokenChiffre: text("refresh_token_chiffre").notNull(),
  connectedAt: dateHeure("connected_at").notNull().$defaultFn(maintenant),
});

// Demandes de validation humaine (envoi d'email, etc.).
export const approvals = sqliteTable("approvals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  outil: text("outil").notNull(),
  paramsJson: text("params_json").notNull(),
  paramsHash: text("params_hash").notNull(),
  statut: text("statut", { enum: ["en_attente", "validee", "annulee", "expiree"] })
    .notNull()
    .default("en_attente"),
  expiresAt: dateHeure("expires_at").notNull(),
  resultat: text("resultat"),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Journal de chaque étape de l'agent (outil, durée, tokens, coût, erreur).
export const agentLogs = sqliteTable(
  "agent_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    tacheId: text("tache_id").notNull(),
    etape: integer("etape").notNull(),
    outil: text("outil"),
    paramsJson: text("params_json"),
    resultatResume: text("resultat_resume"),
    dureeMs: integer("duree_ms"),
    tokensIn: integer("tokens_in").notNull().default(0),
    tokensOut: integer("tokens_out").notNull().default(0),
    coutEstime: real("cout_estime").notNull().default(0),
    erreur: text("erreur"),
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
  },
  (t) => [index("agent_logs_user_date_idx").on(t.userId, t.createdAt)],
);

// Sessions de l'interface web (cookie). Le jeton CSRF protège les POST/PATCH/DELETE.
export const webSessions = sqliteTable("web_sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  csrfToken: text("csrf_token").notNull(),
  expiresAt: dateHeure("expires_at").notNull(),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Liens de connexion à usage unique envoyés par /web.
export const loginLinks = sqliteTable("login_links", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: dateHeure("expires_at").notNull(),
  used: booleen("used").notNull().default(false),
});

// Opportunités trouvées par la veille du matin (stages, concours, bourses...).
// Le lien est unique par utilisateur : une offre déjà vue n'est jamais enregistrée deux fois.
export const opportunites = sqliteTable(
  "opportunites",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    categorie: text("categorie").notNull(), // stage, freelance, concours, hackathon, evenement, financement, entrepreneuriat, formation
    titre: text("titre").notNull(),
    organisme: text("organisme"),
    lien: text("lien").notNull(),
    dateLimite: text("date_limite"), // AAAA-MM-JJ, ou vide si inconnue
    dateOuverture: text("date_ouverture"), // AAAA-MM-JJ : utile pour les appels annoncés mais pas encore ouverts
    avantage: text("avantage"), // ce qu'on obtient : montant, bourse, prix...
    conditions: text("conditions"), // éligibilité (Bénin ?), frais éventuels
    resume: text("resume").notNull(),
    envoyee: booleen("envoyee").notNull().default(false), // déjà présentée dans un résumé du matin ?
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
  },
  (t) => [uniqueIndex("opportunites_user_lien_idx").on(t.userId, t.lien), index("opportunites_user_date_idx").on(t.userId, t.createdAt)],
);

// Candidatures suivies (étage B) : une opportunité qui intéresse l'utilisateur devient
// un dossier avec un statut, un historique et des rappels avant la date limite.
export const STATUTS_CANDIDATURE = ["a_preparer", "envoyee", "acceptee", "refusee", "abandonnee"] as const;
export const candidatures = sqliteTable(
  "candidatures",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    opportuniteId: integer("opportunite_id").references(() => opportunites.id, { onDelete: "set null" }),
    titre: text("titre").notNull(),
    organisme: text("organisme"),
    lien: text("lien"),
    dateLimite: text("date_limite"), // AAAA-MM-JJ
    statut: text("statut", { enum: STATUTS_CANDIDATURE }).notNull().default("a_preparer"),
    envoyeeLe: dateHeure("envoyee_le"),
    reponseLe: dateHeure("reponse_le"),
    // Étage F : ce que la page de l'offre disait à la dernière vérification (JSON), et quand.
    instantane: text("instantane"),
    verifieeLe: dateHeure("verifiee_le"),
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
    updatedAt: dateHeure("updated_at").notNull().$defaultFn(maintenant),
  },
  (t) => [index("candidatures_user_idx").on(t.userId, t.statut)],
);

// Historique d'une candidature : chaque changement de statut, chaque note.
export const candidatureHistorique = sqliteTable("candidature_historique", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  candidatureId: integer("candidature_id").notNull().references(() => candidatures.id, { onDelete: "cascade" }),
  texte: text("texte").notNull(),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Analyse d'un dossier (étage C) : critères, documents exigés, comparaison avec le CV, stratégie.
// Une seule analyse par candidature (refaire l'analyse la remplace). Contenu au format JSON.
export const analyses = sqliteTable("analyses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  candidatureId: integer("candidature_id")
    .notNull()
    .unique()
    .references(() => candidatures.id, { onDelete: "cascade" }),
  contenu: text("contenu").notNull(),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Brouillons d'un dossier (étage D) : lettre de motivation, réponses au formulaire,
// et le rapport de vérification de cohérence. Le dernier brouillon remplace le précédent.
export const brouillons = sqliteTable("brouillons", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  candidatureId: integer("candidature_id")
    .notNull()
    .unique()
    .references(() => candidatures.id, { onDelete: "cascade" }),
  contenu: text("contenu").notNull(), // JSON : lettre, réponses, éléments à compléter
  verification: text("verification"), // JSON : problèmes trouvés par la vérification de cohérence
  documentId: integer("document_id"), // le PDF des brouillons (table documents)
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});

// Simulations d'entretien (étage E). Tant qu'une simulation est « en_cours », les messages
// de l'utilisateur sont traités comme des réponses d'entretien (et non comme des demandes à Awé).
export const entretiens = sqliteTable(
  "entretiens",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    candidatureId: integer("candidature_id").references(() => candidatures.id, { onDelete: "cascade" }),
    statut: text("statut", { enum: ["en_cours", "termine"] }).notNull().default("en_cours"),
    preparation: text("preparation").notNull(), // JSON : compétences évaluées, questions, sources
    echanges: text("echanges").notNull().default("[]"), // JSON : question, réponse, évaluation
    bilan: text("bilan"), // JSON : note globale, points solides, à travailler, plan
    createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
    updatedAt: dateHeure("updated_at").notNull().$defaultFn(maintenant),
  },
  (t) => [index("entretiens_user_idx").on(t.userId, t.statut)],
);

// Programmes surveillés (étage F) : ceux qui reviennent chaque année (ex. Tony Elumelu).
// Awé vérifie chaque semaine si la prochaine édition est annoncée ou ouverte.
export const programmesSuivis = sqliteTable("programmes_suivis", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  nom: text("nom").notNull(),
  organisme: text("organisme"),
  lien: text("lien"),
  derniereInfo: text("derniere_info"), // JSON : statut de l'édition, dates, lien, à la dernière vérification
  verifieLe: dateHeure("verifie_le"),
  createdAt: dateHeure("created_at").notNull().$defaultFn(maintenant),
});
