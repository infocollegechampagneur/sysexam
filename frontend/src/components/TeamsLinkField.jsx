import { useState } from "react";
import { ChevronDown, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export const ExamRelayField = ({ form, set, meta, busy, onTest }) => (
  <div data-testid="exam-relay-field">
    <p className="text-xs font-medium text-slate-700">Adresse courriel du canal Teams de cet examen</p>
    <div className="mt-1 flex gap-2">
      <Input type="email" value={form.relay_email || ""} onChange={(e) => set("relay_email", e.target.value)} placeholder="nomducanal.xxxxx@ca.teams.ms" autoComplete="off" className="bg-white" data-testid="exam-relay-email-input" />
      <Button type="button" variant="outline" disabled={!meta?.id || !form.relay_email || busy} onClick={onTest} data-testid="exam-relay-test-btn">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Send className="mr-1 h-3.5 w-3.5" />Tester</>}</Button>
    </div>
    <p className="mt-1 text-xs text-slate-500">Chaque demande d'aide de cet examen est publiée une seule fois dans ce canal ; seuls les membres de l'équipe le voient.</p>
  </div>
);

export const CHANNEL_STEPS = [
  "Dans Teams, ouvrez le canal (standard) de l'équipe où les alertes doivent apparaître → « ⋯ » à côté du nom du canal → « Obtenir l'adresse e-mail » → Copier. Collez-la ci-dessus, enregistrez l'examen, puis « Tester ».",
  "Dans cette même fenêtre, cliquez « Paramètres avancés » et choisissez « Tout le monde peut envoyer des e-mails à cette adresse » (ou ajoutez le domaine de l'expéditeur du serveur dans la liste des domaines autorisés).",
  "Si rien n'apparaît après 1 à 2 minutes : Centre d'administration Teams → Teams → Paramètres Teams → Intégration de la messagerie → « Les utilisateurs peuvent envoyer des e-mails à une adresse de canal » = Activé, et la liste « Accepter les e-mails de canal provenant de ces domaines SMTP » doit être vide ou contenir le domaine expéditeur du serveur (MAIL_FROM).",
  "Limite Microsoft : les canaux privés et partagés n'ont pas d'adresse courriel ; utilisez un canal standard (l'équipe elle-même peut être privée).",
];

export const WEBHOOK_STEPS = [
  "Dans le canal : « ⋯ » → « Flux de travail » → « Lors de la réception d'une requête de lien de rappel HTTP, envoyer un message dans… ».",
  "« Qui peut déclencher le flux de travail ? » doit offrir « Tout le monde » (sinon votre organisation l'interdit : restez avec l'adresse courriel du canal).",
  "« Ajouter le flux de travail » → « Copier le lien du webhook » → collez-le dans le champ Méthode A → Enregistrer → Tester.",
];

export const TeamsHelpSteps = ({ testId = "teams-help" }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen((s) => !s)} className="mt-2 flex items-center gap-1 text-xs font-medium text-indigo-800" data-testid={`${testId}-toggle`}>
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />Comment obtenir l'adresse du canal ? Rien ne s'affiche ?
      </button>
      {open && (
        <div className="mt-2 space-y-3 text-xs text-slate-700" data-testid={`${testId}-steps`}>
          <div>
            <p className="font-semibold text-slate-800">Adresse courriel du canal (méthode simple)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{CHANNEL_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
          <div>
            <p className="font-semibold text-slate-800">Méthode A — lien webhook Teams (facultatif)</p>
            <ol className="mt-1 list-decimal space-y-1 pl-5">{WEBHOOK_STEPS.map((s, i) => <li key={i}>{s}</li>)}</ol>
          </div>
        </div>
      )}
    </>
  );
};
