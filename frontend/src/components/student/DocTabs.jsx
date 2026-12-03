import { useCallback, useState } from "react";
import { FileText } from "lucide-react";
import { DocumentViewer } from "@/components/DocumentViewer";

const ExtraDoc = ({ doc, fetchExtra, height, selectable }) => {
  const fetchBlob = useCallback(() => fetchExtra(doc.id), [fetchExtra, doc.id]);
  return <DocumentViewer file={doc} fetchBlob={fetchBlob} height={height} selectable={selectable} />;
};

export const DocTabs = ({ primary, extras = [], fetchExtra, selectable, height, children }) => {
  const [tab, setTab] = useState(0);
  const docs = [...(primary ? [{ id: "primary", filename: primary.filename, label: primary.label, main: true }] : []), ...extras];
  if (docs.length <= 1) return children ?? null;
  return (
    <div className="space-y-3" data-testid="doc-tabs">
      <div role="tablist" className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
        {docs.map((d, i) => (
          <button key={d.id} role="tab" type="button" aria-selected={i === tab} onClick={() => setTab(i)} data-testid={`doc-tab-${i}`}
            className={`flex min-w-0 max-w-[260px] flex-1 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors ${i === tab ? "bg-white font-semibold text-blue-900 shadow-sm" : "text-slate-600 hover:bg-white/60"}`}>
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded bg-blue-900/10 font-mono text-[11px] font-bold text-blue-900">{i + 1}</span>
            <FileText className="h-4 w-4 shrink-0 opacity-70" />
            <span className="truncate" title={d.filename}>{d.label || d.filename}</span>
          </button>
        ))}
      </div>
      <div className="grid" data-testid="doc-tabs-panels">
        {docs.map((d, i) => (
          <div key={d.id} className={`[grid-area:1/1] ${i === tab ? "" : "invisible pointer-events-none"}`} aria-hidden={i !== tab} data-testid={`doc-panel-${i}`}>
            {d.main ? children : <ExtraDoc doc={d} fetchExtra={fetchExtra} height={height} selectable={selectable} />}
          </div>
        ))}
      </div>
    </div>
  );
};
