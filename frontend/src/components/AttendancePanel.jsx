import { useCallback, useEffect, useState } from "react";
import { CalendarDays, Check, X, Save, Loader2, Wifi, ClipboardList } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, formatErr } from "@/lib/api";

const fmtDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export const AttendancePanel = ({ examId }) => {
  const [data, setData] = useState(null);
  const [date, setDate] = useState("");
  const [period, setPeriod] = useState("");
  const [marks, setMarks] = useState({});
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async (d, p) => {
    try {
      const { data: r } = await api.get(`/exams/${examId}/attendance`, { params: { date: d || undefined, period: p || undefined } });
      setData(r); setDate(r.date); setPeriod(r.period);
      setMarks(Object.fromEntries(r.rows.map((x) => [x.name, x.status || (x.exempt ? "exempt" : null)])));
      setDirty(false);
    } catch (e) { toast.error(formatErr(e)); }
  }, [examId]);
  useEffect(() => { load(); }, [load]);

  const base = (x) => (x.exempt ? "exempt" : null);
  const set = (name, status) => { setMarks((m) => { const row = data.rows.find((x) => x.name === name); return { ...m, [name]: m[name] === status ? base(row) : status }; }); setDirty(true); };
  const fillAll = (status) => { setMarks(Object.fromEntries(data.rows.map((x) => [x.name, x.exempt && status !== "present" ? "exempt" : status]))); setDirty(true); };
  const fillFromConnections = () => { setMarks(Object.fromEntries(data.rows.map((x) => [x.name, x.connected ? "present" : (x.exempt ? "exempt" : "absent")]))); setDirty(true); };
  const save = async () => {
    setBusy(true);
    try { await api.put(`/exams/${examId}/attendance`, { date, period, marks }); toast.success("Présences enregistrées — visibles par le secrétariat"); setDirty(false); }
    catch (e) { toast.error(formatErr(e)); } finally { setBusy(false); }
  };

  if (!data) return <div className="mt-4 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />Chargement…</div>;
  const nPresent = Object.values(marks).filter((v) => v === "present").length;
  const nAbsent = Object.values(marks).filter((v) => v === "absent").length;
  const nExempt = Object.values(marks).filter((v) => v === "exempt").length;
  return (
    <div className="mt-4 rounded-xl border border-slate-200 bg-white p-5" data-testid="attendance-panel">
      <div className="flex flex-wrap items-end gap-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Date de l'examen</label>
          <div className="flex flex-wrap gap-1.5">
            {data.dates.map((d) => (
              <button key={d} type="button" onClick={() => load(d, "")} data-testid={`attendance-date-${d}`}
                className={`rounded-md border px-2.5 py-1.5 text-sm ${date === d ? "border-blue-900 bg-blue-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>
                <CalendarDays className="mr-1 inline h-3.5 w-3.5" />{new Date(`${d}T12:00:00`).toLocaleDateString("fr-CA", { day: "numeric", month: "short" })}
              </button>
            ))}
            <Input type="date" value={date} onChange={(e) => e.target.value && load(e.target.value, period)} className="h-9 w-40" data-testid="attendance-date-input" />
          </div>
          {!data.dates.length && <p className="mt-1 text-xs text-amber-700">Aucune plage horaire dans l'examen : choisissez la date manuellement (ou ajoutez des plages dans l'éditeur).</p>}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-slate-600">Période</label>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {Object.entries(data.periods).map(([k, l]) => (
              <button key={k} type="button" onClick={() => load(date, k)} data-testid={`attendance-period-${k}`}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${period === k ? "bg-white text-blue-900 shadow-sm" : "text-slate-600"}`}>{k} <span className="text-xs font-normal text-slate-500">({l})</span></button>
            ))}
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={fillFromConnections} title="Présent = l'élève s'est connecté à l'examen à cette date et période" data-testid="attendance-fill-connected"><Wifi className="mr-1 h-3.5 w-3.5" />Selon les connexions</Button>
          <Button size="sm" variant="outline" onClick={() => fillAll("present")} data-testid="attendance-fill-present">Tous présents</Button>
          <Button size="sm" onClick={save} disabled={busy || !dirty} className="bg-blue-900 hover:bg-blue-800" data-testid="attendance-save-btn">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <Save className="mr-1 h-3.5 w-3.5" />}Enregistrer</Button>
        </div>
      </div>
      <p className="mt-3 text-sm text-slate-600" data-testid="attendance-summary">
        <strong>{fmtDate(date)}</strong> · {period} · {data.roster_size} élève(s){data.from_class ? ` (${data.groups > 1 ? `${data.groups} listes de classe` : "liste de classe"})` : " sur la liste"} · <span className="text-emerald-700">{nPresent} présent(s)</span> · <span className="text-rose-700">{nAbsent} absent(s)</span>{nExempt > 0 && <> · <span className="text-indigo-700">{nExempt} exempté(s)</span></>}
        {dirty && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">non enregistré</span>}
      </p>
      {!data.rows.length ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500" data-testid="attendance-empty">
          <ClipboardList className="mx-auto mb-2 h-6 w-6 text-slate-400" />Aucun élève sur la liste. Dans l'éditeur de l'examen, section « Présences — liste des élèves », choisissez une liste de classe.
        </div>
      ) : (
        <table className="mt-3 w-full text-sm" data-testid="attendance-table">
          <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-2">Élève</th>{data.groups > 1 && <th className="py-2">Classe</th>}<th className="py-2">Connexion</th><th className="py-2 text-right">Présence</th></tr></thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.name} className="border-t border-slate-100" data-testid={`attendance-row-${i}`}>
                <td className="py-2 font-medium text-slate-800">{r.name}{r.exempt && <span className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-800" data-testid={`attendance-exempt-badge-${i}`}>Exempté</span>}</td>
                {data.groups > 1 && <td className="py-2 text-xs text-slate-500" data-testid={`attendance-group-${i}`}>{r.group}</td>}
                <td className="py-2 text-xs">{r.connected ? <span className="text-emerald-700" data-testid={`attendance-connected-${i}`}>connecté·e à l'examen</span> : <span className="text-slate-400">—</span>}</td>
                <td className="py-2">
                  <div className="flex justify-end gap-1.5">
                    <button type="button" onClick={() => set(r.name, "present")} data-testid={`attendance-present-${i}`} aria-pressed={marks[r.name] === "present"}
                      className={`flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-medium ${marks[r.name] === "present" ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 text-slate-600 hover:bg-emerald-50"}`}><Check className="h-3.5 w-3.5" />Présent</button>
                    {!r.exempt && <button type="button" onClick={() => set(r.name, "absent")} data-testid={`attendance-absent-${i}`} aria-pressed={marks[r.name] === "absent"}
                      className={`flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-medium ${marks[r.name] === "absent" ? "border-rose-600 bg-rose-600 text-white" : "border-slate-300 text-slate-600 hover:bg-rose-50"}`}><X className="h-3.5 w-3.5" />Absent</button>}
                    {r.exempt && marks[r.name] !== "present" && <span className="flex h-8 items-center rounded-md border border-indigo-200 bg-indigo-50 px-3 text-xs font-medium text-indigo-800">Exempté (non attendu)</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};
