// Opportunités : tout ce que la veille du matin a trouvé, par catégorie.
// Bouton « Ça m'intéresse » : l'offre passe dans les candidatures, avec rappels avant la date limite.
import { useState } from "react";
import { api, type Opportunite } from "../api";
import { Bouton, Carte, Pastille, Titre, Vide, formaterDate } from "../composants/ui";
import { useAwe, useDonnees } from "../contexte";

const CATEGORIES: Record<string, string> = {
  stage: "Stages",
  freelance: "Freelance",
  concours: "Concours",
  hackathon: "Hackathons",
  evenement: "Conférences et forums",
  entrepreneuriat: "Entrepreneuriat",
  financement: "Bourses et financements",
  formation: "Formations",
};

/** "2027-01-29" → "29/01/2027". */
export const dateFr = (d: string | null) => (d ? d.split("-").reverse().join("/") : "non indiquée");

/** Nombre de jours avant une date AAAA-MM-JJ (négatif si passée). */
export function joursAvant(date: string) {
  const aujourdhui = new Date();
  aujourdhui.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${date}T00:00:00`).getTime() - aujourdhui.getTime()) / 86_400_000);
}

export function PageOpportunites() {
  const { moi, notifier } = useAwe();
  const { donnees, recharger } = useDonnees(() => api<Opportunite[]>("/api/opportunites"), ["candidatures"]);
  const [filtre, setFiltre] = useState<string | null>(null);

  const suivre = async (o: Opportunite) => {
    try {
      const r = await api<{ rappels: number }>(`/api/opportunites/${o.id}/suivre`, { methode: "POST" });
      notifier(r.rappels > 0 ? `Ajoutée à tes candidatures, ${r.rappels} rappel(s) programmé(s).` : "Ajoutée à tes candidatures.");
      await recharger();
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Erreur");
    }
  };

  const visibles = donnees?.filter((o) => !filtre || o.categorie === filtre) ?? [];
  const presentes = Object.keys(CATEGORIES).filter((c) => donnees?.some((o) => o.categorie === c));

  return (
    <>
      <Titre sous="Trouvées chaque matin à 7 h sur le web, d'après ton profil.">Opportunités</Titre>

      {presentes.length > 1 && (
        <div className="mb-5 flex flex-wrap gap-2">
          <button onClick={() => setFiltre(null)} className={`rounded-full px-4 py-1.5 text-sm font-medium ${!filtre ? "bg-encre text-white" : "bg-encre/6 text-gris"}`}>
            Toutes
          </button>
          {presentes.map((c) => (
            <button
              key={c}
              onClick={() => setFiltre(c)}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${filtre === c ? "bg-encre text-white" : "bg-encre/6 text-gris"}`}
            >
              {CATEGORIES[c]}
            </button>
          ))}
        </div>
      )}

      {donnees?.length === 0 && (
        <Carte>
          <Vide>Aucune opportunité pour l'instant. La veille tourne chaque matin à 7 h si ton profil est rempli dans Réglages.</Vide>
        </Carte>
      )}

      <ul className="flex flex-col gap-4">
        {visibles.map((o) => {
          const jours = o.dateLimite ? joursAvant(o.dateLimite) : null;
          return (
            <li key={o.id}>
              <Carte>
                <div className="flex flex-wrap items-center gap-2">
                  <Pastille ton="gris">{CATEGORIES[o.categorie] ?? o.categorie}</Pastille>
                  {jours !== null && jours >= 0 && <Pastille ton={jours <= 7 ? "danger" : "clair"}>{jours === 0 ? "Date limite aujourd'hui" : `Date limite dans ${jours} j`}</Pastille>}
                  <span className="ml-auto text-xs text-gris">Trouvée le {formaterDate(o.createdAt, moi.fuseau)}</span>
                </div>
                <h2 className="mt-3 font-titre text-lg font-bold leading-snug">{o.titre}</h2>
                {o.organisme && <p className="text-sm text-gris">{o.organisme}</p>}
                <p className="mt-2">{o.resume}</p>
                <dl className="mt-3 grid gap-1 text-sm">
                  {o.avantage && (
                    <div>
                      <dt className="inline font-semibold">Avantage : </dt>
                      <dd className="inline">{o.avantage}</dd>
                    </div>
                  )}
                  {o.conditions && (
                    <div>
                      <dt className="inline font-semibold">Conditions : </dt>
                      <dd className="inline">{o.conditions}</dd>
                    </div>
                  )}
                  <div className="text-gris">
                    Ouverture : {dateFr(o.dateOuverture)} · Date limite : {dateFr(o.dateLimite)}
                  </div>
                </dl>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {o.suivie ? (
                    <Pastille ton="accent">Dans tes candidatures</Pastille>
                  ) : (
                    <Bouton onClick={() => suivre(o)}>Ça m'intéresse</Bouton>
                  )}
                  <a href={o.lien} target="_blank" rel="noopener noreferrer" className="rounded-full bg-encre/6 px-5 py-2.5 font-semibold hover:bg-encre/12">
                    Voir l'offre
                  </a>
                </div>
              </Carte>
            </li>
          );
        })}
      </ul>
    </>
  );
}
