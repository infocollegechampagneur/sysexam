import { useEffect, useState } from "react";
import { Tag } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { api, formatErr } from "@/lib/api";

export const TabLabelInput = ({ examId, fileId, file, onSaved, testId }) => {
  const [v, setV] = useState(file?.label || "");
  useEffect(() => setV(file?.label || ""), [file?.label, file?.id]);
  const save = async () => {
    const label = v.trim().slice(0, 40);
    if (label === (file?.label || "")) return;
    try { await api.patch(`/exams/${examId}/files/${fileId}`, { label }); onSaved({ ...file, label }); toast.success(label ? `Onglet renommé « ${label} »` : "Nom de fichier rétabli"); } catch (e) { toast.error(formatErr(e)); }
  };
  return (
    <label className="flex items-center gap-2 text-xs text-slate-600">
      <Tag className="h-3.5 w-3.5 shrink-0 text-blue-900" />
      <span className="shrink-0">Titre de l'onglet</span>
      <Input value={v} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder={file?.filename || "ex. Texte 1"} className="h-8 max-w-xs bg-white text-xs" data-testid={testId} />
    </label>
  );
};
