import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Printer, Download, LogOut, Loader2, ClipboardList, RefreshCw, FileDown, BellRing, LayoutDashboard } from "lucide-react";
import { exportPdf } from "@/lib/exportUtils";
import { toast } from "sonner";
import { Brand } from "@/components/TeacherLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { api, formatErr } from "@/lib/api";

const today = () => new Date().toLocaleDateString("fr-CA", { year: "numeric", month: "2-digit", day: "2-digit" });
const fmtDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const STATUS = { present: ["Présent·e", "text-emerald-700"], absent: ["Absent·e", "text-rose-700"], exempt: ["Exempté·e", "text-indigo-700"] };

const PendingList = ({ pending, onSent }) => {
  const [open, setOpen] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (p) => {
    setBusy(true);
    try { const { data } = await api.post("/secretariat/remind", { exam_id: p.exam_id, date: p.date, period: p.period, message: msg }); toast.success(`Rappel envoyé à ${data.sent.join(", ")}`); setOpen(null); setMsg(""); onSent?.(); }
    catch (e) { toast.error(formatErr(e)); } finally { setBusy(false); }
  };
  return (
    <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 print:hidden" data-testid="secretariat-pending">
      <p className="flex items-center gap-2 text-sm font-medium text-amber-900"><BellRing className="h-4 w-4" />{pending.length} examen(s) planifié(s) à cette date sans présences enregistrées</p>
      <ul className="mt-2 space-y-2">
        {pending.map((p, i) => (
          <li key={`${p.exam_id}-${p.period}`} className="rounded-lg border border-amber-200 bg-white p-3 text-sm" data-testid={`secretariat-pending-${i}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-800">{p.exam_title}</span><span className="text-slate-500">— {p.teacher_name} · {p.period}</span>
              <Button size="sm" variant="outline" className="ml-auto border-amber-400 text-amber-900 hover:bg-amber-100" onClick={() => setOpen(open === i ? null : i)} data-testid={`secretariat-remind-${i}`}><BellRing className="mr-1 h-3.5 w-3.5" />Envoyer un rappel</Button>
            </div>
            {open === i && (
              <div className="mt-3 space-y-2">
                <p className="text-xs text-slate-600">Un courriel « Présences à enregistrer » sera envoyé à l'enseignant·e et aux gestionnaires de l'examen, avec le lien vers l'onglet Présences.</p>
                <textarea value={msg} onChange={(e) => setMsg(e.target.value)} rows={2} placeholder="Message facultatif (ex. : merci de compléter avant 16 h 30)" className="w-full rounded-md border border-slate-300 p-2 text-sm" data-testid="secretariat-remind-message" />
                <div className="flex gap-2"><Button size="sm" onClick={() => send(p)} disabled={busy} className="bg-amber-600 hover:bg-amber-700" data-testid="secretariat-remind-send">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <BellRing className="mr-1 h-3.5 w-3.5" />}Envoyer</Button><Button size="sm" variant="ghost" onClick={() => setOpen(null)}>Annuler</Button></div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default function Secretariat() {
  const { user, logout } = useAuth();
  const [date, setDate] = useState(today());
  const [period, setPeriod] = useState("all");
  const [status, setStatus] = useState("all");
  const [teacherId, setTeacherId] = useState("");
  const [examId, setExamId] = useState("");
  const [data, setData] = useState(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const reportRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const reqId = useRef(0);

  const load = useCallback(async () => {
    const my = ++reqId.current;
    setBusy(true);
    try { const { data: r } = await api.get("/secretariat/attendance", { params: { date: date || undefined, period, status, teacher_id: teacherId || undefined, exam_id: examId || undefined } }); if (my === reqId.current) setData(r); }
    catch (e) { if (my === reqId.current) toast.error(formatErr(e)); } finally { if (my === reqId.current) setBusy(false); }
  }, [date, period, status, teacherId, examId]);
  const pdf = async () => {
    setPdfBusy(true);
    try { await exportPdf(reportRef.current, `presences_${date || "toutes"}_${period}_${status}`); toast.success("PDF téléchargé"); }
    catch (e) { toast.error("Impossible de générer le PDF"); } finally { setPdfBusy(false); }
  };
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.body.classList.add("print-allowed"); return () => document.body.classList.remove("print-allowed"); }, []);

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
            {user?.role === "admin" && <Link to="/enseignant" className="flex items-center gap-1 text-sm font-medium text-slate-500 hover:text-slate-900" data-testid="secretariat-back-admin"><LayoutDashboard className="h-4 w-4" />Mes examens</Link>}
            <a href="/fiche-secretariat.pdf" target="_blank" rel="noreferrer" className="text-sm text-slate-500 hover:text-blue-900" title="Fiche d'aide (PDF, 1 page)" data-testid="secretariat-guide-link">Fiche d'aide</a>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-medium text-indigo-800">{user?.role === "admin" ? "Administration · Présences" : "Secrétariat"}</span>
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
            <div className="flex gap-1 rounded-lg bg-slate-100 p-1">{pill("all", status, setStatus, "Présences et absences", "secretariat-status-all")}{pill("present", status, setStatus, "Présences", "secretariat-status-present")}{pill("absent", status, setStatus, "Absences", "secretariat-status-absent")}{pill("exempt", status, setStatus, "Exemptés", "secretariat-status-exempt")}</div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Enseignant·e</label>
            <select value={teacherId} onChange={(e) => { setTeacherId(e.target.value); setExamId(""); }} className="h-9 rounded-md border border-slate-300 bg-white px-2 text-sm" data-testid="secretariat-teacher">
              <option value="">Tous</option>
              {(data?.teachers || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Examen</label>
            <select value={examId} onChange={(e) => setExamId(e.target.value)} className="h-9 max-w-[16rem] rounded-md border border-slate-300 bg-white px-2 text-sm" data-testid="secretariat-exam">
              <option value="">Tous</option>
              {(data?.exams || []).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
            </select>
          </div>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={load} disabled={busy} data-testid="secretariat-refresh">{busy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1 h-3.5 w-3.5" />}Actualiser</Button>
            <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!data?.rows.length} data-testid="secretariat-print"><Printer className="mr-1 h-3.5 w-3.5" />Imprimer</Button>
            <Button variant="outline" size="sm" onClick={pdf} disabled={pdfBusy || !data?.rows.length} data-testid="secretariat-pdf">{pdfBusy ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" /> : <FileDown className="mr-1 h-3.5 w-3.5" />}PDF</Button>
            <Button size="sm" onClick={csv} disabled={!data?.rows.length} className="bg-blue-900 hover:bg-blue-800" data-testid="secretariat-csv"><Download className="mr-1 h-3.5 w-3.5" />Excel (CSV)</Button>
          </div>
        </div>

        {data && (
          <p className="mt-4 text-sm text-slate-600" data-testid="secretariat-summary">
            {date ? fmtDate(date) : "Toutes les dates"} · {period === "all" ? "AM + PM" : period} · <strong>{data.count}</strong> inscription(s) · <span className="text-emerald-700">{data.present} présence(s)</span> · <span className="text-rose-700">{data.absent} absence(s)</span>{data.exempt > 0 && <> · <span className="text-indigo-700">{data.exempt} exempté(s)</span></>}
          </p>
        )}
        {data?.pending?.length > 0 && <PendingList pending={data.pending} onSent={load} />}
        <div ref={reportRef} data-testid="secretariat-report">
        <div className="hidden print:block pdf-only mb-4"><h1 className="text-xl font-semibold">Rapport de présences aux examens</h1><p className="text-sm text-slate-600">{date ? fmtDate(date) : "Toutes les dates"} · {period === "all" ? "AM + PM" : period} · généré le {new Date().toLocaleString("fr-CA")}</p></div>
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
        </div>
      </main>
    </div>
  );
}
