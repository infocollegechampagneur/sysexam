import { useRef, useState } from "react";
import { FilePlus2, Loader2, Trash2, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { OcrStatus } from "@/components/OcrStatus";
import { TabLabelInput } from "@/components/TabLabelInput";
import { api, formatErr } from "@/lib/api";

export const MAX_EXAM_FILES = 5;

export const ExtraFilesPanel = ({ examId, hasPrimary, files = [], onChange }) => {
  const input = useRef(null);
  const [loading, setLoading] = useState(false);
  const total = (hasPrimary ? 1 : 0) + files.length;
  const full = total >= MAX_EXAM_FILES;

  const upload = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const { data } = await api.post(`/exams/${examId}/files`, fd);
      onChange([...files, data]);
      toast.success(`Document ajouté (${total + 1}/${MAX_EXAM_FILES})`);
    } catch (err) { toast.error(formatErr(err)); } finally { setLoading(false); }
  };
  const remove = async (id) => {
    try { await api.delete(`/exams/${examId}/files/${id}`); onChange(files.filter((x) => x.id !== id)); } catch (err) { toast.error(formatErr(err)); }
  };
  const update = (f) => onChange(files.map((x) => (x.id === f.id ? f : x)));

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5" data-testid="extra-files-panel">
      <input ref={input} type="file" accept=".pdf,.docx" className="hidden" onChange={upload} data-testid="extra-file-input" />
      <div className="flex flex-wrap items-center gap-3">
        <FilePlus2 className="h-5 w-5 text-blue-900" />
        <div className="flex-1">
          <p className="text-sm font-medium text-slate-900">Documents supplémentaires <span className="text-slate-500">({total}/{MAX_EXAM_FILES})</span></p>
          <p className="text-xs text-slate-500">L'élève passe d'un document à l'autre par des onglets. Même règles : PDF ou Word, 20 Mo max, lecture par WordQ / Lexibar si permis.</p>
        </div>
        <Button variant="outline" onClick={() => input.current?.click()} disabled={loading || full || !hasPrimary || !examId} data-testid="add-extra-file-btn">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Ajouter un document"}
        </Button>
      </div>
      {!hasPrimary && <p className="text-xs text-amber-700" data-testid="extra-files-need-primary">Téléversez d'abord le document principal ci-dessus.</p>}
      {files.length > 0 && (
        <ul className="divide-y divide-slate-100" data-testid="extra-files-list">
          {files.map((f, i) => (
            <li key={f.id} className="space-y-2 py-3" data-testid={`extra-file-${i}`}>
              <div className="flex items-center gap-3">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-slate-100 font-mono text-xs font-bold text-slate-700">{i + 2}</span>
                <FileText className="h-4 w-4 shrink-0 text-blue-900" />
                <span className="flex-1 truncate text-sm text-slate-800" data-testid={`extra-file-${i}-name`}>{f.filename}</span>
                <span className="text-xs uppercase text-slate-400">{f.kind}</span>
                <Button variant="ghost" size="sm" className="text-rose-600" onClick={() => remove(f.id)} data-testid={`extra-file-${i}-remove`}><Trash2 className="h-4 w-4" /></Button>
              </div>
              <OcrStatus examId={examId} file={f} onFile={update} extra />
              <TabLabelInput examId={examId} fileId={f.id} file={f} onSaved={update} testId={`extra-file-${i}-label-input`} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
