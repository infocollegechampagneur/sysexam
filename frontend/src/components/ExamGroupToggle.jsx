import { useEffect, useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/lib/api";

export const ExamGroupToggle = ({ value, onChange }) => {
  const [g, setG] = useState(null);
  useEffect(() => { api.get("/exam-group").then((r) => setG(r.data)).catch(() => {}); }, []);
  if (!g || !g.member_names.length) return null;
  const forced = g.active;
  return (
    <label className={`mt-3 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm ${forced || value ? "border-blue-900 bg-blue-50" : "border-slate-200 bg-white"} ${forced ? "cursor-default" : "cursor-pointer"}`} data-testid="exam-group-toggle">
      <Checkbox checked={forced || value} disabled={forced} onCheckedChange={(c) => onChange(!!c)} className="mt-0.5" data-testid="exam-group-checkbox" />
      <span>
        <strong>{g.label}</strong>
        <span className="mt-0.5 block text-xs text-slate-500">
          {forced ? "Activé par l'administration pour tous les examens : " : "Ajoute comme gestionnaires et destinataires des demandes d'aide : "}
          {g.member_names.join(", ")}.
        </span>
      </span>
    </label>
  );
};
