import { useEffect, useState } from "react";

export const VersionBadge = () => {
  const [v, setV] = useState("");
  useEffect(() => {
    if (!window.monExam?.machineInfo) return;
    window.monExam.machineInfo().then((i) => setV(i?.app_version || "")).catch(() => {});
  }, []);
  if (!v) return null;
  return (
    <div className="pointer-events-none fixed bottom-1 right-2 z-[60] select-none text-[10px] leading-none text-slate-400/80" data-testid="desktop-version-badge">
      Windows v{v}
    </div>
  );
};
