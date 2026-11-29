import { useState } from "react";
import { ChevronDown } from "lucide-react";

export const TEAMS_STEPS = [
  "Dans Teams, ouvrez le clavardage de groupe (ou le canal) où les alertes doivent arriver.",
  "Cliquez sur « ⋯ » → « Flux de travail », cherchez « webhook » et choisissez « Lors de la réception d'une requête de lien de rappel HTTP, envoyer un message dans… ».",
  "Dans « Qui peut déclencher le flux de travail ? », choisissez « Tout le monde ». Si ce choix n'apparaît pas (seulement « …dans mon locataire »), votre organisation l'interdit : utilisez la méthode par courriel ci-dessous.",
  "Cliquez « Ajouter le flux de travail », puis « Copier le lien du webhook », collez-le ci-dessus, enregistrez, puis « Tester ».",
];

export const EMAIL_STEPS = [
  "Dans MonExamEnLigne → Mon profil, cochez « Recevoir aussi l'alerte à mon courriel ». Chaque demande d'aide vous arrive alors par courriel avec l'objet « [MonExam] … ».",
  "Allez sur make.powerautomate.com (connexion avec votre compte scolaire) → « Créer » → « Flux de cloud automatisé ».",
  "Déclencheur : « Lorsqu'un nouveau courriel arrive (V3) » (Office 365 Outlook) → « Paramètres avancés » → Filtre d'objet : [MonExam]",
  "Ajoutez une étape : Microsoft Teams → « Publier un message dans une conversation ou un canal » → Publier en tant que : Bot de flux · Publier dans : Clavardage de groupe (ou Canal) · choisissez « Groupe Soutien Examen… » · Message : insérez « Objet » puis « Corps ».",
  "Enregistrez. Cliquez « Tester » dans Mon profil : le courriel part, et la carte apparaît dans le clavardage quelques secondes plus tard.",
  "Toutes les personnes membres du clavardage voient l'alerte ; aucun droit administrateur n'est nécessaire.",
];

export const TeamsHelpSteps = ({ testId = "teams-help" }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((s) => !s)} className="mt-2 flex items-center gap-1 text-xs font-medium text-indigo-800" data-testid={`${testId}-toggle`}>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />Comment obtenir le lien Teams ? Et si « Tout le monde » n'est pas offert ?
      </button>
      {open && (
        <div className="mt-2 space-y-3 text-xs text-slate-700" data-testid={`${testId}-steps`}>
          <div>
            <p className="font-semibold text-slate-800">Méthode A — lien webhook (si « Tout le monde » est offert)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{TEAMS_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
          <div>
            <p className="font-semibold text-slate-800">Méthode B — par courriel, sans administrateur (recommandée si A est bloquée)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{EMAIL_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
        </div>
      )}
    </>
  );
};
