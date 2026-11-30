// Programmes récurrents surveillés (étage F) : Awé vérifie chaque semaine si la prochaine édition est annoncée ou ouverte.
import { useState, type FormEvent } from "react";
import { api } from "../api";
import { useAwe, useDonnees } from "../contexte";
import { Bouton, Carte, Etiquette, Pastille, Vide } from "./ui";

type Programme = {
  id: number;
  nom: string;
  organisme: string | null;
  verifieLe: string | null;
  derniereInfo: { statut: "ouverte" | "annoncee" | "pas_encore" | "inconnu"; date_ouverture: string | null; date_limite: string | null } | null;
};

const STATUTS = {
  ouverte: { texte: "Ouverte", ton: "accent" },
  annoncee: { texte: "Annoncée", ton: "clair" },
  pas_encore: { texte: "Pas encore annoncée", ton: "gris" },
  inconnu: { texte: "Inconnu", ton: "gris" },
} as const;
const dateFr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "non indiquée");

export function CarteProgrammes() {
  const { notifier } = useAwe();
  const { donnees, recharger } = useDonnees(() => api<Programme[]>("/api/programmes"), []);
  const [nom, setNom] = useState("");

  const agir = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await recharger();
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
    }
  };

  const ajouter = (e: FormEvent) => {
    e.preventDefault();
    if (nom.trim().length < 3) return;
    void agir(() => api("/api/programmes", { methode: "POST", corps: { nom } }));
    setNom("");
  };

  return (
    <Carte className="mt-8">
      <Etiquette>Programmes surveillés</Etiquette>
      <p className="text-sm text-gris">
        Les programmes qui reviennent chaque année. Awé vérifie chaque semaine si la prochaine édition est annoncée ou ouverte, et te prévient avant tout le monde.
      </p>
      <form onSubmit={ajouter} className="mt-3 flex gap-2">
        <input
          value={nom}
          onChange={(e) => setNom(e.target.value)}
          maxLength={200}
          placeholder="Ex. Tony Elumelu Foundation Entrepreneurship Programme"
          aria-label="Programme à surveiller"
          className="min-w-0 flex-1 rounded-full border border-encre/15 bg-white px-4 py-2.5 outline-none focus:border-encre"
        />
        <Bouton type="submit" disabled={nom.trim().length < 3}>
          Surveiller
        </Bouton>
      </form>
      {donnees?.length === 0 && <Vide>Aucun programme surveillé.</Vide>}
      <ul className="mt-4 divide-y divide-encre/8">
        {donnees?.map((p) => {
          const info = p.derniereInfo;
          return (
            <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.nom}</p>
                <p className="text-xs text-gris">
                  {info
                    ? `Ouverture : ${dateFr(info.date_ouverture)} · Date limite : ${dateFr(info.date_limite)}`
                    : "Première vérification au prochain matin."}
                </p>
              </div>
              {info && <Pastille ton={STATUTS[info.statut].ton}>{STATUTS[info.statut].texte}</Pastille>}
              <button onClick={() => agir(() => api(`/api/programmes/${p.id}`, { methode: "DELETE" }))} className="text-sm text-gris underline">
                Arrêter
              </button>
            </li>
          );
        })}
      </ul>
    </Carte>
  );
}
