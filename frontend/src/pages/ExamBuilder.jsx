import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Save, Loader2, ListChecks, PenLine, FileText, Check, HandHelping, Users, MessageSquare, Send, Eye, ClipboardList } from "lucide-react";
import { RecipientsPicker } from "@/components/RecipientsPicker";
import { ExamGroupToggle } from "@/components/ExamGroupToggle";
import { TeamsHelpSteps, ExamRelayField } from "@/components/TeamsLinkField";
import { WindowsEditor } from "@/components/WindowsEditor";
import { useAuth } from "@/context/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TeacherLayout } from "@/components/TeacherLayout";
import { QuestionEditor } from "@/components/QuestionEditor";
import { SettingsPanel } from "@/components/SettingsPanel";
import { FilePanel } from "@/components/FilePanel";
import { ExtraFilesPanel } from "@/components/ExtraFilesPanel";
import { api, formatErr } from "@/lib/api";
import { EXAM_TYPES, STATUS_LABELS } from "@/lib/tools";

const ICONS = { form: ListChecks, redaction: PenLine, document: FileText };
const EMPTY = {
  title: "", subject: "", instructions: "", exam_type: "form", duration_minutes: 0, questions: [], writing_prompt: "", status: "draft", class_id: null, doc_answer_mode: "separate", help_recipients: [], teams_webhook: "", relay_email: "", managers: [], group_exam: false, windows: [], attendance_roster: [], attendance_class_id: null, attendance_class_ids: [], attendance_exempt: [],
  settings: { allowed_tools: ["antidote", "wordq", "lexibar"], max_violations: 3, lock_on_max: true, require_fullscreen: true, block_clipboard: true, browser_spellcheck: false,     partial_credit: false, shuffle_options: false, help_button: true, clipboard_internal: true },
};
const FIELDS = Object.keys(EMPTY);

const TypePicker = ({ value, onChange }) => (
  <div className="grid gap-3 md:grid-cols-3">
    {EXAM_TYPES.map((t) => {
      const Icon = ICONS[t.id];
      const on = value === t.id;
      return (
        <button key={t.id} type="button" onClick={() => onChange(t.id)} data-testid={`exam-type-${t.id}`}
          className={`relative rounded-xl border-2 p-5 text-left transition-colors ${on ? "border-blue-900 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300"}`}>
          {on && <Check className="absolute right-4 top-4 h-4 w-4 text-blue-900" />}
          <Icon className="h-6 w-6 text-blue-900" />
          <p className="mt-3 font-display font-semibold text-slate-900">{t.label}</p>
          <p className="mt-1 text-xs text-slate-500">{t.desc}</p>
        </button>
      );
    })}
  </div>
);

export default function ExamBuilder() {
  const { id } = useParams();
  const nav = useNavigate();
  const { user } = useAuth();
  const [form, setForm] = useState(EMPTY);
  const [meta, setMeta] = useState({ id: null, code: null, file: null });
  const [saving, setSaving] = useState(false);
  const [classes, setClasses] = useState([]);
  const [teamsBusy, setTeamsBusy] = useState(false);
  const [relayBusy, setRelayBusy] = useState(false);
  const testExamTeams = async () => {
    setTeamsBusy(true);
    try { await api.post(`/exams/${meta.id}/teams-test`); toast.success("Carte de test envoyée : vérifiez Teams."); } catch (e) { toast.error(formatErr(e)); } finally { setTeamsBusy(false); }
  };
  const testRelay = async () => {
    setRelayBusy(true);
    try { const { data } = await api.post(`/exams/${meta.id}/relay-test`); toast.success(`Courriel de test envoyé (objet ${data.subject_tag}) : la carte doit apparaître dans Teams.`); } catch (e) { toast.error(formatErr(e)); } finally { setRelayBusy(false); }
  };

  useEffect(() => { api.get("/classes").then((r) => setClasses(r.data)).catch(() => {}); }, []);
  useEffect(() => {
    if (!id) return;
    api.get(`/exams/${id}`).then(({ data }) => {
      setForm(Object.fromEntries(FIELDS.map((k) => [k, data[k] ?? EMPTY[k]])));
      setMeta({ id: data.id, code: data.code, file: data.file, extra_files: data.extra_files || [], alert_key: data.alert_key });
    }).catch((e) => toast.error(formatErr(e)));
  }, [id]);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (silent = false) => {
    if (!form.title.trim()) { toast.error("Le titre est obligatoire"); throw new Error("title"); }
    setSaving(true);
    try {
      const { data } = meta.id ? await api.put(`/exams/${meta.id}`, form) : await api.post("/exams", form);
      setMeta((m) => ({ ...m, id: data.id, code: data.code, alert_key: data.alert_key || m.alert_key }));
      if (!meta.id) nav(`/enseignant/examens/${data.id}`, { replace: true });
      if (!silent) toast.success("Examen enregistré");
      return data.id;
    } catch (e) {
      toast.error(formatErr(e));
      throw e;
    } finally {
      setSaving(false);
    }
  };

  const showQuestions = form.exam_type !== "redaction";
  return (
    <TeacherLayout>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => nav("/enseignant")} data-testid="builder-back-btn"><ArrowLeft className="h-5 w-5" /></Button>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{meta.id ? "Modifier l'examen" : "Nouvel examen"}</h1>
            {meta.code && <p className="text-sm text-slate-500">Code : <span className="font-mono font-bold tracking-widest text-blue-900" data-testid="builder-exam-code">{meta.code}</span></p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={form.status} onValueChange={(v) => set("status", v)}>
            <SelectTrigger className="w-36" data-testid="exam-status-select"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.entries(STATUS_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
          <Button variant="outline" disabled={saving} onClick={() => save(true).then((eid) => nav(`/enseignant/examens/${eid}/apercu`)).catch(() => {})} data-testid="preview-exam-btn" title="Enregistre puis affiche l'examen tel que l'élève le verra">
            <Eye className="mr-2 h-4 w-4" />Voir comme l'élève
          </Button>
          <Button onClick={() => save().catch(() => {})} disabled={saving} className="bg-blue-900 hover:bg-blue-800" data-testid="save-exam-btn">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="mr-2 h-4 w-4" />Enregistrer</>}
          </Button>
        </div>
      </div>

      <Tabs defaultValue="info" className="mt-8">
        <TabsList className="flex-wrap">
          <TabsTrigger value="info" data-testid="builder-tab-info">1. Informations</TabsTrigger>
          <TabsTrigger value="content" data-testid="builder-tab-content">2. Type et contenu</TabsTrigger>
          <TabsTrigger value="security" data-testid="builder-tab-security">3. Outils et sécurité</TabsTrigger>
        </TabsList>

        <TabsContent value="info" className="mt-6">
          <div className="grid gap-5 rounded-xl border border-slate-200 bg-white p-6 md:grid-cols-2">
            <div className="md:col-span-2"><Label>Titre *</Label><Input value={form.title} onChange={(e) => set("title", e.target.value)} className="mt-1.5" data-testid="exam-title-input" /></div>
            <div className="md:col-span-2"><Label>Matière / groupe</Label><Input value={form.subject} onChange={(e) => set("subject", e.target.value)} className="mt-1.5" data-testid="exam-subject-input" /></div>
            <div className="md:col-span-2"><Label>Consignes pour les élèves</Label><Textarea rows={4} value={form.instructions} onChange={(e) => set("instructions", e.target.value)} className="mt-1.5" data-testid="exam-instructions-input" /></div>
            <div className="md:col-span-2">
              <Label>Liste de classe</Label>
              <Select value={form.class_id || "none"} onValueChange={(v) => set("class_id", v === "none" ? null : v)}>
                <SelectTrigger className="mt-1.5" data-testid="exam-class-select"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Aucune — ouvert à tout élève qui a le code</SelectItem>
                  {classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name} ({c.students.length} élèves)</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-xs text-slate-500">Avec une classe, seuls les élèves inscrits peuvent rejoindre. Gérez vos listes dans l'onglet « Classes ».</p>
            </div>
            <div className="md:col-span-2" data-testid="managers-section">
              <Label className="flex items-center gap-1.5"><Users className="h-4 w-4 text-blue-900" />Gestionnaires de l'examen</Label>
              <p className="mb-2 mt-1 text-xs text-slate-500">Les gestionnaires voient cet examen dans leur tableau de bord et ont les mêmes droits que vous (modifier, surveiller, corriger, exporter, vider les copies). Seul le propriétaire peut supprimer l'examen.</p>
              <RecipientsPicker value={form.managers || []} onChange={(v) => set("managers", v)} excludeId={form.teacher_id || user?.id} testId="manager" />
              <ExamGroupToggle value={!!form.group_exam} onChange={(v) => set("group_exam", v)} />
            </div>
            <div className="md:col-span-2"><WindowsEditor value={form.windows || []} onChange={(v) => set("windows", v)} /></div>
            <div className="md:col-span-2" data-testid="attendance-roster-section">
              <Label className="flex items-center gap-1.5"><ClipboardList className="h-4 w-4 text-blue-900" />Présences — listes des élèves</Label>
              <p className="mb-1.5 mt-1 text-xs text-slate-500">Cochez la ou les <strong>listes de classe</strong> dont les élèves doivent être présents à cet examen (gérez vos listes dans l'onglet « Classes »). Dans le suivi, onglet « Présences », vous cocherez Présent / Absent pour la date de la plage horaire (AM 9 h–midi, PM 13 h–16 h) ; le secrétariat voit ces rapports.</p>
              {(() => {
                const ids = form.attendance_class_ids?.length ? form.attendance_class_ids : (form.attendance_class_id ? [form.attendance_class_id] : (form.class_id ? [form.class_id] : []));
                const toggleClass = (id) => set("attendance_class_ids", ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
                const selected = ids.map((id) => classes.find((c) => c.id === id)).filter(Boolean);
                const ex = new Set((form.attendance_exempt || []).map((n) => n.trim().toLowerCase()));
                const toggleEx = (name) => { const k = name.trim().toLowerCase(); set("attendance_exempt", ex.has(k) ? (form.attendance_exempt || []).filter((n) => n.trim().toLowerCase() !== k) : [...(form.attendance_exempt || []), name]); };
                const total = selected.reduce((n, c) => n + c.students.length, 0);
                return (
                  <>
                    <div className="mt-1 flex flex-wrap gap-2" data-testid="attendance-class-list">
                      {classes.map((c) => (
                        <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${ids.includes(c.id) ? "border-blue-900 bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300"}`}>
                          <input type="checkbox" checked={ids.includes(c.id)} onChange={() => toggleClass(c.id)} className="h-3.5 w-3.5 accent-blue-900" data-testid={`attendance-class-${c.id}`} />
                          {c.name} <span className="text-xs text-slate-400">({c.students.length})</span>
                        </label>
                      ))}
                      {!classes.length && <span className="text-xs text-slate-500">Aucune liste de classe — créez-en dans l'onglet « Classes » (ou demandez à l'administration).</span>}
                    </div>
                    {!selected.length && (form.attendance_roster || []).length > 0 && <p className="mt-2 text-xs text-amber-700">Ancienne liste manuelle ({form.attendance_roster.length} noms) encore utilisée — cochez une classe pour la remplacer.</p>}
                    {selected.length > 0 && (
                      <div className="mt-2 rounded-lg border border-slate-200" data-testid="attendance-exempt-list">
                        <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-xs text-slate-600"><span>{selected.length} liste(s) · {total} élève(s) · {ex.size} exempté(s)</span><span>Cochez <strong>Exempté</strong> pour les élèves dispensés (affichés avec la mention dans les présences ; vous pourrez quand même les marquer présents).</span></div>
                        <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                          {selected.map((cls) => (
                            <li key={cls.id}>
                              {selected.length > 1 && <div className="bg-slate-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{cls.name}</div>}
                              {cls.students.map((st, i) => (
                                <div key={`${cls.id}-${i}`} className="flex items-center justify-between px-3 py-1.5 text-sm">
                                  <span className={ex.has(st.name.trim().toLowerCase()) ? "text-slate-400 line-through" : "text-slate-800"}>{st.name}{st.number ? <span className="ml-2 text-xs text-slate-400">{st.number}</span> : null}</span>
                                  <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600"><input type="checkbox" checked={ex.has(st.name.trim().toLowerCase())} onChange={() => toggleEx(st.name)} className="h-3.5 w-3.5 accent-blue-900" data-testid={`attendance-exempt-${cls.id}-${i}`} />Exempté</label>
                                </div>
                              ))}
                              {!cls.students.length && <div className="px-3 py-2 text-xs text-slate-500">Cette classe n'a pas encore d'élèves.</div>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
            <div className="md:col-span-2" data-testid="help-recipients-section">
              <Label className="flex items-center gap-1.5"><HandHelping className="h-4 w-4 text-amber-600" />Collègues avertis quand un élève demande de l'aide</Label>
              <p className="mb-2 mt-1 text-xs text-slate-500">Vous recevez toujours les demandes « J'ai besoin d'aide ». Cochez les collègues (surveillants, techniciens) qui doivent aussi les recevoir — dans l'application et dans Teams s'ils l'ont configuré.</p>
              <RecipientsPicker value={form.help_recipients} onChange={(v) => set("help_recipients", v)} excludeId={user?.id} testId="help-recipient" />
            </div>
            <div className="md:col-span-2 rounded-lg border border-indigo-200 bg-indigo-50/50 p-4" data-testid="exam-teams-section">
              <Label className="flex items-center gap-1.5"><MessageSquare className="h-4 w-4 text-indigo-700" />Alertes Teams de cet examen (clavardage de groupe ou canal)</Label>
              <p className="mb-3 mt-1 text-xs text-slate-500">Collez l'adresse courriel du canal Teams de l'équipe concernée : seules les demandes d'aide de <strong>cet</strong> examen y sont publiées, une seule fois, et seuls les membres de l'équipe les voient.</p>
              <ExamRelayField form={form} set={set} meta={meta} busy={relayBusy} onTest={testRelay} />
              <details className="mt-3">
                <summary className="cursor-pointer text-xs font-medium text-indigo-800" data-testid="exam-teams-webhook-toggle">Méthode A (si votre organisation permet « Tout le monde ») : lien webhook Teams</summary>
                <div className="mt-2 flex gap-2">
                  <Input value={form.teams_webhook || ""} onChange={(e) => set("teams_webhook", e.target.value)} placeholder="https://….powerplatform.com/… (Copier le lien du webhook)" autoComplete="off" className="bg-white" data-testid="exam-teams-link-input" />
                  <Button type="button" variant="outline" disabled={!meta.id || !form.teams_webhook || teamsBusy} onClick={testExamTeams} data-testid="exam-teams-test-btn">{teamsBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Send className="mr-1 h-3.5 w-3.5" />Tester</>}</Button>
                </div>
              </details>
              {!meta.id && (form.teams_webhook || form.relay_email) && <p className="mt-1 text-xs text-slate-500">Enregistrez l'examen une première fois pour pouvoir tester.</p>}
              <TeamsHelpSteps testId="exam-teams-help" />
            </div>
          </div>
        </TabsContent>

        <TabsContent value="content" className="mt-6 space-y-8">
          <TypePicker value={form.exam_type} onChange={(v) => set("exam_type", v)} />
          {form.exam_type === "document" && (
            <div className="grid gap-3 md:grid-cols-2" data-testid="doc-answer-mode">
              {[["separate", "Zone de réponse séparée", "Le document est affiché à côté d'un éditeur où l'élève répond."],
                ["inline", "Écrire directement dans le document", "Word : l'élève modifie le document lui-même. PDF : l'élève ajoute des zones de texte sur les pages."]].map(([k, t, d]) => (
                <button key={k} type="button" onClick={() => set("doc_answer_mode", k)} data-testid={`doc-mode-${k}`}
                  className={`rounded-xl border-2 p-4 text-left transition-colors ${form.doc_answer_mode === k ? "border-blue-900 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300"}`}>
                  <p className="font-semibold text-slate-900">{t}</p><p className="mt-1 text-xs text-slate-500">{d}</p>
                </button>
              ))}
            </div>
          )}
          {form.exam_type !== "form" && (
            <div className="rounded-xl border border-slate-200 bg-white p-6">
              <Label>{form.exam_type === "redaction" ? "Sujet de la rédaction" : "Consigne de la zone de réponse"}</Label>
              <Textarea rows={3} value={form.writing_prompt} onChange={(e) => set("writing_prompt", e.target.value)} className="mt-1.5" data-testid="exam-writing-prompt-input" />
            </div>
          )}
          <div>
            <h3 className="mb-3 font-display text-lg font-semibold text-slate-900">Document de l'examen {form.exam_type !== "document" && <span className="text-sm font-normal text-slate-500">(facultatif)</span>}</h3>
            <FilePanel examId={meta.id} file={meta.file} ensureSaved={() => save(true)} onFile={(f) => setMeta((m) => ({ ...m, file: f }))} />
            <ExtraFilesPanel examId={meta.id} hasPrimary={!!meta.file} files={meta.extra_files || []} onChange={(list) => setMeta((m) => ({ ...m, extra_files: list }))} />
          </div>
          {showQuestions && (
            <div>
              <h3 className="mb-3 font-display text-lg font-semibold text-slate-900">Questions {form.exam_type === "document" && <span className="text-sm font-normal text-slate-500">(facultatif)</span>}</h3>
              <QuestionEditor questions={form.questions} onChange={(q) => set("questions", q)} subject={form.subject} />
            </div>
          )}
        </TabsContent>

        <TabsContent value="security" className="mt-6">
          <SettingsPanel settings={form.settings} onChange={(s) => set("settings", s)} />
        </TabsContent>
      </Tabs>
    </TeacherLayout>
  );
}
