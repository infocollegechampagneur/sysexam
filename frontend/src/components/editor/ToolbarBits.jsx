import { useEffect, useRef, useState } from "react";

export const Btn = ({ onClick, active, children, label, disabled }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    disabled={disabled}
    data-testid={`editor-btn-${label.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`}
    onMouseDown={(e) => { e.preventDefault(); if (!disabled) onClick(); }}
    className={`grid h-8 min-w-8 place-items-center rounded-md px-1 transition-colors disabled:opacity-40 ${active ? "bg-blue-100 text-blue-900" : "text-slate-700 hover:bg-slate-200/70"}`}
  >
    {children}
  </button>
);

export const Group = ({ title, children }) => (
  <div className="flex items-center gap-0.5 rounded-md px-1" title={title} data-testid={`editor-group-${title.toLowerCase()}`}>
    {children}
    <span className="mx-1 h-6 w-px bg-slate-300 last:hidden" />
  </div>
);

export const Sel = ({ value, onChange, options, label, testId, width = "auto", onFocus }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)} onFocus={onFocus} onMouseDown={onFocus} title={label} aria-label={label} style={{ width }}
    className="h-8 rounded-md border border-slate-300 bg-white px-1.5 text-xs text-slate-700" data-testid={testId}>
    {options.map(([v, l, style]) => <option key={v} value={v} style={style}>{l}</option>)}
  </select>
);

export const ColorBtn = ({ label, icon, color, colors, onPick, onClear, testId }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" title={label} aria-label={label} data-testid={testId} onMouseDown={(e) => { e.preventDefault(); setOpen((o) => !o); }}
        className="grid h-8 w-8 place-items-center rounded-md text-slate-700 transition-colors hover:bg-slate-200/70">
        <span className="flex flex-col items-center">{icon}<span className="mt-0.5 h-1 w-5 rounded-sm" style={{ background: color || "#0f172a" }} /></span>
      </button>
      {open && (
        <div className="absolute left-0 top-9 z-50 w-44 rounded-lg border border-slate-200 bg-white p-2 shadow-lg" data-testid={`${testId}-palette`}>
          <div className="grid grid-cols-6 gap-1">
            {colors.map((c) => (
              <button key={c} type="button" title={c} aria-label={`${label} ${c}`} onMouseDown={(e) => { e.preventDefault(); onPick(c); setOpen(false); }}
                className="h-6 w-6 rounded border border-slate-300 transition-transform hover:scale-110" style={{ background: c }} data-testid={`${testId}-${c.slice(1)}`} />
            ))}
          </div>
          <button type="button" onMouseDown={(e) => { e.preventDefault(); onClear(); setOpen(false); }} className="mt-2 w-full rounded-md border border-slate-200 py-1 text-xs text-slate-600 hover:bg-slate-50" data-testid={`${testId}-clear`}>Aucune couleur</button>
        </div>
      )}
    </div>
  );
};
