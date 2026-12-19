import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CopyPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, formatErr } from "@/lib/api";

// Dupliquer un examen : une copie nommée, ou une copie par groupe (« 101, 102, 103 »).
export const DuplicateDialog = ({ exam, open, onOpenChange, onDone }) => {
  const nav = useNavigate();
  const [mode, setMode] = useState("one");
  const [title, setTitle] = useState(`${exam.title} (copie)`);
  const [groups, setGroups] = useState("");
  const [busy, setBusy] = useState(false);
  const list = groups.split(/[,;\n]+/).map((g) => g.trim()).filter(Boolean);

  const run = async () => {
    setBusy(true);
    try {
      if (mode === "many") {
        if (!list.length) { toast.error("Indiquez au moins un groupe"); setBusy(false); return; }
        const { data } = await api.post(`/exams/${exam.id}/duplicate`, { title: exam.title, groups: list });
        toast.success(`${data.created} examen(s) créé(s) : ${data.exams.map((e) => e.code).join(", ")}`);
        onOpenChange(false); onDone?.();
      } else {
        const { data } = await api.post(`/exams/${exam.id}/duplicate`, { title });
        toast.success(`Copie créée : « ${data.title} » (brouillon, code ${data.code})`);
        onOpenChange(false); nav(`/enseignant/examens/${data.id}`);
      }
    } catch (e) { toast.error(formatErr(e)); } finally { setBusy(false); }
  };
  const tab = (k, label, testId) => (
    <button type="button" onClick={() => setMode(k)} data-testid={testId} className={`rounded-md px-3 py-1.5 text-sm font-medium ${mode === k ? "bg-white text-blue-900 shadow-sm" : "text-slate-600"}`}>{label}</button>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="duplicate-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><CopyPlus className="h-5 w-5 text-blue-900" />Dupliquer « {exam.title} »</DialogTitle>
          <DialogDescription>Tout est copié : consignes, questions, documents téléversés, outils, réglages et listes de présences. Les plages horaires et les copies d'élèves ne le sont pas ; chaque examen reçoit un nouveau code et reste en brouillon.</DialogDescription>
        </DialogHeader>
        <div className="flex w-fit gap-1 rounded-lg bg-slate-100 p-1">{tab("one", "Une copie", "duplicate-mode-one")}{tab("many", "Un examen par groupe", "duplicate-mode-many")}</div>
        {mode === "one" ? (
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Nom du nouvel examen</label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} data-testid="duplicate-title-input" />
          </div>
        ) : (
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Groupes (séparés par des virgules)</label>
            <Input value={groups} onChange={(e) => setGroups(e.target.value)} placeholder="101, 102, 103" data-testid="duplicate-groups-input" autoFocus />
            {list.length > 0 && (
              <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-2 text-xs text-slate-700" data-testid="duplicate-preview">
                {list.map((g) => <li key={g}>• {exam.title} — {g}</li>)}
              </ul>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy} data-testid="duplicate-cancel">Annuler</Button>
          <Button onClick={run} disabled={busy} className="bg-blue-900 hover:bg-blue-800" data-testid="duplicate-confirm">
            {busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <CopyPlus className="mr-1 h-4 w-4" />}{mode === "many" ? `Créer ${list.length || ""} examen(s)` : "Dupliquer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
