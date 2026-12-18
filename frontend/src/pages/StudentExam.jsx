import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { API, studentApi, formatErr } from "@/lib/api";
import { TOOLS, wordCount } from "@/lib/tools";
import { useAntiCheat } from "@/hooks/useAntiCheat";
import { useDesktopTools, useForbiddenApps } from "@/hooks/useDesktopTools";
import { ExamIntro } from "@/components/student/ExamIntro";
import { ExamTopBar } from "@/components/student/ExamTopBar";
import { ExamBody } from "@/components/student/ExamBody";
import { LockedOverlay, FullscreenOverlay, SubmittedScreen, TeacherMessageOverlay, EmergencyExitDialog, PausedOverlay } from "@/components/student/Overlays";

export default function StudentExam() {
  const token = sessionStorage.getItem("exam_token");
  const sapi = useMemo(() => studentApi(), [token]); // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState(null);
  const toolsRef = useRef("");
  useEffect(() => { toolsRef.current = (data?.exam?.settings?.allowed_tools || []).join(","); }, [data]);
  const [helpPending, setHelpPending] = useState(null);
  const [phase, setPhase] = useState("intro");
  const [status, setStatus] = useState("in_progress");
  const [violations, setViolations] = useState(0);
  const [answers, setAnswers] = useState({});
  const [essay, setEssay] = useState("");
  const [annotations, setAnnotationsS] = useState([]);
  const [extraWork, setExtraWorkS] = useState({});
  const [deadline, setDeadline] = useState(null);
  const [savedAt, setSavedAt] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const latest = useRef({ answers: {}, essay_html: "", annotations: [], extra_work: {} });
  const dirty = useRef(false);

  useEffect(() => {
    if (!token) return;
    sapi.get("/student/session").then(({ data: d }) => {
      const ex = d.exam;
      const docInline = ex.exam_type === "document" && ex.doc_answer_mode === "inline" && ex.file?.kind === "docx";
      const essay0 = d.session.essay_html || (docInline ? ex.file.html || "" : "");
      setData({ ...d, offsetMs: new Date(d.server_now).getTime() - Date.now() });
      setDeadline(d.deadline);
      setStatus(d.session.status);
      setViolations(d.session.violations);
      setAnswers(d.session.answers || {});
      setHelpPending(d.help_pending || null);
      setEssay(essay0);
      setAnnotationsS(d.session.annotations || []);
      const ew = { ...(d.session.extra_work || {}) };
      if (ex.exam_type === "document" && ex.doc_answer_mode === "inline") {
        for (const x of ex.extra_files || []) if (x.kind === "docx" && !ew[x.id]?.html) ew[x.id] = { ...(ew[x.id] || {}), html: x.html || "" };
      }
      setExtraWorkS(ew);
      setSavedAt(d.session.last_saved_at);
      latest.current = { answers: d.session.answers || {}, essay_html: essay0, annotations: d.session.annotations || [], extra_work: ew };
      if (d.session.status === "submitted") setPhase("submitted");
    }).catch((e) => { toast.error(formatErr(e)); sessionStorage.removeItem("exam_token"); setData(false); });
  }, [token, sapi]);

  const settings = data?.exam?.settings;
  const [limit, setLimit] = useState(null);
  const [message, setMessage] = useState(null);
  const [lockedBy, setLockedBy] = useState(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [pauseMsg, setPauseMsg] = useState("");
  useEffect(() => { if (data?.paused !== undefined) { setPaused(!!data.paused); setPauseMsg(data.pause_message || ""); } }, [data]);

  useEffect(() => window.monExam?.onEmergency?.(() => setExitOpen(true)), []);
  useEffect(() => { if (data?.session) setLockedBy(data.session.locked_by); }, [data]);

  const emergencyExit = async (code) => {
    let ok = false;
    try { await sapi.post("/student/emergency-exit", { code }); ok = true; } catch (e) {
      if (!e.response) ok = await window.monExam?.checkLocalExit?.(code);
    }
    if (!ok) return toast.error("Code incorrect");
    await window.monExam?.setLockdown(false);
    setExitOpen(false);
    toast.success("Mode kiosque désactivé. L'application peut être fermée.");
  };

  const showMessageIfAny = (sess) => { if (sess.teacher_message && !sess.teacher_message.read) setMessage(sess.teacher_message.text); };

  useEffect(() => {
    if (data?.session) { setLimit(data.exam.settings.max_violations + (data.session.allowance || 0)); showMessageIfAny(data.session); }
  }, [data]);

  const readMessage = () => { setMessage(null); sapi.post("/student/message-read").catch(() => {}); };

  const onEvent = useCallback(async (type, detail, seconds = 0, text = "", before = "") => {
    try {
      const { data: r } = await sapi.post("/student/event", { type, detail, seconds, text, before });
      setViolations(r.violations);
      setStatus(r.status);
      setLimit(r.limit);
      if (r.status === "locked") setLockedBy((v) => v || "auto");
      if (r.counted) toast.warning(`Signalement ${r.violations}/${r.limit} : ${detail}`, { duration: 6000 });
    } catch (e) { /* network issue: ignore */ }
  }, [sapi]);

  useEffect(() => {
    if (!(phase === "exam" && status === "in_progress")) return;
    const names = { blur: "changement de fenêtre", minimize: "réduction de la fenêtre", hide: "masquage de la fenêtre" };
    return window.monExam?.onExitAttempt?.((reason) => onEvent("exit_attempt", `Tentative de sortie de l'examen bloquée : ${names[reason] || reason}`));
  }, [phase, status, onEvent]);
  const { isFullscreen, enterFullscreen, openTool, closeTool, toolOpen } = useAntiCheat({ active: phase === "exam" && status === "in_progress" && !paused, settings, onEvent });
  const desktopTools = useDesktopTools({ active: phase === "exam" && status === "in_progress", allowed: settings?.allowed_tools || [], onEvent });
  useForbiddenApps({ active: phase === "exam" && status === "in_progress", onEvent });

  const setAnswer = (qid, v) => { setAnswers((a) => { const n = { ...a, [qid]: v }; latest.current.answers = n; return n; }); dirty.current = true; };
  const setEssayV = (v) => { setEssay(v); latest.current.essay_html = v; dirty.current = true; };
  const setAnnotations = (v) => { setAnnotationsS(v); latest.current.annotations = v; dirty.current = true; };
  const setExtraWork = (id, patch) => { setExtraWorkS((prev) => { const next = { ...prev, [id]: { ...(prev[id] || {}), ...patch } }; latest.current.extra_work = next; return next; }); dirty.current = true; };

  useEffect(() => {
    if (phase !== "exam" || status !== "in_progress") return;
    const iv = setInterval(async () => {
      if (!dirty.current) return;
      dirty.current = false;
      try { const { data: r } = await sapi.put("/student/answers", latest.current); setSavedAt(r.last_saved_at); setDeadline(r.deadline); } catch (e) { dirty.current = true; }
    }, 8000);
    return () => clearInterval(iv);
  }, [phase, status, sapi]);

  useEffect(() => {
    if (phase !== "exam" || status !== "in_progress") return;
    const iv = setInterval(() => sapi.get("/student/session").then(({ data: d }) => {
      setDeadline(d.deadline);
      showMessageIfAny(d.session);
      setPaused((p) => { if (!p && d.paused) toast.info("Examen en pause par votre enseignant."); if (p && !d.paused) toast.success("L'examen reprend."); return !!d.paused; });
      setPauseMsg(d.pause_message || "");
      setHelpPending((p) => { if (p && !d.help_pending) toast.success("Votre enseignant·e a pris votre demande d'aide en charge.", { duration: 8000 }); return d.help_pending || null; });
      const curTools = toolsRef.current;
      const newTools = (d.exam?.settings?.allowed_tools || []).join(",");
      if (newTools !== curTools) {
        toolsRef.current = newTools;
        setData((prev) => ({ ...prev, exam: d.exam, session: { ...prev.session, tools_override: d.session.tools_override } }));
        const added = (d.exam.settings.allowed_tools || []).filter((t) => !curTools.split(",").includes(t)).map((t) => TOOLS.find((x) => x.id === t)?.label || t);
        if (added.length) toast.success(`Votre enseignant vous permet maintenant : ${added.join(", ")}`, { duration: 10000 });
      }
      if (d.session.status !== "in_progress") { setStatus(d.session.status); setLockedBy(d.session.locked_by); }
    }).catch(() => {}), 5000);
    return () => clearInterval(iv);
  }, [phase, status, sapi]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (status !== "locked") return;
    const iv = setInterval(async () => {
      const { data: d } = await sapi.get("/student/session").catch(() => ({ data: null }));
      if (d && d.session.status !== "locked") {
        setStatus(d.session.status);
        setViolations(d.session.violations);
        setLimit(d.exam.settings.max_violations + (d.session.allowance || 0));
        showMessageIfAny(d.session);
        toast.success("Votre examen a été débloqué");
      }
    }, 5000);
    return () => clearInterval(iv);
  }, [status, sapi]);

  const [receipt, setReceipt] = useState(null);
  useEffect(() => {
    if (phase !== "exam" || !token) return undefined;
    window.monExam?.setExamState?.({ active: true, token, api: API });
    const bye = () => {
      if (!window.monExam) return;
      try { fetch(`${API}/student/submit-auto?reason=pagehide`, { method: "POST", keepalive: true, headers: { "X-Session-Token": token } }); } catch (e) { /* ignore */ }
    };
    window.addEventListener("pagehide", bye);
    return () => { window.removeEventListener("pagehide", bye); window.monExam?.setExamState?.({ active: false }); };
  }, [phase, token]);
  const submit = useCallback(async () => {
    setSubmitting(true);
    let attempt = 0;
    while (true) {
      try {
        const { data: r } = await sapi.post("/student/submit", latest.current);
        setReceipt(r);
        setPhase("submitted");
        window.monExam?.setLockdown(false);
        sessionStorage.removeItem("exam_token");
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        break;
      } catch (e) {
        attempt += 1;
        const permanent = e?.response?.status && e.response.status < 500 && e.response.status !== 408 && e.response.status !== 429;
        if (permanent || attempt >= 6) { toast.error(`${formatErr(e)} — Votre copie N'EST PAS remise. Ne fermez pas l'application et avertissez l'enseignant.`, { duration: 15000 }); break; }
        toast.warning(`Le serveur ne répond pas (essai ${attempt}/6). Nouvelle tentative… NE FERMEZ PAS l'application.`, { duration: 4000 });
        await new Promise((r) => setTimeout(r, 2500 * attempt));
      }
    }
    setSubmitting(false);
  }, [sapi]);

  const onExpire = useCallback(() => { toast.info("Temps écoulé : remise automatique"); submit(); }, [submit]);
  const fetchBlob = useCallback(() => sapi.get("/student/file", { responseType: "blob" }).then((r) => r.data), [sapi]);
  const fetchExtraBlob = useCallback((id) => sapi.get(`/student/files/${id}`, { responseType: "blob" }).then((r) => r.data), [sapi]);

  if (!token && phase !== "submitted") return <Navigate to="/" replace />;
  if (data === false) return <Navigate to="/" replace />;
  if (!data) return <div className="grid min-h-screen place-items-center bg-slate-950"><Loader2 className="h-6 w-6 animate-spin text-blue-400" /></div>;
  if (phase === "submitted") return <SubmittedScreen name={data.session.student_name} receipt={receipt} />;

  const { exam, session } = data;
  if (phase === "intro")
    return <div className="min-h-screen bg-slate-950 grid-paper"><ExamIntro exam={exam} session={session} sapi={sapi} onStart={() => { if (settings.require_fullscreen || window.monExam?.isDesktop) enterFullscreen(); setPhase("exam"); }} /></div>;

  const needFs = settings.require_fullscreen && !isFullscreen && status === "in_progress";
  return (
    <div className="lockdown min-h-screen bg-slate-900" data-testid="exam-shell">
      <ExamTopBar exam={exam} session={session} deadline={deadline} offsetMs={data.offsetMs} savedAt={savedAt} violations={violations} limit={limit} desktopTools={desktopTools}
        onTool={openTool} onSubmit={submit} submitting={submitting} onExpire={onExpire} paused={paused} sapi={sapi} helpPending={helpPending} onHelpChange={setHelpPending}
        unanswered={exam.questions.filter((q) => { const v = answers[q.id]; return Array.isArray(v) ? v.length === 0 : String(v ?? "").trim() === "" || v === "<p></p>"; }).length} essayWords={exam.exam_type !== "form" && !(exam.exam_type === "document" && exam.doc_answer_mode === "inline" && exam.file?.kind === "pdf") ? wordCount(essay) : null} annotationCount={exam.exam_type === "document" && exam.doc_answer_mode === "inline" && exam.file?.kind === "pdf" ? annotations.length + Object.values(extraWork || {}).reduce((n, w) => n + (w?.annotations?.length || 0) + (w?.strokes?.length || 0), 0) : null} />
      {!needFs && status !== "locked" && (
        <ExamBody exam={exam} answers={answers} setAnswer={setAnswer} essay={essay} setEssay={setEssayV} fetchBlob={fetchBlob} fetchExtraBlob={fetchExtraBlob} annotations={annotations} setAnnotations={setAnnotations} extraWork={extraWork} setExtraWork={setExtraWork} desktopTools={desktopTools} onEvent={onEvent} />
      )}
      {paused && status === "in_progress" && <PausedOverlay message={pauseMsg} />}
      {status === "locked" && <LockedOverlay violations={violations} byTeacher={lockedBy === "teacher"} onEmergency={window.monExam?.isDesktop ? () => setExitOpen(true) : null} />}
      <EmergencyExitDialog open={exitOpen} onOpenChange={setExitOpen} onSubmit={emergencyExit} />
      {needFs && status !== "locked" && !message && <FullscreenOverlay toolOpen={toolOpen} onResume={enterFullscreen} onCloseTool={closeTool} />}
      {message && status !== "locked" && <TeacherMessageOverlay text={message} onRead={() => { readMessage(); if (settings.require_fullscreen) enterFullscreen(); }} />}
    </div>
  );
}
