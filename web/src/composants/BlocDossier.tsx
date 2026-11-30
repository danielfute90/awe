// Les brouillons d'un dossier (étage D) : vérification, lettre, réponses (avec bouton Copier), PDF.
import type { Dossier } from "../api";
import { useAwe } from "../contexte";
import { Pastille } from "./ui";

const GRAVITE = { bloquant: { texte: "Bloquant", ton: "danger" }, a_corriger: { texte: "À corriger", ton: "clair" }, conseil: { texte: "Conseil", ton: "gris" } } as const;

function Copier({ texte }: { texte: string }) {
  const { notifier } = useAwe();
  return (
    <button
      onClick={() => navigator.clipboard.writeText(texte).then(() => notifier("Copié."), () => notifier("Copie impossible"))}
      className="text-xs font-semibold text-accent underline"
    >
      Copier
    </button>
  );
}

/** Un texte de brouillon : les trous « [À COMPLÉTER : ...] » sont surlignés pour ne pas les oublier. */
function Texte({ texte }: { texte: string }) {
  const morceaux = texte.split(/(\[À COMPLÉTER[^\]]*\])/g);
  return (
    <p className="mt-1 whitespace-pre-wrap text-sm">
      {morceaux.map((m, i) =>
        m.startsWith("[À COMPLÉTER") ? (
          <mark key={i} className="rounded bg-danger/10 px-1 font-semibold text-danger">
            {m}
          </mark>
        ) : (
          m
        ),
      )}
    </p>
  );
}

export function BlocDossier({ d }: { d: Dossier }) {
  const { brouillon: b, verification: v } = d;
  const pointsBloquants = (v?.affirmations_non_prouvees.length ?? 0) + (v?.problemes.filter((p) => p.gravite === "bloquant").length ?? 0);
  return (
    <div className="mt-3 rounded-2xl bg-fond p-4">
      {v && (
        <section>
          <h3 className="font-titre text-sm font-bold">
            Vérification {pointsBloquants === 0 ? "· aucun point bloquant" : `· ${pointsBloquants} point(s) bloquant(s)`}
          </h3>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {v.affirmations_non_prouvees.map((a, i) => (
              <li key={`a${i}`}>
                <Pastille ton="danger">Non prouvé par ton CV</Pastille> <span className="ml-1">{a}</span>
              </li>
            ))}
            {v.problemes.map((p, i) => (
              <li key={`p${i}`}>
                <Pastille ton={GRAVITE[p.gravite].ton}>{GRAVITE[p.gravite].texte}</Pastille> <span className="ml-1">{p.texte}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {b.lettre_motivation && (
        <section className="mt-4">
          <div className="flex items-center gap-3">
            <h3 className="font-titre text-sm font-bold">Lettre de motivation</h3>
            <Copier texte={b.lettre_motivation} />
          </div>
          <Texte texte={b.lettre_motivation} />
        </section>
      )}

      {b.reponses.map((r, i) => (
        <section key={i} className="mt-4">
          <div className="flex items-center gap-3">
            <h3 className="font-titre text-sm font-bold">
              Question {i + 1} : {r.question}
            </h3>
            <Copier texte={r.reponse} />
          </div>
          <Texte texte={r.reponse} />
        </section>
      ))}

      {d.documentId && (
        <a href={`/api/documents/${d.documentId}/file?telecharger=1`} className="mt-4 inline-block text-sm font-semibold underline">
          Télécharger le PDF des brouillons
        </a>
      )}
    </div>
  );
}
