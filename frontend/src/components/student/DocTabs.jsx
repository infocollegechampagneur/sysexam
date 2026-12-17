import { useCallback, useRef, useState } from "react";
import { FileText, PenLine } from "lucide-react";
import { DocumentViewer } from "@/components/DocumentViewer";
import { PdfAnnotator } from "@/components/PdfAnnotator";
import { RichEditor } from "@/components/RichEditor";
import { InkLayer, PenTools, PEN_COLORS } from "@/components/student/InkLayer";

const ExtraDoc = ({ doc, fetchExtra, height, selectable, editable, work, onWork, readAloud, editorProps, readOnly }) => {
  const fetchBlob = useCallback(() => fetchExtra(doc.id), [fetchExtra, doc.id]);
  if (editable && doc.kind === "pdf") {
    return <PdfAnnotator fetchBlob={fetchBlob} annotations={work?.annotations || []} onChange={(a) => onWork?.(doc.id, { annotations: a })} readAloud={readAloud} readOnly={readOnly} antidote={editorProps?.antidote} />;
  }
  if (editable && doc.kind === "docx") {
    if (readOnly) return <InkedHtml html={work?.html || doc.html || "<em>(vide)</em>"} strokes={work?.strokes} testId={`extra-doc-html-${doc.id}`} />;
    return <DocxWork doc={doc} work={work} onWork={onWork} editorProps={editorProps} />;
  }
  return <DocumentViewer file={doc} fetchBlob={fetchBlob} height={height} selectable={selectable} />;
};

export const DocTabs = ({ primary, extras = [], fetchExtra, selectable, height, children, editable = false, extraWork = {}, onWork, readAloud = true, editorProps = {}, readOnly = false }) => {
  const [tab, setTabState] = useState(0);
  const scrollMemo = useRef({});
  const rootRef = useRef(null);
  // Chaque document garde sa propre position de défilement de la page.
  const setTab = (i) => {
    if (i === tab) return;
    scrollMemo.current[tab] = window.scrollY;
    setTabState(i);
    const top = rootRef.current ? rootRef.current.getBoundingClientRect().top + window.scrollY - 70 : 0;
    requestAnimationFrame(() => window.scrollTo({ top: scrollMemo.current[i] ?? Math.max(0, top), behavior: "instant" }));
  };
  const docs = [...(primary ? [{ id: "primary", filename: primary.filename, label: primary.label, main: true }] : []), ...extras];
  if (docs.length <= 1 && primary) return children ?? null;
  if (!docs.length) return null;
  return (
    <div ref={rootRef} className="space-y-3" style={{ "--doc-tabs-h": docs.length > 1 ? "58px" : "0px" }} data-testid="doc-tabs">
      {docs.length > 1 && <div role="tablist" className="sticky top-[65px] z-30 flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100/95 p-1 shadow-sm backdrop-blur" data-testid="doc-tablist">
        {docs.map((d, i) => (
          <button key={d.id} role="tab" type="button" aria-selected={i === tab} onClick={() => setTab(i)} data-testid={`doc-tab-${i}`}
            className={`flex min-w-0 max-w-[260px] flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${i === tab ? "bg-white font-semibold text-blue-900 shadow-sm" : "text-slate-600 hover:bg-white/60"}`}>
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-blue-900/10 font-mono text-[11px] font-bold text-blue-900">{i + 1}</span>
            <FileText className="h-4 w-4 shrink-0 opacity-70" />
            <span className="truncate" title={d.filename}>{d.label || d.filename}</span>
          </button>
        ))}
      </div>}
      <div className="grid" data-testid="doc-tabs-panels">
        {docs.map((d, i) => (
          <div key={d.id} className={`[grid-area:1/1] ${i === tab ? "" : "invisible pointer-events-none"}`} aria-hidden={i !== tab} data-testid={`doc-panel-${i}`}>
            {d.main ? children : <ExtraDoc doc={d} fetchExtra={fetchExtra} height={height} selectable={selectable} editable={editable} work={extraWork[d.id]} onWork={onWork} readAloud={readAloud} editorProps={editorProps} readOnly={readOnly} />}
          </div>
        ))}
      </div>
    </div>
  );
};

export const InkedHtml = ({ html, strokes, testId, className = "doc-html rounded-xl border border-slate-200 bg-white p-6" }) => (
  <div className="relative">
    <div className={className} data-testid={testId} dangerouslySetInnerHTML={{ __html: html }} />
    {strokes?.length > 0 && <InkLayer strokes={strokes} readOnly testId={`${testId}-ink`} />}
  </div>
);

const DocxWork = ({ doc, work, onWork, editorProps }) => {
  const [mode, setMode] = useState(null);
  const [color, setColor] = useState(PEN_COLORS[0][0]);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4" data-testid={`extra-doc-editor-${doc.id}`}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <p className="flex items-center gap-1.5 text-xs text-slate-500"><PenLine className="h-3.5 w-3.5" />Vous écrivez directement dans ce document.</p>
        <PenTools mode={mode} setMode={setMode} color={color} setColor={setColor} testId={`docx-pen-${doc.id}`} />
        {mode && <span className="text-xs text-amber-700">{mode === "pen" ? "Dessinez sur le document ; cliquez « Crayon » pour revenir au texte." : "Cliquez un trait pour l'effacer."}</span>}
      </div>
      <div className="relative">
        <RichEditor value={work?.html ?? doc.html ?? ""} onChange={(v) => onWork?.(doc.id, { html: v })} minHeight={480} testId={`extra-editor-${doc.id}`} {...editorProps} />
        <InkLayer strokes={work?.strokes || []} onChange={(st) => onWork?.(doc.id, { strokes: st })} mode={mode} color={color} testId={`ink-layer-${doc.id}`} />
      </div>
    </div>
  );
};
