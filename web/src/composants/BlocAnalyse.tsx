// L'analyse d'un dossier (étage C) : critères comparés au CV, documents, manques, stratégie.
import type { Analyse } from "../api";
import { Pastille } from "./ui";

const EVALUATIONS = {
  rempli: { texte: "Rempli", ton: "accent" },
  partiel: { texte: "Partiel", ton: "clair" },
  manquant: { texte: "Manquant", ton: "danger" },
  a_confirmer: { texte: "À confirmer", ton: "gris" },
} as const;

function Liste({ titre, elements, numerotee = false }: { titre: string; elements: string[]; numerotee?: boolean }) {
  if (elements.length === 0) return null;
  const Balise = numerotee ? "ol" : "ul";
  return (
    <section className="mt-4">
      <h3 className="font-titre text-sm font-bold">{titre}</h3>
      <Balise className={`mt-1 flex flex-col gap-1 pl-5 text-sm ${numerotee ? "list-decimal" : "list-disc"}`}>
        {elements.map((e, i) => (
          <li key={i}>{e}</li>
        ))}
      </Balise>
    </section>
  );
}

export function BlocAnalyse({ a }: { a: Analyse }) {
  return (
    <div className="mt-3 rounded-2xl bg-fond p-4">
      <p className="text-sm">{a.resume_offre}</p>

      {a.criteres.length > 0 && (
        <section className="mt-4">
          <h3 className="font-titre text-sm font-bold">Critères comparés à ton CV</h3>
          <ul className="mt-2 flex flex-col gap-2">
            {a.criteres.map((c, i) => (
              <li key={i} className="text-sm">
                <Pastille ton={EVALUATIONS[c.evaluation].ton}>{EVALUATIONS[c.evaluation].texte}</Pastille> <span className="ml-1">{c.critere}</span>
                {c.preuve && <p className="mt-1 pl-1 text-xs text-gris">Ton CV : « {c.preuve} »</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <Liste titre="Documents exigés" elements={a.documents_exiges.map((d) => `${d.document}${d.dans_le_cv === "a_fournir" ? " (à préparer)" : ""}`)} />
      <Liste titre="Ce qui manque" elements={a.manques} />
      <Liste titre="Stratégie" elements={a.strategie} numerotee />
      <Liste titre="Questions du formulaire" elements={a.questions_formulaire} />
      <Liste titre="Points de vigilance" elements={a.points_vigilance} />

      {a.documents_lus.length > 0 && (
        <p className="mt-4 text-xs text-gris">
          Lu :{" "}
          {a.documents_lus.map((d, i) => (
            <span key={i}>
              {i > 0 && ", "}
              <a href={d.lien} target="_blank" rel="noopener noreferrer" className="underline">
                {d.titre}
              </a>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}
