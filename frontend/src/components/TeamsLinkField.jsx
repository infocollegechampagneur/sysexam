import { useState } from "react";
import { ChevronDown } from "lucide-react";

export const TEAMS_STEPS = [
  "Dans Teams, ouvrez le clavardage de groupe (ou le canal) où les alertes doivent arriver.",
  "Cliquez sur « ⋯ » → « Flux de travail », puis cherchez « webhook » et choisissez « Lors de la réception d'une requête de lien de rappel HTTP, envoyer un message dans… » (anciennement « Publier dans un canal lorsqu'une demande de webhook est reçue »).",
  "Cliquez « Ajouter le flux de travail », puis « Copier le lien du webhook ».",
  "Collez le lien ci-dessus, enregistrez l'examen, puis cliquez « Tester ». Une carte apparaît dans Teams en quelques secondes.",
  "Si le test répond 401 : « Modifier » le flux → ouvrez le premier bloc → « Qui peut déclencher le flux ? » = « Tout le monde » → Enregistrer → recopiez le lien.",
  "Toutes les personnes membres de ce clavardage ou canal voient l'alerte : inutile de configurer chaque collègue.",
];

export const TeamsHelpSteps = ({ testId = "teams-help" }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((s) => !s)} className="mt-2 flex items-center gap-1 text-xs font-medium text-indigo-800" data-testid={`${testId}-toggle`}>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />Comment obtenir le lien Teams ?
      </button>
      {open && <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-slate-700" data-testid={`${testId}-steps`}>{TEAMS_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>}
    </>
  );
};
