import { useState } from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";

export const VolumeCtl = () => {
  const [muted, setMuted] = useState(false);
  const act = async (a) => {
    const ok = await window.monExam.volume(a);
    if (!ok) { toast.error("Réglage du son impossible sur ce poste."); return; }
    if (a === "mute") setMuted((m) => !m); else setMuted(false);
  };
  const cls = "flex h-8 w-8 items-center justify-center rounded-md border border-slate-600 bg-slate-900 text-slate-100 transition-colors hover:bg-slate-700 active:scale-95";
  return (
    <div className="flex items-center gap-1" role="group" aria-label="Volume du poste" data-testid="volume-ctl">
      <button type="button" onClick={() => act("down")} title="Baisser le son" aria-label="Baisser le son" className={cls} data-testid="volume-down-btn"><Volume1 className="h-4 w-4" /></button>
      <button type="button" onClick={() => act("mute")} title={muted ? "Réactiver le son" : "Sourdine"} aria-label="Sourdine" aria-pressed={muted} className={`${cls} ${muted ? "border-rose-400 text-rose-300" : ""}`} data-testid="volume-mute-btn"><VolumeX className="h-4 w-4" /></button>
      <button type="button" onClick={() => act("up")} title="Monter le son" aria-label="Monter le son" className={cls} data-testid="volume-up-btn"><Volume2 className="h-4 w-4" /></button>
    </div>
  );
};
