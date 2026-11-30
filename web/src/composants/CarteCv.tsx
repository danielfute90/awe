// Le CV (étage C) : envoi du PDF, lecture de ce qu'Awé en a retenu, suppression.
import { useEffect, useState, type ChangeEvent } from "react";
import { api } from "../api";
import { useAwe } from "../contexte";
import { Bouton, Carte, Etiquette, formaterDate } from "./ui";

type Cv = { texte: string | null; misAJour: string | null };

/** Fichier → base64 (sans l'en-tête "data:...;base64,"). */
const enBase64 = (fichier: File) =>
  new Promise<string>((ok, ko) => {
    const lecteur = new FileReader();
    lecteur.onload = () => ok(String(lecteur.result).split(",")[1] ?? "");
    lecteur.onerror = () => ko(new Error("Lecture du fichier impossible"));
    lecteur.readAsDataURL(fichier);
  });

export function CarteCv() {
  const { moi, notifier } = useAwe();
  const [cv, setCv] = useState<Cv | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [ouvert, setOuvert] = useState(false);

  useEffect(() => {
    api<Cv>("/api/cv").then(setCv).catch(() => setCv({ texte: null, misAJour: null }));
  }, []);

  const envoyer = async (e: ChangeEvent<HTMLInputElement>) => {
    const fichier = e.target.files?.[0];
    e.target.value = "";
    if (!fichier) return;
    if (fichier.size > 5 * 1024 * 1024) return notifier("Ton CV dépasse 5 Mo.");
    setEnCours(true);
    try {
      const { texte } = await api<{ texte: string }>("/api/cv", { methode: "POST", corps: { pdf: await enBase64(fichier) } });
      setCv({ texte, misAJour: new Date().toISOString() });
      setOuvert(true);
      notifier("CV enregistré. Vérifie ce qu'Awé en a retenu.");
    } catch (err) {
      notifier(err instanceof Error ? err.message : "Envoi impossible");
    } finally {
      setEnCours(false);
    }
  };

  const supprimer = async () => {
    if (!confirm("Supprimer ton CV d'Awé ? Les prochaines analyses ne pourront plus comparer ton parcours.")) return;
    await api("/api/cv", { methode: "DELETE" });
    setCv({ texte: null, misAJour: null });
  };

  return (
    <Carte className="mt-6">
      <Etiquette>Ton CV</Etiquette>
      <p className="text-sm text-gris">
        Awé le lit une fois et le transcrit fidèlement. C'est sa seule source sur ton parcours pour analyser tes candidatures : il n'y ajoute jamais rien.
        Tu peux aussi l'envoyer en PDF sur Telegram.
      </p>
      {cv?.texte ? (
        <>
          <p className="mt-3 text-sm">
            Enregistré{cv.misAJour ? ` le ${formaterDate(cv.misAJour, moi.fuseau)}` : ""}.{" "}
            <button onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} className="font-medium underline">
              {ouvert ? "Masquer" : "Voir ce qu'Awé en a retenu"}
            </button>
          </p>
          {ouvert && <pre className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl bg-fond p-4 font-texte text-sm">{cv.texte}</pre>}
        </>
      ) : (
        cv && <p className="mt-3 text-sm font-medium">Aucun CV pour l'instant.</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <label className={`cursor-pointer rounded-full bg-accent px-5 py-2.5 font-semibold text-white hover:bg-accent-fonce ${enCours ? "pointer-events-none opacity-50" : ""}`}>
          {enCours ? "Lecture du CV..." : cv?.texte ? "Remplacer mon CV (PDF)" : "Envoyer mon CV (PDF)"}
          <input type="file" accept="application/pdf" onChange={envoyer} className="sr-only" />
        </label>
        {cv?.texte && (
          <Bouton variante="danger" onClick={supprimer}>
            Supprimer
          </Bouton>
        )}
      </div>
    </Carte>
  );
}
