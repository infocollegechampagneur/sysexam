import { useEffect, useState } from "react";
import { matchAt, spellKey } from "./spellcheck";

export const SpellPopover = ({ editor }) => {
  const [hit, setHit] = useState(null);
  useEffect(() => {
    if (!editor) return;
    const onClick = (e) => {
      const el = e.target.closest?.(".sp-miss, .sp-gram");
      if (!el) { setHit(null); return; }
      const pos = editor.view.posAtDOM(el, 0);
      const m = matchAt(editor.state, pos + 1);
      if (!m) { setHit(null); return; }
      const box = editor.view.dom.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      setHit({ m, left: r.left - box.left, top: r.bottom - box.top + 4 });
    };
    const onKey = () => setHit(null);
    editor.view.dom.addEventListener("click", onClick);
    editor.view.dom.addEventListener("keydown", onKey);
    return () => { editor.view.dom.removeEventListener("click", onClick); editor.view.dom.removeEventListener("keydown", onKey); };
  }, [editor]);
  if (!hit) return null;
  const { m } = hit;
  const replace = (val) => { editor.chain().focus().insertContentAt({ from: m.from, to: m.to }, val).run(); setHit(null); };
  const ignore = () => { editor.view.dispatch(editor.state.tr.setMeta(spellKey, { ignore: m.word.toLowerCase() })); setHit(null); };
  return (
    <div className="absolute z-40 w-64 rounded-lg border border-slate-200 bg-white p-2 text-sm shadow-xl" style={{ left: Math.min(hit.left, Math.max(0, editor.view.dom.clientWidth - 270)), top: hit.top }} data-testid="spell-popover">
      <p className={`mb-1.5 text-xs font-medium ${m.kind === "spelling" ? "text-rose-700" : "text-blue-700"}`} data-testid="spell-message">{m.kind === "spelling" ? "Orthographe" : "Grammaire"} · {m.message || m.detail}</p>
      {m.replacements.length ? m.replacements.map((r) => (
        <button key={r} type="button" onMouseDown={(e) => { e.preventDefault(); replace(r); }} className="block w-full rounded-md px-2 py-1 text-left font-medium text-slate-800 hover:bg-blue-50" data-testid="spell-suggestion">{r}</button>
      )) : <p className="px-2 py-1 text-xs text-slate-500">{m.detail}</p>}
      <button type="button" onMouseDown={(e) => { e.preventDefault(); ignore(); }} className="mt-1 block w-full rounded-md border-t border-slate-100 px-2 pt-1.5 text-left text-xs text-slate-500 hover:text-slate-800" data-testid="spell-ignore">Ignorer</button>
    </div>
  );
};
