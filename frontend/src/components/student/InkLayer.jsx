import { useRef, useState } from "react";

export const PEN_COLORS = [["#dc2626", "Rouge"], ["#1d4ed8", "Bleu"], ["#0f172a", "Noir"], ["#16a34a", "Vert"]];
const uid = () => Math.random().toString(36).slice(2, 10);

// Couche de dessin libre (SVG). Les points sont normalisés par la largeur du conteneur (x/W, y/W) pour rester alignés à tout zoom.
// mode : "pen" (dessiner), "eraser" (cliquer un trait pour l'effacer) ou null (couche passive).
export const InkLayer = ({ strokes = [], onChange, mode = null, color = "#dc2626", size = 2.5, readOnly = false, testId = "ink-layer" }) => {
  const ref = useRef(null);
  const [draft, setDraft] = useState(null);
  const active = !readOnly && (mode === "pen" || mode === "eraser");
  const norm = (e) => { const r = ref.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.width]; };
  const down = (e) => {
    if (mode !== "pen" || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    ref.current.setPointerCapture(e.pointerId);
    setDraft({ id: uid(), color, size, points: [norm(e)] });
  };
  const move = (e) => { if (draft && e.buttons) setDraft((d) => ({ ...d, points: [...d.points, norm(e)] })); };
  const up = () => {
    if (!draft) return;
    if (draft.points.length > 1) onChange([...strokes, draft]);
    setDraft(null);
  };
  const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${(p[0] * 1000).toFixed(1)} ${(p[1] * 1000).toFixed(1)}`).join(" ");
  const h = ref.current ? ref.current.getBoundingClientRect().height / ref.current.getBoundingClientRect().width : 1.4;
  return (
    <svg ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      viewBox={`0 0 1000 ${h * 1000}`} preserveAspectRatio="none"
      className={`absolute inset-0 h-full w-full ${active ? (mode === "pen" ? "cursor-crosshair" : "cursor-pointer") : "pointer-events-none"}`}
      style={{ touchAction: active ? "none" : "auto" }} data-testid={testId}>
      {[...strokes, ...(draft ? [draft] : [])].map((s) => (
        <path key={s.id} d={path(s.points)} fill="none" stroke={s.color} strokeWidth={s.size * 1.6} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
          className={mode === "eraser" ? "hover:opacity-40" : ""} style={{ pointerEvents: mode === "eraser" ? "stroke" : "none", strokeWidth: `${s.size}px` }}
          onClick={(e) => { if (mode === "eraser") { e.stopPropagation(); onChange(strokes.filter((o) => o.id !== s.id)); } }} data-testid={`ink-stroke-${s.id}`} />
      ))}
    </svg>
  );
};

export const PenTools = ({ mode, setMode, color, setColor, testId = "pen" }) => (
  <div className="flex items-center gap-1" data-testid={`${testId}-tools`}>
    <button type="button" onClick={() => setMode(mode === "pen" ? null : "pen")} data-testid={`${testId}-btn`}
      className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${mode === "pen" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>✎ Crayon</button>
    <button type="button" onClick={() => setMode(mode === "eraser" ? null : "eraser")} data-testid={`${testId}-eraser-btn`}
      className={`h-8 rounded-md border px-2.5 text-xs font-medium transition-colors ${mode === "eraser" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}>Gomme</button>
    <div className="flex items-center gap-1 rounded-full border border-slate-200 px-1.5 py-1" role="radiogroup" aria-label="Couleur du crayon">
      {PEN_COLORS.map(([hex, label]) => (
        <button key={hex} type="button" title={label} aria-label={label} role="radio" aria-checked={color === hex} onClick={() => { setColor(hex); setMode("pen"); }} data-testid={`${testId}-color-${hex.slice(1)}`}
          className={`h-5 w-5 rounded-full border-2 transition-transform hover:scale-110 ${color === hex ? "scale-110 border-slate-900" : "border-white"}`} style={{ backgroundColor: hex }} />
      ))}
    </div>
  </div>
);
