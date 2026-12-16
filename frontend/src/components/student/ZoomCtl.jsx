import { useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";

// Zoom mémorisé par type (pdf / editor) : partagé entre documents et conservé après un rafraîchissement.
export const useStoredZoom = (key) => {
  const [zoom, setZoomS] = useState(() => { const v = parseFloat(localStorage.getItem(`monexam_zoom_${key}`)); return ZOOM_STEPS.includes(v) ? v : 1; });
  const setZoom = (z) => { setZoomS(z); try { localStorage.setItem(`monexam_zoom_${key}`, String(z)); } catch (e) { /* stockage indisponible */ } };
  return [zoom, setZoom];
};

export const ZOOM_STEPS = [0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

export const ZoomCtl = ({ zoom, setZoom, testId = "zoom" }) => {
  const i = ZOOM_STEPS.indexOf(zoom);
  const step = (d) => setZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, (i < 0 ? 3 : i) + d))]);
  const cls = "grid h-7 w-7 place-items-center rounded-md border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40";
  return (
    <div className="flex items-center gap-1" title="Zoom" data-testid={`${testId}-ctl`}>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => step(-1)} disabled={i <= 0} className={cls} aria-label="Réduire" data-testid={`${testId}-out`}><ZoomOut className="h-4 w-4" /></button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setZoom(1)} className="h-7 min-w-[46px] rounded-md border border-slate-300 bg-white px-1 font-mono text-xs text-slate-700 hover:bg-slate-50" aria-label="Zoom 100 %" data-testid={`${testId}-value`}>{Math.round(zoom * 100)} %</button>
      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => step(1)} disabled={i >= ZOOM_STEPS.length - 1} className={cls} aria-label="Agrandir" data-testid={`${testId}-in`}><ZoomIn className="h-4 w-4" /></button>
    </div>
  );
};
