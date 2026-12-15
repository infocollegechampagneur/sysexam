import { useEffect, useState } from "react";
import { Keyboard } from "lucide-react";
import { toast } from "sonner";

export const KeyboardPicker = () => {
  const [layouts, setLayouts] = useState([]);
  const [current, setCurrent] = useState("");
  useEffect(() => {
    if (!window.monExam?.keyboardLayouts) return;
    window.monExam.keyboardLayouts().then((r) => { setLayouts(r.layouts || []); setCurrent(r.current || ""); }).catch(() => {});
  }, []);
  if (!layouts.length) return null;
  const pick = async (id) => {
    const ok = await window.monExam.setKeyboard(id);
    if (ok) { setCurrent(id); toast.success(`Clavier : ${layouts.find((l) => l.id === id)?.label}`); }
    else toast.error("Impossible de changer le clavier sur ce poste.");
  };
  return (
    <label className="flex h-8 items-center gap-1.5 rounded-md border border-slate-600 bg-slate-900 px-2 text-xs text-slate-100" title="Choisir la disposition du clavier" data-testid="keyboard-picker">
      <Keyboard className="h-3.5 w-3.5 text-slate-300" />
      <select value={current} onChange={(e) => pick(e.target.value)} className="bg-transparent text-xs text-slate-100 outline-none" aria-label="Disposition du clavier" data-testid="keyboard-select">
        {!current && <option value="" className="text-slate-900">Clavier…</option>}
        {layouts.map((l) => <option key={l.id} value={l.id} className="text-slate-900">{l.label}</option>)}
      </select>
    </label>
  );
};
