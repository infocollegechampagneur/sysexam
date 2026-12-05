import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Eye, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ExamBody } from "@/components/student/ExamBody";
import { api, formatErr } from "@/lib/api";
import { TOOLS } from "@/lib/tools";

const toolName = (id) => TOOLS.find((t) => t.id === id)?.label || id;

export default function ExamPreview() {
  const { id } = useParams();
  const nav = useNavigate();
  const [exam, setExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [essay, setEssay] = useState("");
  const [annotations, setAnnotations] = useState([]);
  const [extraWork, setExtraWorkS] = useState({});

  useEffect(() => {
    api.get(`/exams/${id}`).then((r) => {
      const ex = r.data;
      setExam({ ...ex, settings: ex.settings || {}, extra_files: ex.extra_files || [] });
      setEssay(ex.exam_type === "document" && ex.doc_answer_mode === "inline" && ex.file?.kind === "docx" ? ex.file.html || "" : "");
    }).catch((e) => { toast.error(formatErr(e)); nav("/enseignant"); });
  }, [id, nav]);

  const fetchBlob = useCallback(() => api.get(`/exams/${id}/file`, { responseType: "blob" }).then((r) => r.data), [id]);
  const fetchExtraBlob = useCallback((fid) => api.get(`/exams/${id}/files/${fid}`, { responseType: "blob" }).then((r) => r.data), [id]);
  const setExtraWork = (fid, patch) => setExtraWorkS((p) => ({ ...p, [fid]: { ...(p[fid] || {}), ...patch } }));

  if (!exam) return <div className="grid min-h-screen place-items-center bg-slate-100 text-slate-500">Chargement de l'aperçu…</div>;
  const tools = exam.settings.allowed_tools || [];
  return (
    <div className="min-h-screen bg-slate-100" data-testid="exam-preview">
      <header className="sticky top-0 z-40 border-b border-amber-300 bg-amber-50">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-3 px-4 py-3">
          <Button variant="ghost" size="icon" onClick={() => nav(`/enseignant/examens/${id}`)} data-testid="preview-back-btn"><ArrowLeft className="h-5 w-5" /></Button>
          <Eye className="h-5 w-5 text-amber-700" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-amber-900" data-testid="preview-title">Aperçu élève — {exam.title}</p>
            <p className="text-xs text-amber-800">Rien n'est enregistré ici. Vous voyez l'examen tel que l'élève le verra : consigne, documents et onglets, zone de réponse, outils.</p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 py-1 text-xs text-amber-900" data-testid="preview-tools">
            <Wrench className="h-3.5 w-3.5" />{tools.length ? `Outils permis : ${tools.map(toolName).join(", ")}` : "Aucun outil permis"}{exam.settings.pdf_read_aloud === false ? " · bouton Lire désactivé" : ""}
          </div>
        </div>
      </header>
      {exam.instructions && <p className="mx-auto mt-6 max-w-4xl whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800" data-testid="preview-instructions">{exam.instructions}</p>}
      <ExamBody exam={exam} answers={answers} setAnswer={(qid, v) => setAnswers((a) => ({ ...a, [qid]: v }))} essay={essay} setEssay={setEssay}
        fetchBlob={fetchBlob} fetchExtraBlob={fetchExtraBlob} annotations={annotations} setAnnotations={setAnnotations}
        extraWork={extraWork} setExtraWork={setExtraWork} desktopTools={{ desktop: false, running: {}, installed: {}, launch: () => {}, desktopIds: [] }} onEvent={() => {}} />
    </div>
  );
}
