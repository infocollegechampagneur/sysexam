import { useState } from "react";
import { ChevronDown, Copy, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const tagOf = (alertKey) => (alertKey ? `[MonExam:${alertKey}]` : "[MonExam]");

export const ExamRelayField = ({ form, set, meta, busy, onTest }) => {
  const tag = tagOf(meta?.alert_key);
  const copy = () => { navigator.clipboard?.writeText(tag); toast.success(`Étiquette ${tag} copiée`); };
  return (
    <div data-testid="exam-relay-field">
      <p className="text-xs font-medium text-slate-700">Courriel relais (votre boîte scolaire, où le flux Power Automate écoute)</p>
      <div className="mt-1 flex gap-2">
        <Input type="email" value={form.relay_email || ""} onChange={(e) => set("relay_email", e.target.value)} placeholder="prenom.nom@champagneur.qc.ca" autoComplete="off" className="bg-white" data-testid="exam-relay-email-input" />
        <Button type="button" variant="outline" disabled={!meta?.id || !form.relay_email || busy} onClick={onTest} data-testid="exam-relay-test-btn">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Send className="mr-1 h-3.5 w-3.5" />Tester</>}</Button>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <span>Étiquette unique de cet examen (filtre d'objet du flux) :</span>
        <code className="rounded bg-white px-2 py-0.5 font-mono text-[13px] text-indigo-900 ring-1 ring-indigo-200" data-testid="exam-alert-tag">{meta?.alert_key ? tag : "disponible après le premier enregistrement"}</code>
        {meta?.alert_key && <button type="button" onClick={copy} className="inline-flex items-center gap-1 text-indigo-800" data-testid="exam-alert-tag-copy"><Copy className="h-3 w-3" />Copier</button>}
      </div>
    </div>
  );
};

const stepsFor = (tag) => [
  "Dans Teams, créez (ou choisissez) le clavardage de groupe réservé à cet examen et ajoutez-y les gestionnaires et surveillants concernés.",
  "Allez sur make.powerautomate.com (compte scolaire) → « Créer » → « Flux de cloud automatisé » → nommez-le avec le titre de l'examen.",
  `Déclencheur : « Lorsqu'un nouveau courriel arrive (V3) » (Office 365 Outlook) → « Afficher les options avancées » → Filtre d'objet : ${tag}`,
  "Étape suivante : Microsoft Teams → « Publier un message dans une conversation ou un canal » → Publier en tant que : Bot de flux · Publier dans : Clavardage de groupe · choisissez le clavardage · Message : insérez « Objet » puis « Corps ».",
  "Enregistrez le flux, puis cliquez « Tester » ci-dessus : un seul courriel part avec cette étiquette et la carte apparaît dans le clavardage.",
  "Grâce à l'étiquette, ce flux ne réagit qu'aux demandes de cet examen : rien pour les autres examens, et une seule carte par demande.",
];

export const WEBHOOK_STEPS = [
  "Dans le clavardage ou canal Teams : « ⋯ » → « Flux de travail » → « Lors de la réception d'une requête de lien de rappel HTTP, envoyer un message dans… ».",
  "« Qui peut déclencher le flux de travail ? » doit offrir « Tout le monde ». Si seul « …dans mon locataire » apparaît, votre organisation l'interdit : utilisez la méthode par courriel.",
  "« Ajouter le flux de travail » → « Copier le lien du webhook » → collez-le dans le champ Méthode A → Enregistrer → Tester.",
];

export const TeamsHelpSteps = ({ testId = "teams-help", alertKey }) => {
  const [open, setOpen] = useState(false);
  const tag = alertKey ? tagOf(alertKey) : "[MonExam:ÉTIQUETTE]";
  return (
    <>
      <button type="button" onClick={() => setOpen((s) => !s)} className="mt-2 flex items-center gap-1 text-xs font-medium text-indigo-800" data-testid={`${testId}-toggle`}>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />Comment configurer Teams (3 minutes, sans administrateur) ?
      </button>
      {open && (
        <div className="mt-2 space-y-3 text-xs text-slate-700" data-testid={`${testId}-steps`}>
          <div>
            <p className="font-semibold text-slate-800">Méthode recommandée — courriel relais + flux Power Automate</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{stepsFor(tag).map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
          <div>
            <p className="font-semibold text-slate-800">Méthode A — lien webhook Teams (seulement si « Tout le monde » est offert)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{WEBHOOK_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
        </div>
      )}
    </>
  );
};
