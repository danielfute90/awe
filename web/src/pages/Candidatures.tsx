// Candidatures : le tableau de bord (chiffres clés) et le suivi de chaque dossier
// (statut, date limite, historique, notes). Synchronisé en direct avec Telegram.
import { useState, type FormEvent } from "react";
import { api, type Candidature, type Chiffres, type StatutCandidature } from "../api";
import { BlocAnalyse } from "../composants/BlocAnalyse";
import { naviguer } from "../App";
import { BlocDossier } from "../composants/BlocDossier";
import { CarteProgrammes } from "../composants/CarteProgrammes";
import { Bouton, Carte, Etiquette, Pastille, Titre, Vide, formaterDate } from "../composants/ui";
import { useAwe, useDonnees } from "../contexte";
import { dateFr, joursAvant } from "./Opportunites";

const STATUTS: Record<StatutCandidature, { texte: string; ton: "accent" | "clair" | "gris" | "danger" | "noir" }> = {
  a_preparer: { texte: "À préparer", ton: "clair" },
  envoyee: { texte: "Envoyée, en attente", ton: "noir" },
  acceptee: { texte: "Acceptée", ton: "accent" },
  refusee: { texte: "Refusée", ton: "gris" },
  abandonnee: { texte: "Abandonnée", ton: "gris" },
};

function Chiffre({ valeur, libelle }: { valeur: number; libelle: string }) {
  return (
    <Carte className="!p-5">
      <p className="font-titre text-3xl font-extrabold">{valeur}</p>
      <p className="mt-1 text-sm text-gris">{libelle}</p>
    </Carte>
  );
}

function Dossier({ c, numero, apres }: { c: Candidature; numero: number; apres: () => Promise<void> }) {
  const { moi, notifier } = useAwe();
  const [note, setNote] = useState("");
  const [ouvert, setOuvert] = useState(false);
  const [analyseOuverte, setAnalyseOuverte] = useState(false);
  const [analyseEnCours, setAnalyseEnCours] = useState(false);
  const [dossierOuvert, setDossierOuvert] = useState(false);
  const [dossierEnCours, setDossierEnCours] = useState(false);
  const [infos, setInfos] = useState("");
  const [entretienEnCours, setEntretienEnCours] = useState(false);
  const jours = c.dateLimite ? joursAvant(c.dateLimite) : null;

  const modifier = async (corps: { statut?: StatutCandidature; note?: string }) => {
    try {
      await api(`/api/candidatures/${c.id}`, { methode: "PATCH", corps });
      await apres();
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
    }
  };

  const analyser = async () => {
    setAnalyseEnCours(true);
    try {
      await api(`/api/candidatures/${c.id}/analyser`, { methode: "POST" });
      await apres();
      setAnalyseOuverte(true);
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
    } finally {
      setAnalyseEnCours(false);
    }
  };

  const preparer = async () => {
    setDossierEnCours(true);
    try {
      await api(`/api/candidatures/${c.id}/dossier`, { methode: "POST", corps: infos.trim() ? { infos } : {} });
      await apres();
      setDossierOuvert(true);
      setInfos("");
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
    } finally {
      setDossierEnCours(false);
    }
  };

  // La simulation se déroule dans la Conversation : on la prépare, puis on y va.
  const simuler = async () => {
    setEntretienEnCours(true);
    try {
      await api(`/api/candidatures/${c.id}/entretien`, { methode: "POST" });
      naviguer("/");
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
      setEntretienEnCours(false);
    }
  };

  const ajouterNote = (e: FormEvent) => {
    e.preventDefault();
    if (!note.trim()) return;
    void modifier({ note });
    setNote("");
  };

  return (
    <li className="flex gap-4">
      <div className="flex flex-col items-center">
        <span className="font-titre text-lg font-bold text-gris">{numero}</span>
        <span className="mt-1 w-px flex-1 bg-encre/12" />
      </div>
      <Carte className="mb-4 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-titre text-lg font-bold leading-snug">{c.titre}</h2>
            {c.organisme && <p className="text-sm text-gris">{c.organisme}</p>}
          </div>
          <Pastille ton={STATUTS[c.statut].ton}>{STATUTS[c.statut].texte}</Pastille>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          {c.statut === "a_preparer" && jours !== null && (
            <Pastille ton={jours <= 7 ? "danger" : "clair"}>
              {jours < 0 ? "Date limite passée" : jours === 0 ? "Date limite aujourd'hui" : `Date limite dans ${jours} jour${jours > 1 ? "s" : ""}`}
            </Pastille>
          )}
          <span className="text-gris">Date limite : {dateFr(c.dateLimite)}</span>
          {c.lien && (
            <a href={c.lien} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
              Voir l'offre
            </a>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label className="text-sm text-gris" htmlFor={`statut-${c.id}`}>
            Statut
          </label>
          <select
            id={`statut-${c.id}`}
            value={c.statut}
            onChange={(e) => modifier({ statut: e.target.value as StatutCandidature })}
            className="rounded-full border border-encre/15 bg-white px-4 py-2 text-sm outline-none focus:border-encre"
          >
            {Object.entries(STATUTS).map(([valeur, { texte }]) => (
              <option key={valeur} value={valeur}>
                {texte}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-2">
            {c.analyse && (
              <button onClick={() => setAnalyseOuverte(!analyseOuverte)} aria-expanded={analyseOuverte} className="text-sm font-semibold underline">
                {analyseOuverte ? "Masquer l'analyse du dossier" : "Voir l'analyse du dossier"}
              </button>
            )}
            <Bouton variante="discret" onClick={analyser} disabled={analyseEnCours} className="!py-2 text-sm">
              {analyseEnCours ? "Analyse en cours (1 à 2 min)..." : c.analyse ? "Refaire l'analyse" : "Analyser le dossier"}
            </Bouton>
          </div>
          {c.analyse && analyseOuverte && <BlocAnalyse a={c.analyse} />}
        </div>

        {c.statut === "a_preparer" && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-2">
              {c.dossier && (
                <button onClick={() => setDossierOuvert(!dossierOuvert)} aria-expanded={dossierOuvert} className="text-sm font-semibold underline">
                  {dossierOuvert ? "Masquer les brouillons" : "Voir les brouillons du dossier"}
                </button>
              )}
              <Bouton variante="discret" onClick={preparer} disabled={dossierEnCours} className="!py-2 text-sm">
                {dossierEnCours ? "Rédaction et vérification (1 à 2 min)..." : c.dossier ? "Refaire les brouillons" : "Préparer le dossier"}
              </Bouton>
            </div>
            <textarea
              value={infos}
              onChange={(e) => setInfos(e.target.value)}
              maxLength={3000}
              rows={2}
              placeholder="Informations à ajouter (facultatif) : ex. « stage à l'INRAB de juin à août 2025, analyse de rendements de maïs »"
              aria-label={`Informations pour le dossier ${c.titre}`}
              className="mt-2 w-full rounded-2xl border border-encre/15 bg-white px-4 py-2 text-sm outline-none focus:border-encre"
            />
            {c.dossier && dossierOuvert && <BlocDossier d={c.dossier} />}
          </div>
        )}

        {(c.statut === "a_preparer" || c.statut === "envoyee") && (
          <div className="mt-4">
            <Bouton variante="discret" onClick={simuler} disabled={entretienEnCours} className="!py-2 text-sm">
              {entretienEnCours ? "Préparation de l'entretien (1 min)..." : "Simuler l'entretien"}
            </Bouton>
            <p className="mt-1 text-xs text-gris">
              Awé cherche les questions de cet organisme puis te fait passer l'entretien dans la Conversation. Écris « stop » pour finir.
            </p>
          </div>
        )}

        <form onSubmit={ajouterNote} className="mt-3 flex gap-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            placeholder="Ajouter une note (ex. entretien le 10 janvier)"
            aria-label={`Note pour ${c.titre}`}
            className="min-w-0 flex-1 rounded-full border border-encre/15 bg-white px-4 py-2 text-sm outline-none focus:border-encre"
          />
          <Bouton type="submit" variante="discret" disabled={!note.trim()} className="!py-2 text-sm">
            Noter
          </Bouton>
        </form>

        {c.historique.length > 0 && (
          <div className="mt-4">
            <button onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} className="text-sm font-medium text-gris underline">
              Historique ({c.historique.length})
            </button>
            {ouvert && (
              <ol className="mt-2 flex flex-col gap-1.5 text-sm">
                {c.historique.map((h) => (
                  <li key={h.id}>
                    <span className="text-gris">{formaterDate(h.createdAt, moi.fuseau)} · </span>
                    {h.texte}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </Carte>
    </li>
  );
}

export function PageCandidatures() {
  const { donnees, recharger } = useDonnees(
    () => api<{ chiffres: Chiffres; candidatures: Candidature[] }>("/api/candidatures"),
    ["candidatures"],
  );
  const recharge = async () => {
    await recharger();
  };
  const enCours = donnees?.candidatures.filter((c) => c.statut === "a_preparer" || c.statut === "envoyee") ?? [];
  const terminees = donnees?.candidatures.filter((c) => !enCours.includes(c)) ?? [];

  return (
    <>
      <Titre sous="Tes dossiers, leurs dates limites et leur historique.">Candidatures</Titre>

      {donnees && (
        <div className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Chiffre valeur={donnees.chiffres.detectees} libelle="Opportunités détectées" />
          <Chiffre valeur={donnees.chiffres.aTraiter} libelle="À traiter" />
          <Chiffre valeur={donnees.chiffres.envoyees} libelle="Candidatures envoyées" />
          <Chiffre valeur={donnees.chiffres.enAttente} libelle="En attente de réponse" />
        </div>
      )}

      {donnees?.candidatures.length === 0 && (
        <Carte>
          <Vide>Aucune candidature suivie. Touche « Ça m'intéresse » sur une opportunité, ici ou sous le résumé Telegram du matin.</Vide>
        </Carte>
      )}

      {enCours.length > 0 && (
        <>
          <Etiquette>En cours</Etiquette>
          <ol>
            {enCours.map((c, i) => (
              <Dossier key={c.id} c={c} numero={i + 1} apres={recharge} />
            ))}
          </ol>
        </>
      )}
      {terminees.length > 0 && (
        <>
          <Etiquette>Terminées</Etiquette>
          <ol>
            {terminees.map((c, i) => (
              <Dossier key={c.id} c={c} numero={i + 1} apres={recharge} />
            ))}
          </ol>
        </>
      )}
      <CarteProgrammes />
    </>
  );
}
