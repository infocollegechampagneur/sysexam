import { useEffect, useState } from "react";
import { RefreshCw, Database, HardDrive, Globe, Archive, Mail, Server, CheckCircle2, XCircle, AlertTriangle, Radio, Plus, Minus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, formatErr } from "@/lib/api";

const fmt = (iso) => (iso ? new Date(iso).toLocaleString("fr-CA", { dateStyle: "medium", timeStyle: "short" }) : "—");
const ageH = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 36e5 : null);

const Status = ({ ok, warn }) => ok === null || ok === undefined
  ? <span className="text-xs text-slate-400">non vérifié</span>
  : ok ? <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><CheckCircle2 className="h-4 w-4" />OK</span>
  : warn ? <span className="flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-4 w-4" />Attention</span>
  : <span className="flex items-center gap-1 text-xs font-semibold text-rose-700"><XCircle className="h-4 w-4" />Problème</span>;

const Card = ({ icon: Icon, title, ok, warn, children, testId }) => (
  <div className={`rounded-xl border bg-white p-4 ${ok === false && !warn ? "border-rose-300" : warn ? "border-amber-300" : "border-slate-200"}`} data-testid={testId}>
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Icon className="h-4 w-4 text-blue-800" />{title}</span>
      <Status ok={ok} warn={warn} />
    </div>
    <div className="mt-2 space-y-0.5 text-sm text-slate-600">{children}</div>
  </div>
);

const LiveExamsCard = ({ a, onRefresh }) => {
  const busy = a.active_students > 0;
  return (
    <div className={`sm:col-span-2 lg:col-span-3 rounded-xl border p-4 ${busy ? "border-rose-300 bg-rose-50" : "border-emerald-300 bg-emerald-50"}`} data-testid="health-live">
      <div className="flex flex-wrap items-center gap-3">
        <Radio className={`h-5 w-5 ${busy ? "animate-pulse text-rose-700" : "text-emerald-700"}`} />
        <p className={`text-sm font-semibold ${busy ? "text-rose-900" : "text-emerald-900"}`} data-testid="health-live-title">
          {busy ? `Examens en cours : ${a.active_students} élève(s) actif(s) dans les ${a.window_min} dernières minutes — ne pas mettre à jour maintenant` : `Aucun examen en cours (aucune activité élève depuis ${a.window_min} min) — vous pouvez mettre à jour GitHub, le site et le serveur`}
        </p>
      </div>
      {busy && (
        <ul className="mt-3 grid gap-1 text-sm text-rose-900 sm:grid-cols-2" data-testid="health-live-list">
          {a.exams.map((e) => <LiveExamRow key={e.id} e={e} onDone={onRefresh} />)}
        </ul>
      )}
      {!busy && a.in_progress_total > 0 && <p className="mt-2 text-xs text-emerald-800">{a.in_progress_total} copie(s) encore « en cours » mais sans activité récente (élèves déconnectés) : elles reprendront sans perte après une mise à jour.</p>}
    </div>
  );
};

export const ServerHealthPanel = () => {
  const [h, setH] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => { setBusy(true); setErr(""); api.get("/admin/health").then((r) => setH(r.data)).catch((e) => { setErr(formatErr(e)); toast.error(formatErr(e)); }).finally(() => setBusy(false)); };
  useEffect(() => { load(); }, []);
  if (!h) return err
    ? <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800" data-testid="server-health-error">Impossible d'interroger le serveur : {err} <Button size="sm" variant="outline" className="ml-3" onClick={load} data-testid="health-retry-btn">Réessayer</Button></div>
    : <p className="py-8 text-center text-sm text-slate-500">Vérification du serveur…</p>;
  const bAge = ageH(h.backup.last_at);
  const backupOk = h.db.atlas ? true : bAge !== null && bAge < 30;
  const diskWarn = h.disk.used_pct >= 80;
  return (
    <div data-testid="server-health-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Vérifié le {fmt(h.time)} · version du code <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs" data-testid="health-version">{h.version}</code> · démarré le {fmt(h.started_at)} · {h.workers} processus</p>
        <Button size="sm" variant="outline" onClick={load} disabled={busy} data-testid="health-refresh-btn"><RefreshCw className={`mr-1.5 h-4 w-4 ${busy ? "animate-spin" : ""}`} />Revérifier</Button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {h.activity && <LiveExamsCard a={h.activity} onRefresh={load} />}
        <Card icon={Database} title="Base de données" ok={h.db.ok} testId="health-db">
          <p>{h.db.atlas ? "MongoDB Atlas (infonuagique)" : "MongoDB local (Docker)"} · <code>{h.db.name}</code>{h.db.ms != null && <> · {h.db.ms} ms</>}</p>
          {h.db.ok && <p>{h.db.counts.users} comptes · {h.db.counts.exams} examens · {h.db.counts.sessions} copies · {h.db.counts.classes} classes</p>}
        </Card>
        <Card icon={Globe} title="Accès Internet (tunnel Cloudflare)" ok={h.tunnel.ok} testId="health-tunnel">
          <p>{h.tunnel.domain ? <code>https://{h.tunnel.domain}</code> : "API_DOMAIN non défini"}</p>
          {h.tunnel.ms != null && <p>Réponse en {h.tunnel.ms} ms depuis la VM via Internet</p>}
          {h.tunnel.ok === false && <p className="text-rose-700">Les élèves hors de l'école ne peuvent pas joindre l'API. Sur la VM : <code>docker compose logs tunnel</code></p>}
        </Card>
        <Card icon={HardDrive} title="Disque du serveur" ok={h.disk.used_pct < 90} warn={diskWarn && h.disk.used_pct < 90} testId="health-disk">
          <p>{h.disk.free_gb} Go libres sur {h.disk.total_gb} Go ({h.disk.used_pct} % utilisé)</p>
          <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${h.disk.used_pct >= 90 ? "bg-rose-500" : diskWarn ? "bg-amber-500" : "bg-emerald-500"}`} style={{ width: `${h.disk.used_pct}%` }} /></div>
          {diskWarn && <p className="text-amber-700">Nettoyer : <code>docker system prune -af</code></p>}
        </Card>
        <Card icon={Archive} title="Sauvegardes" ok={backupOk} warn={!h.db.atlas && bAge !== null && bAge >= 30 && bAge < 72} testId="health-backup">
          {h.backup.last_at ? <p>Dernière : {fmt(h.backup.last_at)} ({h.backup.size_mb} Mo) · {h.backup.count} archive(s) conservée(s)</p> : <p>Aucune archive dans <code>sauvegardes/</code></p>}
          {h.db.atlas && <p className="text-slate-500">Atlas conserve aussi ses propres sauvegardes.</p>}
          {!h.db.atlas && !backupOk && <p className="text-rose-700">{h.backup.last_at ? "Plus de 30 h sans sauvegarde" : "Aucune sauvegarde encore faite"} : vérifier <code>crontab -l</code> et lancer <code>./sauvegarde.sh</code></p>}
        </Card>
        <Card icon={Mail} title="Courriels (SMTP)" ok={h.mail} testId="health-mail">
          <p>{h.mail ? "Configurés : alertes d'aide, bienvenue et alertes serveur actives." : "Non configurés : aucune alerte par courriel ne peut partir."}</p>
        </Card>
        <Card icon={Server} title="Alertes automatiques" ok={h.mail} testId="health-alerts">
          <p>Le script <code>surveillance.sh</code> (cron, 10 min) envoie un courriel à l'admin si le tunnel ou l'API tombe, et <code>sauvegarde.sh</code> si la sauvegarde échoue.</p>
        </Card>
      </div>
    </div>
  );
};

const LiveExamRow = ({ e, onDone }) => {
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const submitFor = async (p) => {
    if (!window.confirm(`Remettre la copie de ${p.name} avec ses dernières réponses enregistrées ? L'élève ne pourra plus écrire.`)) return;
    setBusyId(p.id);
    try { await api.post(`/sessions/${p.id}/submit`); toast.success(`Copie de ${p.name} remise`); onDone?.(); }
    catch (err) { toast.error(formatErr(err)); }
    finally { setBusyId(null); }
  };
  const fmt = (iso) => iso ? new Date(iso).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" }) : "—";
  return (
    <li className="rounded-md bg-white/70 px-3 py-1.5" data-testid={`live-exam-${e.code}`}>
      <div className="flex items-start gap-2">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-label={open ? "Masquer les élèves" : "Voir les élèves qui n'ont pas remis"} data-testid={`live-exam-toggle-${e.code}`}
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border border-rose-300 bg-white text-rose-800 transition-colors hover:bg-rose-100">
          {open ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
        </button>
        <span><strong>{e.students}</strong> élève(s) · {e.title} <span className="text-rose-700">({e.teacher} · code {e.code})</span>{e.pending_total > 0 && <span className="ml-1 text-xs text-rose-700">· {e.pending_total} non remise(s)</span>}</span>
      </div>
      {open && (
        <ul className="mt-2 space-y-0.5 border-t border-rose-100 pt-2 text-xs" data-testid={`live-exam-pending-${e.code}`}>
          {(e.pending || []).map((p, i) => (
            <li key={i} className="flex items-center gap-2" data-testid={`live-pending-${e.code}-${i}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${p.active ? "bg-emerald-500" : "bg-slate-300"}`} />
              <span className="font-medium text-slate-900">{p.name}</span>{p.number && <span className="text-slate-500">#{p.number}</span>}
              <span className="text-slate-500">{p.status === "locked" ? "bloquée" : p.active ? "en train de composer" : "inactif"} · vu {fmt(p.last_seen)}</span>
              <button type="button" onClick={() => submitFor(p)} disabled={busyId === p.id} data-testid={`live-submit-${e.code}-${i}`}
                className="ml-auto inline-flex h-6 items-center gap-1 rounded border border-emerald-600 bg-white px-2 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-600 hover:text-white disabled:opacity-50">
                <Send className="h-3 w-3" />{busyId === p.id ? "…" : "Remettre pour l'élève"}
              </button>
            </li>
          ))}
          {!(e.pending || []).length && <li className="text-slate-500">Toutes les copies sont remises.</li>}
        </ul>
      )}
    </li>
  );
};
