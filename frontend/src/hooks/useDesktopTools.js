import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { TOOLS } from "@/lib/tools";

export function useDesktopTools({ active, allowed, onEvent }) {
  const desktop = !!window.monExam?.runningTools;
  const ids = TOOLS.filter((t) => t.kind === "desktop" && allowed.includes(t.id)).map((t) => t.id);
  const key = ids.join(",");
  const [running, setRunning] = useState([]);
  const [installed, setInstalled] = useState({});
  const prev = useRef(null);
  const autoDone = useRef(false);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  const label = (id) => TOOLS.find((t) => t.id === id)?.label || id;

  useEffect(() => {
    if (!desktop || !active || !key) return;
    const check = async () => {
      const now = (await window.monExam.runningTools()).filter((id) => key.split(",").includes(id));
      if (prev.current) {
        now.filter((id) => !prev.current.includes(id)).forEach((id) => onEventRef.current("tool_opened", `${label(id)} est ouvert sur le poste`));
        prev.current.filter((id) => !now.includes(id)).forEach((id) => onEventRef.current("tool_closed", `${label(id)} a été fermé`));
      } else if (now.length) {
        onEventRef.current("tool_opened", `Déjà ouvert(s) au début : ${now.map(label).join(", ")}`);
      }
      if (!autoDone.current && window.monExam.installedTools) {
        autoDone.current = true;
        if (window.monExam.setToolPaths) {
          try { const r = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/tool-paths`); await window.monExam.setToolPaths(await r.json()); } catch (e) { /* chemins par défaut */ }
        }
        const inst = await window.monExam.installedTools();
        setInstalled(inst);
        const missing = key.split(",").filter((id) => inst[id] && !inst[id].installed);
        if (missing.length) toast.warning(`Non trouvé sur ce poste : ${missing.map(label).join(", ")}. Avertissez l'enseignant si vous en avez besoin.`, { duration: 8000 });
        for (const id of key.split(",")) {
          if (inst[id]?.installed && inst[id].autoLaunch && !now.includes(id)) {
            const r = await window.monExam.launchTool(id);
            if (r.ok) { toast.info(`${label(id)} s'ouvre automatiquement pour cet examen.`); onEventRef.current("tool_launch", `${label(id)} ouvert automatiquement au début de l'examen`); }
          }
        }
      }
      prev.current = now;
      setRunning(now);
    };
    check();
    const iv = setInterval(check, 5000);
    return () => clearInterval(iv);
  }, [desktop, active, key]); // eslint-disable-line react-hooks/exhaustive-deps

  const launch = useCallback(async (id) => {
    if (running.includes(id) && window.monExam.focusTool) {
      const ok = await window.monExam.focusTool(id);
      if (ok) { toast.success(`${label(id)} est devant vous. S'il pose une question, répondez-y puis revenez à l'examen.`); return; }
    }
    const r = await window.monExam.launchTool(id);
    if (r.ok) { toast.success(`Ouverture de ${label(id)}… S'il pose une question (profil, activation), répondez-y puis revenez à l'examen.`, { duration: 7000 }); onEventRef.current("tool_launch", `A ouvert ${label(id)} depuis l'examen`); }
    else toast.error(r.reason || `Impossible d'ouvrir ${label(id)}`);
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  return { desktop, running, installed, launch, desktopIds: ids };
}

export function useForbiddenApps({ active, onEvent }) {
  const seen = useRef(new Set());
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;
  useEffect(() => {
    if (!window.monExam?.forbiddenApps || !active) return;
    const check = async () => {
      const apps = await window.monExam.forbiddenApps();
      const now = new Set(apps.map((a) => a.label));
      apps.filter((a) => !seen.current.has(a.label)).forEach((a) =>
        onEventRef.current("forbidden_app", `Application interdite ouverte sur le poste : ${a.label} (fenêtre « ${a.title.slice(0, 80)} »)`));
      seen.current = now;
    };
    check();
    const iv = setInterval(check, 10000);
    return () => clearInterval(iv);
  }, [active]);
}
