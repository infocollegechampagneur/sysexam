import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Printer, Download, LogOut, Loader2, ClipboardList, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Brand } from "@/components/TeacherLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { api, formatErr } from "@/lib/api";

const today = () => new Date().toLocaleDateString("fr-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
const fmtDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const STATUS = { present: ["Présent·e", "text-emerald-700"], absent: ["Absent·e", "text-rose-700"] };

export default function Secretariat() {
  const { user, logout } = useAuth();
  const [date, setDate] = useState(today());
  const [period, setPeriod] = useState("all");
  const [status, setStatus] = useState("all");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const my = ++reqId.current;
    setBusy(true);
    try { const { data: r } = await api.get("/secretariat/attendance", { params: { date: date || undefined, period, status } }); if (my === reqId.current) setData(r); }
    catch (e) { if (my === reqId.current) toast.error(formatErr(e)); } finally { if (my === reqId.current) setBusy(false); }
  }, [date, period, status]);
  useEffect(() => { load(); }, [load]);

  const csv = () => {
    const lines = [["Date", "Période", "Examen", "Enseignant·e", "Élève", "Statut", "Marqué par", "Marqué le"].join(";")];
    for (const r of data.rows) lines.push([r.date, r.period, r.exam_title, r.teacher_name, r.name, STATUS[r.status]?.[0] || r.status, r.marked_by_name || "", r.marked_at ? new Date(r.marked_at).toLocaleString("fr-CA") : ""].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(";"));
    const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `presences_${date || "toutes"}_${period}_${status}.csv`; a.click();
  };

  const groups = {};
  for (const r of data?.rows || []) { const k = `${r.date}|${r.period}|${r.exam_title}|${r.teacher_name}`; (groups[k] ||= []).push(r); }
  const pill = (val, cur, setter, label, testId) => (
    <button type="button" onClick={() => setter(val)} data-testid={testId} className={`rounded-md px-3 py-1.5 text-sm font-medium ${cur === val ? "bg-white text-blue-900 shadow-sm" : "text-slate-600"}`}>{label}</button>
  );
  return (
    <div className="min-h-screen bg-slate-50" data-testid="secretariat-page">
      <header className="border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/secretariat"><Brand compact /></Link>
          <div className="flex items-center gap-3 text-sm text-slate-600">
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800">Secrétariat</span>
            <span className="hidden sm:inline" data-testid="secretariat-user">{user?.name}</span>
            <Button variant="ghost" size="sm" onClick={logout} data-testid="secretariat-logout"><LogOut className="mr-1 h-4 w-4" />Quitter</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold text-slate-900">Rapport de présences aux examens</h1>
        <p className="mt-1 text-sm text-slate-600">Les présences sont cochées par les enseignant·es dans le suivi de chaque examen. AM = 9 h à midi · PM = 13 h à 16 h.</p>

        <div className="mt-6 flex flex-wrap items-end gap-4 rounded-xl border border-slate-200 bg-white p-4 print:hidden" data-testid="secretariat-filters">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Date</label>
            <div className="flex items-center gap-2">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-9 w-44" data-testid="secretariat-date" />
              <Button variant="outline" size="sm" onClick={() => setDate(today())} data-testid="secretariat-today">Aujourd'hui</Button>
              <Button variant="outline" size="sm" onClick={() => setDate("")} data-testid="secretariat-all-dates">Toutes les dates</Button>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Période</label>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1">{pill("all", period, setPeriod, "AM + PM", "secretariat-period-all")}{pill("AM", period, setPeriod, "AM", "secretariat-period-AM")}{pill("PM", period, setPeriod, "PM", "secretariat-period-PM")}</div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Afficher</label>
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1">{pill("all", status, setStatus, "Présences et absences", "secretariat-status-all")}{pill("present", status, setStatus, "Présences", "secretariat-status-present")}{pill("absent", status, setStatus, "Absences", "secretariat-status-absent")}</div>
          </div>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={busy} data-testid="secretariat-refresh">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Actualiser</Button>
            <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!data?.rows.length} data-testid="secretariat-print"><Printer className="mr-1 h-3.5 w-3.5" />Imprimer</Button>
            <Button size="sm" onClick={csv} disabled={!data?.rows.length} className="bg-blue-900 hover:bg-blue-800" data-testid="secretariat-csv"><Download className="mr-1 h-3.5 w-3.5" />Excel (CSV)</Button>
          </div>
        </div>

        {data && (
          <p className="mt-4 text-sm text-slate-600" data-testid="secretariat-summary">
            {date ? fmtDate(date) : "Toutes les dates"} · {period === "all" ? "AM + PM" : period} · <strong>{data.count}</strong> inscription(s) · <span className="text-emerald-700">{data.present} présence(s)</span> · <span className="text-rose-700">{data.absent} absence(s)</span>
          </p>
        )}
        {data && !data.rows.length && (
          <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500" data-testid="secretariat-empty">
            <ClipboardList className="mx-auto mb-2 h-7 w-7 text-slate-400" />Aucune présence enregistrée pour ces critères.
            {date && data.dates.length > 0 && <p className="mt-2">Dates disponibles : {data.dates.slice(0, 8).map((d) => <button key={d} type="button" onClick={() => setDate(d)} className="mx-1 underline hover:text-blue-900" data-testid={`secretariat-suggest-${d}`}>{d}</button>)}</p>}
          </div>
        )}
        {Object.entries(groups).map(([k, rows]) => {
          const [d, p, title, teacher] = k.split("|");
          return (
            <section key={k} className="mt-6 break-inside-avoid rounded-xl border border-slate-200 bg-white p-5" data-testid="secretariat-group">
              <h2 className="text-base font-semibold text-slate-900">{title} <span className="font-normal text-slate-500">— {teacher}</span></h2>
              <p className="text-xs text-slate-500">{fmtDate(d)} · {p} ({p === "AM" ? "9 h à midi" : "13 h à 16 h"}) · {rows.filter((r) => r.status === "present").length} présent(s) · {rows.filter((r) => r.status === "absent").length} absent(s)</p>
              <table className="mt-3 w-full text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wide text-slate-500"><th className="py-1.5">Élève</th><th className="py-1.5">Statut</th><th className="py-1.5 print:hidden">Marqué par</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id || r.name} className="border-t border-slate-100" data-testid="secretariat-row">
                      <td className="py-1.5 font-medium text-slate-800">{r.name}</td>
                      <td className={`py-1.5 font-medium ${STATUS[r.status]?.[1] || ""}`}>{STATUS[r.status]?.[0] || r.status}</td>
                      <td className="py-1.5 text-xs text-slate-500 print:hidden">{r.marked_by_name} · {r.marked_at ? new Date(r.marked_at).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" }) : ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          );
        })}
      </main>
    </div>
  );
}
