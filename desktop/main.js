const { app, BrowserWindow, ipcMain, dialog, shell, session, globalShortcut } = require("electron");
const path = require("path");
const os = require("os");
const fs = require("fs");
const { execFile } = require("child_process");
const packaged = require("./config.json");

const EXTERNAL_CONFIG = path.join(process.env.ProgramData || "C:\\ProgramData", "MonExamEnLigne", "config.json");
let external = {};
try { external = JSON.parse(fs.readFileSync(EXTERNAL_CONFIG, "utf8")); } catch (e) { external = {}; }
const config = { ...packaged, ...external, tools: { ...packaged.tools, ...(external.tools || {}) } };

if (config.accessibility !== false) { if (typeof config.accessibilityMode === "string" && config.accessibilityMode) app.commandLine.appendSwitch("force-renderer-accessibility", config.accessibilityMode); else app.commandLine.appendSwitch("force-renderer-accessibility"); }
function addFeature(sw, name) { const cur = app.commandLine.getSwitchValue(sw); app.commandLine.appendSwitch(sw, cur ? `${cur},${name}` : name); }
if (config.uia === true) addFeature("enable-features", "UiaProvider");
if (config.uia === false) addFeature("disable-features", "UiaProvider");

const APP_URL = process.env.MONEXAM_URL || config.appUrl;
const LOG_FILE = path.join(app.getPath("userData"), "monexam.log");
function log(msg) { try { fs.appendFileSync(LOG_FILE, `${new Date().toISOString()} ${msg}\n`); } catch (e) { /* ignore */ } }
const APP_ORIGIN = new URL(APP_URL).origin;
const TOOL_HOSTS = ["usito.usherbrooke.ca", "www.wordreference.com", "wordreference.com"];
const BLOCKED_KEYS = ["F5", "F11", "F12"];

let win = null;
let locked = false;
let lockTools = [];
const EXIT_SHORTCUTS = ["Alt+Tab", "Alt+Shift+Tab", "Alt+Escape", "Alt+Shift+Escape", "Ctrl+Escape", "Ctrl+Shift+Escape", "Alt+F4", "Super", "Super+Tab", "Super+D", "Super+M", "Super+L", "Super+E", "Super+R", "Super+S", "Super+A", "Super+I", "Super+X", "Super+Left", "Super+Right", "Super+Up", "Super+Down", "Ctrl+Alt+Tab", "Ctrl+Super+Left", "Ctrl+Super+Right", "Ctrl+Super+D", "Ctrl+Super+F4", "F11", "F1"];

function foregroundProcess() {
  if (process.platform !== "win32") return Promise.resolve("");
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class F { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid); }
'@; $h=[F]::GetForegroundWindow(); $pid2=0; [F]::GetWindowThreadProcessId($h, [ref]$pid2) | Out-Null; $p=Get-Process -Id $pid2 -ErrorAction SilentlyContinue; if ($p) { $p.ProcessName + '|' + $p.Path + '|' + $h.ToInt64() + '|' + $pid2 }`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? "" : String(out || "").trim().toLowerCase())));
}
const SELF_EXE = process.execPath.toLowerCase();

// Processus Windows qu'on ne ferme jamais (on réduit seulement leur fenêtre).
const SYSTEM_SAFE = ["explorer", "applicationframehost", "lockapp", "logonui", "searchhost", "searchui", "searchapp", "startmenuexperiencehost", "shellexperiencehost", "ctfmon", "textinputhost", "securityhealthsystray", "systemsettings", "dwm", "csrss", "winlogon", "powershell", "pwsh", "cmd", "conhost", "msiexec", "consent", "credentialuihost", "windowsinternal.composableshell.experiences.textinput.inputapp", "runtimebroker", "sihost", "taskhostw"];

// Application intruse (Teams, Outlook, invite de mise à jour…) : fermée d'office, sinon réduite. L'élève ne la voit pas.
function hideIntruder(hwnd, name, pid) {
  if (process.platform !== "win32") return;
  const safe = [...SYSTEM_SAFE, ...(config.neverClose || []).map((n) => String(n).toLowerCase().replace(/\.exe$/, ""))].includes((name || "").toLowerCase()) || !pid || !/^\d+$/.test(pid) || Number(pid) === process.pid;
  const minimize = () => {
    if (!hwnd || !/^\d+$/.test(hwnd)) return;
    const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class HI { [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); }
'@; [HI]::ShowWindow([IntPtr]${hwnd}, 6) | Out-Null`;
    execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, timeout: 5000 }, (err) => log(`fenêtre intruse "${name}" réduite${err ? ` (erreur: ${(err.message || "").split("\n")[0]})` : ""}`));
  };
  if (safe) return minimize();
  execFile("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true, timeout: 8000 }, (err) => {
    if (err) { log(`application intruse "${name}" (pid ${pid}) : fermeture refusée (${(err.message || "").split("\n")[0]}) → réduite`); minimize(); }
    else log(`application intruse "${name}" (pid ${pid}) fermée automatiquement`);
  });
}
function isSelf(name, exePath) { return (exePath && exePath.toLowerCase() === SELF_EXE) || name === "electron" || (name || "").startsWith("monexam"); }

function allowedProcesses() {
  return lockTools.flatMap((id) => toolProcesses((config.tools || {})[id] || {})).map((p) => p.replace(/\.exe$/i, ""));
}
function allowedDirs() {
  return lockTools.map((id) => { const t = (config.tools || {})[id]; const exe = t && findExe(t, id); return exe ? path.dirname(exe).toLowerCase() : null; }).filter(Boolean);
}
function isAllowedForeground(fg, fgPath) {
  if (!fg) return false;
  if (allowedProcesses().some((p) => fg === p || fg.startsWith(p))) return true;
  const dir = (fgPath || "").toLowerCase();
  return !!dir && allowedDirs().some((d) => dir.startsWith(d));
}

let refocusing = false;
let keyHook = null;

function startKeyHook() {
  if (process.platform !== "win32" || keyHook) return;
  const { spawn } = require("child_process");
  let src;
  try { src = fs.readFileSync(path.join(__dirname, "verrou-clavier.ps1"), "utf8"); } catch (e) { log(`verrou clavier: script introuvable (${e.message})`); return; }
  const encoded = Buffer.from(src, "utf16le").toString("base64");
  execFile("reg", ["add", "HKCU\\Control Panel\\Desktop", "/v", "LowLevelHooksTimeout", "/t", "REG_DWORD", "/d", "5000", "/f"], { windowsHide: true }, () => {});
  const child = spawn(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-STA", "-EncodedCommand", encoded], { windowsHide: true, env: { ...process.env, MONEXAM_PARENT_PID: String(process.pid) }, stdio: ["ignore", "pipe", "pipe"] });
  keyHook = child;
  let buf = "";
  child.stdout.on("data", (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/); buf = lines.pop();
    for (const l of lines) {
      if (l.startsWith("BLOCK ")) { const why = l.slice(6).trim(); log(`verrou clavier: ${why} bloqué`); if (locked && win && !win.isDestroyed()) win.webContents.send("exit-attempt", why); }
      else if (l.startsWith("INJ ")) { if (config.logInjectedKeys) log(`touche injectée par un logiciel (${l.slice(4).trim()})`); }
      else if (l.trim()) log(`verrou clavier: ${l.trim()}`);
    }
  });
  child.stderr.on("data", (d) => log(`verrou clavier (err): ${String(d).slice(0, 300)}`));
  child.on("exit", (code) => { log(`verrou clavier terminé (${code})`); if (keyHook === child) keyHook = null; if (locked) setTimeout(startKeyHook, 1500); });
}

function restoreTaskbar() {
  if (process.platform !== "win32") return;
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class T { [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); }
'@; $t=[T]::FindWindow('Shell_TrayWnd',$null); if($t -ne [IntPtr]::Zero){[T]::ShowWindow($t,5)|Out-Null}; $s=[IntPtr]::Zero; while(($s=[T]::FindWindowEx([IntPtr]::Zero,$s,'Shell_SecondaryTrayWnd',$null)) -ne [IntPtr]::Zero){[T]::ShowWindow($s,5)|Out-Null}`;
  execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, timeout: 10000 }, (err) => log(`barre des tâches restaurée${err ? ` (erreur: ${(err.message || "").split("\n")[0]})` : ""}`));
}

function hideTaskbar() {
  if (process.platform !== "win32" || !locked) return;
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class T2 { [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); }
'@; $t=[T2]::FindWindow('Shell_TrayWnd',$null); if($t -ne [IntPtr]::Zero){[T2]::ShowWindow($t,0)|Out-Null}; $s=[IntPtr]::Zero; while(($s=[T2]::FindWindowEx([IntPtr]::Zero,$s,'Shell_SecondaryTrayWnd',$null)) -ne [IntPtr]::Zero){[T2]::ShowWindow($s,0)|Out-Null}`;
  execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, timeout: 10000 }, () => {});
}

function stopKeyHook() {
  if (keyHook) {
    const c = keyHook; keyHook = null;
    try { c.kill(); } catch (e) { /* déjà fermé */ }
  }
  restoreTaskbar();
}

function reassertKiosk() {
  if (!locked || !win || win.isDestroyed()) return;
  const wasOnTop = win.isAlwaysOnTop();
  win.setAlwaysOnTop(true, "screen-saver");
  win.setKiosk(false);
  win.setFullScreen(true);
  win.setKiosk(true);
  win.moveTop();
  win.focus();
  if (!wasOnTop) setTimeout(() => { if (win && !win.isDestroyed() && locked && lockTools.length) win.setAlwaysOnTop(false); }, 500);
}

async function reclaimFocus(reason) {
  if (!locked || !win || win.isDestroyed() || refocusing) return;
  refocusing = true;
  try {
    let intruder = null;
    if (reason === "blur" || lockTools.length) {
      const [fg, fgPath, hwnd, fgPid] = (await foregroundProcess()).split("|");
      if (!locked || win.isDestroyed()) return;
      if (win.isFocused()) { log(`focus déjà revenu à l'examen (${reason})`); return; }
      if (fg && isSelf(fg, fgPath)) { log(`avant-plan = examen (${fg}), rien à faire`); return; }
      if (lockTools.length && isAllowedForeground(fg, fgPath)) { log(`focus laissé à ${fg} (outil permis ou sa configuration)`); return; }
      if (reason === "blur" && fg) { intruder = fg; hideIntruder(hwnd, fg, fgPid); }
      log(`focus perdu (${reason}) vers "${fg || "?"}" → rappel de la fenêtre d'examen`);
    } else log(`focus perdu (${reason}) → rappel de la fenêtre d'examen`);
    if (win.isMinimized()) win.restore();
    reassertKiosk();
    win.show();
    win.moveTop();
    win.focus();
    win.webContents.focus();
    if (reason !== "blur") win.webContents.send("exit-attempt", reason);
    else if (intruder) win.webContents.send("background-app", intruder);
  } finally { refocusing = false; }
}

function applyLock() {
  if (!win) return;
  const onTop = locked && !lockTools.length;
  win.setKiosk(locked);
  win.setAlwaysOnTop(onTop, "screen-saver");
  const protect = locked && (config.contentProtection === true || (config.contentProtection !== false && !lockTools.length));
  win.setContentProtection(protect);
  if (locked) log(`protection de capture d'écran : ${protect ? "active" : "désactivée (logiciel d'aide permis)"}`);
  win.setMinimizable(!locked);
  win.setClosable(!locked);
  win.setSkipTaskbar(locked);
  win.setVisibleOnAllWorkspaces(locked, { visibleOnFullScreen: true });
  globalShortcut.unregisterAll();
  if (locked) {
    let n = 0;
    for (const s of EXIT_SHORTCUTS) { try { if (globalShortcut.register(s, () => reclaimFocus(s))) n++; } catch (e) { /* non supporté */ } }
    log(`verrouillage: ${n}/${EXIT_SHORTCUTS.length} raccourcis système interceptés`);
    startKeyHook();
    win.focus();
    [80, 500, 1500].forEach((ms) => setTimeout(reassertKiosk, ms));
  } else stopKeyHook();
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch (e) { return ""; } };

function lockTool(child) {
  child.removeMenu();
  child.setAlwaysOnTop(locked, "screen-saver");
  child.setContentProtection(locked);
  child.webContents.on("will-navigate", (e, url) => { if (!TOOL_HOSTS.includes(hostOf(url))) e.preventDefault(); });
  child.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 900,
    title: "MonExamEnLigne",
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged },
  });
  win.removeMenu();
  win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/ MonExamEnLigne\/\S+/i, "").replace(/ monexamenligne-desktop\/\S+/i, "").replace(/ Electron\/\S+/, ""));
  session.defaultSession.clearCache().finally(() => win.loadURL(APP_URL));

  win.webContents.on("did-fail-load", (e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    log(`did-fail-load ${code} ${desc} ${url}`);
    win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<html><body style="font-family:Segoe UI,Arial;display:grid;place-items:center;height:100vh;margin:0;background:#f8fafc;color:#0f172a"><div style="text-align:center;max-width:460px"><h2>Site inaccessible</h2><p>${desc} (${code})<br><small>${url}</small></p><p>Vérifiez la connexion Internet ou le DNS du poste, puis appuyez sur <b>F5</b> ou <b>Ctrl+R</b> pour réessayer.</p></div></body></html>`)}`);
  });
  win.webContents.on("console-message", (e, level, message) => { const lv = e && e.level !== undefined ? e.level : level; const msg = e && e.message !== undefined ? e.message : message; if (lv >= 2 || lv === "warning" || lv === "error") log(`console: ${msg}`); });
  win.webContents.on("did-navigate", (e, url) => log(`navigate ${url}`));

  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith(APP_ORIGIN)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (TOOL_HOSTS.includes(hostOf(url))) {
      return { action: "allow", overrideBrowserWindowOptions: { parent: win, width: 780, height: 900, autoHideMenuBar: true, webPreferences: { devTools: false } } };
    }
    if (!locked && url.startsWith(APP_ORIGIN) && /\.pdf(\?|$)/i.test(url)) {
      log(`ouverture PDF externe ${url}`);
      shell.openExternal(url).catch((e) => log(`PDF: ${e.message}`));
      return { action: "deny" };
    }
    return { action: "deny" };
  });
  win.webContents.on("did-create-window", lockTool);

  win.webContents.on("before-input-event", (e, input) => {
    if (input.type === "keyDown" && input.control && input.alt && input.shift && (input.key || "").toLowerCase() === "u") {
      e.preventDefault();
      win.webContents.send("emergency-request");
      return;
    }
    if (!locked) {
      if (input.type === "keyDown" && (input.key === "F5" || (input.control && (input.key || "").toLowerCase() === "r"))) {
        e.preventDefault();
        session.defaultSession.clearCache().finally(() => win.loadURL(APP_URL));
      }
      return;
    }
    const k = (input.key || "").toLowerCase();
    if (BLOCKED_KEYS.includes(input.key) || input.meta || (input.alt && ["F4", "Tab", "Escape", " "].includes(input.key)) || input.key === "Escape" ||
        (input.control && input.shift && ["i", "j", "c"].includes(k)) ||
        (input.control && ["r", "w", "n", "t", "p", "s", "u"].includes(k))) e.preventDefault();
  });

  win.on("close", (e) => {
    if (!locked) return;
    e.preventDefault();
    dialog.showMessageBox(win, { type: "warning", title: "Examen en cours", message: "Vous devez remettre votre examen avant de fermer l'application." });
  });
  win.on("blur", () => { if (locked) setTimeout(() => reclaimFocus("blur"), 150); });
  win.on("focus", () => { if (locked) { log("focus retrouvé → réaffirmation du mode kiosque"); setTimeout(reassertKiosk, 50); setTimeout(reassertKiosk, 600); } });
  win.on("minimize", () => { if (locked) { win.restore(); reclaimFocus("minimize"); } });
  win.on("hide", () => { if (locked) { win.show(); reclaimFocus("hide"); } });
  win.on("leave-full-screen", () => { if (locked) win.setKiosk(true); });

  win.webContents.on("did-fail-load", () => {
    dialog.showErrorBox("Connexion impossible", `Impossible de joindre ${APP_URL}. Vérifiez votre connexion Internet.`);
  });
}

let examState = { active: false, token: "", api: "" };
ipcMain.handle("exam-state", (_e, st) => { examState = { ...examState, ...(st || {}) }; log(`exam-state: ${examState.active ? "examen en cours" : "inactif"}`); return true; });
function autoSubmit(reason) {
  return new Promise((resolve) => {
    if (!examState.active || !examState.token || !examState.api) return resolve(false);
    const { net } = require("electron");
    let done = false; const finish = (ok) => { if (!done) { done = true; log(`remise automatique (${reason}) : ${ok ? "ok" : "échec"}`); resolve(ok); } };
    try {
      const req = net.request({ method: "POST", url: `${examState.api}/student/submit-auto?reason=${encodeURIComponent(reason)}` });
      req.setHeader("X-Session-Token", examState.token);
      req.on("response", (res) => { finish(res.statusCode < 300); res.on("data", () => {}); });
      req.on("error", () => finish(false));
      req.end();
    } catch (e) { finish(false); }
    setTimeout(() => finish(false), 3000);
  });
}
ipcMain.handle("set-lockdown", (_e, on, opts = {}) => {
  locked = !!on;
  lockTools = locked ? (opts.desktopTools || []) : [];
  if (!locked) restoreKeyboard();
  applyLock();
  BrowserWindow.getAllWindows().filter((w) => w !== win).forEach((w) => { w.setAlwaysOnTop(locked, "screen-saver"); w.setContentProtection(win.isContentProtected ? win.isContentProtected() : locked); });
  return locked;
});

const HIDDEN_TITLES = /^(N\/A|S\/O|OLE\w*|Default IME|MSCTFIME UI|DDE Server Window|GDI\+ Window.*|\.NET-BroadcastEventWindow.*|Hidden Window|CicMarshalWnd|SystemResourceNotifyWindow|Chrome_WidgetWin_\d|MediaContextNotificationWindow|Battery Meter|Program Manager|Windows Push Notifications Platform|.*Broker.*)$/i;
const PS_EXE = fs.existsSync("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe") ? "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" : "powershell";

function scanForbiddenTasklist() {
  return new Promise((resolve) => {
    execFile("tasklist", ["/v", "/fo", "csv", "/nh"], { windowsHide: true, timeout: 20000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) { log(`scanForbidden(tasklist): échec (${(err.message || "").split("\n")[0]})`); return resolve([]); }
      const rows = out.split(/\r?\n/).map((l) => l.split('","').map((c) => c.replace(/^"|"$/g, "")));
      const found = {};
      for (const r of rows) {
        const image = (r[0] || "").toLowerCase();
        const title = (r[r.length - 1] || "").trim();
        if (image === path.basename(SELF_EXE) && (String(r[1]) === String(process.pid) || /monexam/i.test(title))) continue;
        const app = (config.forbidden || []).find((f) => f.process.toLowerCase() === image);
        if (app && title && !HIDDEN_TITLES.test(title)) found[app.label] = { title, process: app.process };
      }
      resolve(Object.entries(found).map(([label, v]) => ({ label, title: v.title, process: v.process })));
    });
  });
}

function scanForbidden() {
  return new Promise((resolve) => {
    if (process.platform !== "win32") return resolve([]);
    const names = (config.forbidden || []).map((f) => f.process.replace(/\.exe$/i, "").replace(/'/g, "''"));
    if (!names.length) return resolve([]);
    const ps = `$ErrorActionPreference='SilentlyContinue'; $me='${SELF_EXE.replace(/'/g, "''")}'; $r = @(Get-Process -Name ${names.map((n) => `'${n}'`).join(",")} | Where-Object { $_.MainWindowTitle -and $_.MainWindowTitle.Trim() -ne '' -and ([string]$_.Path).ToLower() -ne $me } | Select-Object ProcessName,MainWindowTitle); Write-Output (ConvertTo-Json -InputObject $r -Compress)`;
    const t0 = Date.now();
    execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, timeout: 10000, maxBuffer: 4 * 1024 * 1024 }, async (err, out, stderr) => {
      let rows = null;
      if (!err) { try { const j = JSON.parse(String(out || "").trim() || "[]"); rows = Array.isArray(j) ? j : [j]; } catch (e) { rows = null; } }
      if (rows === null) {
        log(`scanForbidden(ps): échec (${err ? (err.message || "").split("\n")[0] : "sortie illisible"}) ${String(stderr || "").slice(0, 200)} → repli tasklist`);
        const viaTasklist = await scanForbiddenTasklist();
        log(`scanForbidden(tasklist): ${viaTasklist.length} trouvée(s) en ${Date.now() - t0} ms`);
        return resolve(viaTasklist);
      }
      const found = {};
      for (const r of rows) {
        const title = String(r.MainWindowTitle || "").trim();
        const app = (config.forbidden || []).find((f) => f.process.replace(/\.exe$/i, "").toLowerCase() === String(r.ProcessName || "").toLowerCase());
        if (app && title && !HIDDEN_TITLES.test(title)) found[app.label] = { title, process: app.process };
      }
      log(`scanForbidden(ps): ${Object.keys(found).length} trouvée(s) sur ${rows.length} fenêtre(s) en ${Date.now() - t0} ms`);
      resolve(Object.entries(found).map(([label, v]) => ({ label, title: v.title, process: v.process })));
    });
  });
}
ipcMain.handle("forbidden-apps", () => scanForbidden());

ipcMain.handle("close-forbidden", async () => {
  const apps = await scanForbidden();
  const kill = (a) => new Promise((resolve) => {
    const t0 = Date.now();
    const sameImage = a.process.toLowerCase() === path.basename(SELF_EXE);
    const doKill = sameImage ? (cb) => cb(new Error("même image que l'examen, taskkill /IM évité")) : (cb) => execFile("taskkill", ["/IM", a.process, "/F"], { windowsHide: true, timeout: 6000 }, cb);
    doKill((err) => {
      log(`taskkill ${a.process}: ${err ? `échec (${(err.message || "").split("\n")[0]})` : "ok"} en ${Date.now() - t0} ms`);
      if (!err) return resolve(a.label);
      const name = a.process.replace(/\.exe$/i, "");
      execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", `$me='${SELF_EXE.replace(/'/g, "''")}'; Get-Process -Name '${name}' -ErrorAction SilentlyContinue | Where-Object { ([string]$_.Path).ToLower() -ne $me } | Stop-Process -Force -ErrorAction SilentlyContinue`], { windowsHide: true, timeout: 8000 }, (err2) => {
        log(`Stop-Process ${name}: ${err2 ? "échec" : "ok"}`);
        resolve(err2 ? null : a.label);
      });
    });
  });
  const results = await Promise.all(apps.map(kill));
  await new Promise((r) => setTimeout(r, 1200));
  return { closed: results.filter(Boolean), remaining: await scanForbidden() };
});

function bringToFront(exePath, extraNames = []) {
  const name = path.basename(exePath, path.extname(exePath));
  const dir = path.dirname(exePath).replace(/'/g, "''");
  const names = [name, ...extraNames].map((n) => `'${n.toLowerCase().replace(/\.exe$/i, "").replace(/'/g, "''")}'`).join(",");
  const ps = `$ErrorActionPreference='SilentlyContinue'; Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class W { public delegate bool EnumProc(IntPtr h, IntPtr l); [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid); [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr e); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f); [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  public static List<IntPtr> Find(HashSet<uint> pids) { var r = new List<IntPtr>(); EnumWindows((h, l) => { uint pid; GetWindowThreadProcessId(h, out pid); if (pids.Contains(pid) && IsWindowVisible(h) && GetWindowTextLength(h) > 0) r.Add(h); return true; }, IntPtr.Zero); return r; }
  public static bool Force(IntPtr h) { if (IsIconic(h)) ShowWindow(h, 9); uint fp; uint ft = GetWindowThreadProcessId(GetForegroundWindow(), out fp); uint me = GetCurrentThreadId(); AttachThreadInput(me, ft, true); keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero); bool ok = SetForegroundWindow(h); AttachThreadInput(me, ft, false); return ok; }
}
'@
$deadline=(Get-Date).AddSeconds(8); $dir='${dir}'.ToLower(); $hs=$null
do {
  $procs = @(Get-Process | Where-Object { (@(${names}) -contains $_.ProcessName.ToLower()) -or ([string]$_.Path).ToLower().StartsWith($dir) })
  if ($procs.Count -gt 0) { $set = New-Object 'System.Collections.Generic.HashSet[uint32]'; foreach ($p in $procs) { [void]$set.Add([uint32]$p.Id) }; $hs = [W]::Find($set); if ($hs.Count -gt 0) { break } }
  Start-Sleep -Milliseconds 400
} while ((Get-Date) -lt $deadline)
if ($hs -and $hs.Count -gt 0) { $ok=$false; foreach ($h in $hs) { if ([W]::Force($h)) { $ok=$true } }; if ($ok) { 'ok' } else { 'refused' } } elseif ($procs -and $procs.Count -gt 0) { 'nowindow' } else { 'noprocess' }`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { windowsHide: true, timeout: 14000 }, (err, out) => {
    const res = err ? "error" : String(out || "").trim().split(/\r?\n/).pop();
    log(`bringToFront ${name}: ${res}`);
    resolve(res);
  }));
}

ipcMain.handle("check-local-exit", (_e, code) => !!config.emergencyCode && String(code).trim() === String(config.emergencyCode));

let antidotePortCache = { port: 0, at: 0 };
function connectixConsole() {
  return new Promise((resolve) => {
    execFile("reg", ["query", "HKLM\\SOFTWARE\\Druide informatique inc.\\Connectix", "/v", "DossierConnectix"], { windowsHide: true }, (err, out) => {
      const m = !err && out.match(/DossierConnectix\s+REG_\w+\s+(.+)/);
      const fromReg = m ? path.join(m[1].trim(), "AgentConnectixConsole.exe") : null;
      if (fromReg && fs.existsSync(fromReg)) return resolve(fromReg);
      for (const p of ["C:\\Program Files\\Druide\\Connectix*\\Application\\Bin64\\AgentConnectixConsole.exe", "C:\\Program Files\\Druide\\Connectix*\\Application\\Bin\\AgentConnectixConsole.exe", "C:\\Program Files (x86)\\Druide\\Connectix*\\Application\\Bin\\AgentConnectixConsole.exe", "C:\\Program Files\\Druide\\Antidote*\\Application\\Bin64\\AgentConnectixConsole.exe"]) {
        const hits = globOne(p);
        if (hits.length) return resolve(hits[0]);
      }
      resolve(null);
    });
  });
}
ipcMain.handle("antidote-port", async () => {
  if (process.platform !== "win32") return 0;
  if (antidotePortCache.port && Date.now() - antidotePortCache.at < 60000) return antidotePortCache.port;
  const exe = await connectixConsole();
  if (!exe) { log("antidote-port: AgentConnectixConsole introuvable"); return 0; }
  return new Promise((resolve) => {
    execFile(exe, ["--api"], { windowsHide: true, timeout: 8000 }, (err, out) => {
      let port = 0;
      try { port = Number(JSON.parse(String(out || "").trim()).port) || 0; } catch (e) { const m = String(out || "").match(/"port"\s*:\s*(\d+)/); port = m ? Number(m[1]) : 0; }
      log(`antidote-port: ${exe} → ${port}${err ? ` (${err.message})` : ""}`);
      antidotePortCache = { port, at: Date.now() };
      resolve(port);
    });
  });
});

function expandEnv(p) { return p.replace(/%([^%]+)%/g, (_, k) => process.env[k] || ""); }
function globOne(pattern) {
  const parts = expandEnv(pattern).split(/[\\/]+/);
  let candidates = [parts[0] + "\\"];
  for (const part of parts.slice(1)) {
    const next = [];
    const re = new RegExp("^" + part.replace(/[.+^${}()|[\]]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");
    for (const base of candidates) {
      let entries = [];
      try { entries = fs.readdirSync(base); } catch (e) { continue; }
      for (const name of entries) if (re.test(name)) next.push(path.join(base, name));
    }
    candidates = next;
    if (!candidates.length) break;
  }
  return candidates.filter((c) => { try { return fs.statSync(c).isFile(); } catch (e) { return false; } }).sort((a, b) => path.basename(a).length - path.basename(b).length || b.localeCompare(a));
}
const NOT_APP = /unins|uninst|setup|install|update|upgrade|crash|helper|report|repair|remove|maint/i;
function findExe(tool, id) {
  const patterns = [...(extraToolPaths[id] || []), ...(tool.search || []), ...(tool.paths || [])];
  const names = toolProcesses(tool).map((p) => p.replace(/\.exe$/i, ""));
  for (const p of patterns) {
    const hits = globOne(p).filter((h) => !NOT_APP.test(path.basename(h)));
    if (!hits.length) continue;
    return hits.find((h) => names.some((n) => path.basename(h).toLowerCase().startsWith(n))) || hits.find((h) => names.some((n) => path.basename(h).toLowerCase().includes(n))) || hits[0];
  }
  if (id && registryHits[id] === undefined) registryHits[id] = null;
  return registryHits[id] || null;
}
let extraToolPaths = {};
const registryHits = {};
ipcMain.handle("set-tool-paths", (_e, paths) => { extraToolPaths = paths && typeof paths === "object" ? paths : {}; log(`set-tool-paths: ${JSON.stringify(extraToolPaths)}`); return true; });

function discoverViaWindows(tool, id) {
  const names = toolProcesses(tool).map((p) => p.replace(/\.exe$/i, ""));
  const ps = `$ErrorActionPreference='SilentlyContinue'; $names=@(${names.map((n) => `'${n.replace(/'/g, "''")}'`).join(",")});
$found=@()
foreach ($k in @('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')) {
  Get-ItemProperty $k | ForEach-Object { $dn=[string]$_.DisplayName; foreach ($n in $names) { if ($dn -and $dn.ToLower().Contains($n)) {
    if ($_.DisplayIcon) { $found += ($_.DisplayIcon -split ',')[0].Trim('"') }
    if ($_.InstallLocation) { Get-ChildItem -Path $_.InstallLocation -Filter *.exe -Recurse -Depth 2 | ForEach-Object { $found += $_.FullName } } } } } }
foreach ($d in @("$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs","$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs","$env:PUBLIC\\Desktop","$env:USERPROFILE\\Desktop")) {
  Get-ChildItem -Path $d -Filter *.lnk -Recurse | ForEach-Object { $b=$_.BaseName.ToLower(); foreach ($n in $names) { if ($b.Contains($n)) { $t=(New-Object -ComObject WScript.Shell).CreateShortcut($_.FullName).TargetPath; if ($t) { $found += $t } } } } }
$found | Where-Object { $_ -and $_.ToLower().EndsWith('.exe') -and (Test-Path $_) -and ($_.ToLower() -notmatch 'unins|setup|update|crash|helper|report') } | Select-Object -Unique`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 20000 }, (err, out) => {
    const hits = String(out || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const pick = hits.filter((h) => !NOT_APP.test(path.basename(h))).find((h) => names.some((n) => path.basename(h).toLowerCase().includes(n))) || null;
    log(`discover ${id}: ${err ? "erreur" : hits.length + " candidat(s)"} → ${pick || "aucun"}`);
    resolve(pick);
  }));
}
async function discoverAll() {
  if (process.platform !== "win32") return;
  for (const [id, t] of Object.entries(config.tools || {})) {
    if (!findExe(t, id)) registryHits[id] = await discoverViaWindows(t, id);
  }
}
function toolProcesses(tool) { return (tool.processes || [tool.process]).filter(Boolean).map((p) => p.toLowerCase()); }

ipcMain.handle("tools-running", () => new Promise((resolve) => {
  if (process.platform !== "win32") return resolve([]);
  execFile("tasklist", ["/fo", "csv", "/nh"], { windowsHide: true }, (err, out) => {
    if (err) return resolve([]);
    const list = out.toLowerCase();
    resolve(Object.entries(config.tools || {}).filter(([, t]) => toolProcesses(t).some((p) => list.includes(`"${p}`))).map(([id]) => id));
  });
}));

ipcMain.handle("tools-installed", async () => {
  await discoverAll();
  const out = {};
  for (const [id, t] of Object.entries(config.tools || {})) { const exe = findExe(t, id); out[id] = { installed: !!exe, path: exe, autoLaunch: config.autoLaunchTools !== false && t.autoLaunch !== false }; }
  log(`tools-installed: ${JSON.stringify(out)}`);
  return out;
});

async function focusToolWindows(id, tool, exe) {
  const wasOnTop = win.isAlwaysOnTop();
  if (wasOnTop) win.setAlwaysOnTop(false);
  const res = await bringToFront(exe, toolProcesses(tool));
  if (locked) [800, 2500].forEach((ms) => setTimeout(hideTaskbar, ms));
  return res;
}

ipcMain.handle("launch-tool", async (_e, id) => {
  const tool = (config.tools || {})[id];
  if (!tool) return { ok: false, reason: "Outil inconnu" };
  let exe = findExe(tool, id);
  if (!exe) { registryHits[id] = await discoverViaWindows(tool, id); exe = registryHits[id]; }
  if (!exe) { log(`launch-tool ${id}: introuvable`); return { ok: false, reason: `${tool.label || id} n'a pas été trouvé sur ce poste` }; }
  log(`launch-tool ${id}: ${exe}`);
  const err = await shell.openPath(exe);
  if (err) return { ok: false, reason: err };
  focusToolWindows(id, tool, exe);
  return { ok: true, path: exe };
});

ipcMain.handle("focus-tool", async (_e, id) => {
  const tool = (config.tools || {})[id];
  const exe = tool && findExe(tool, id);
  if (!exe) return false;
  const res = await focusToolWindows(id, tool, exe);
  if (res === "ok") return true;
  log(`focus-tool ${id}: ${res} → relance du programme`);
  const err = await shell.openPath(exe);
  if (!err) focusToolWindows(id, tool, exe);
  return !err;
});

const KEYBOARDS = [["00000c0c", "Français (Canada)"], ["00011009", "Canadien multilingue (CSA)"], ["00000409", "Anglais (États-Unis)"], ["0000040c", "Français (France)"], ["00001009", "Anglais (Canada)"]];
let initialKlid = null;
function hwnd() { try { const b = win.getNativeWindowHandle(); return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0)); } catch (e) { return "0"; } }
function currentKlid() {
  const ps = `$ErrorActionPreference='SilentlyContinue'; $l=Get-WinUserLanguageList; if ($l -and $l[0].InputMethodTips.Count -gt 0) { ($l[0].InputMethodTips[0] -split ':')[1] }`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 8000 }, (err, out) => {
    const k = String(out || "").trim().toLowerCase();
    resolve(!err && /^[0-9a-f]{8}$/.test(k) ? k : null);
  }));
}
function setKlid(klid) {
  if (!/^[0-9a-f]{8}$/i.test(klid)) return Promise.resolve(false);
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class K2 { [DllImport("user32.dll")] public static extern IntPtr LoadKeyboardLayout(string k, uint f); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }
'@; $hkl=[K2]::LoadKeyboardLayout('${klid}', 1); if ($hkl -eq [IntPtr]::Zero) { 'fail' } else { [K2]::PostMessage([IntPtr]${hwnd()}, 0x50, [IntPtr]::Zero, $hkl) | Out-Null; 'ok' }`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 8000 }, (err, out) => { const ok = !err && /ok/.test(String(out)); log(`clavier ${klid}: ${ok ? "ok" : "échec"}`); resolve(ok); }));
}
ipcMain.handle("keyboard-layouts", async () => {
  if (process.platform !== "win32") return { layouts: [], current: null };
  if (initialKlid === null) initialKlid = (await currentKlid()) || "";
  return { layouts: KEYBOARDS.map(([id, label]) => ({ id, label })), current: initialKlid || null };
});
ipcMain.handle("set-keyboard", async (_e, klid) => {
  if (process.platform !== "win32") return false;
  if (initialKlid === null) initialKlid = (await currentKlid()) || "";
  const ok = await setKlid(String(klid));
  if (ok) setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.focus(); }, 100);
  return ok;
});
const VOL_KEYS = { up: 0xaf, down: 0xae, mute: 0xad };
ipcMain.handle("volume", async (_e, action) => {
  const vk = VOL_KEYS[String(action)];
  if (process.platform !== "win32" || !vk) return false;
  const times = action === "mute" ? 1 : 5;
  const ps = `Add-Type @'
using System; using System.Runtime.InteropServices;
public class V { [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, UIntPtr x); }
'@; for ($i=0; $i -lt ${times}; $i++) { [V]::keybd_event(${vk}, 0, 1, [UIntPtr]::Zero); [V]::keybd_event(${vk}, 0, 3, [UIntPtr]::Zero); Start-Sleep -Milliseconds 15 }; 'ok'`;
  return new Promise((resolve) => execFile(PS_EXE, ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 8000 }, (err, out) => { const ok = !err && /ok/.test(String(out)); log(`volume ${action}: ${ok ? "ok" : "échec"}`); resolve(ok); }));
});
function restoreKeyboard() { if (initialKlid) { const k = initialKlid; initialKlid = null; setKlid(k); } }

ipcMain.handle("machine-info", () => ({ hostname: os.hostname(), user: (os.userInfo().username || ""), app_version: app.getVersion(), os: `${os.type()} ${os.release()}` }));

ipcMain.handle("quit-app", () => { log("quit-app demandé après remise"); examState.active = false; restoreKeyboard(); locked = false; lockTools = []; globalShortcut.unregisterAll(); stopKeyHook(); setTimeout(() => app.quit(), 200); return true; });

function setupAutoUpdate() {
  if (!app.isPackaged || config.autoUpdate !== true) return log("mise à jour automatique désactivée (distribution par GPO)");
  let autoUpdater;
  try { ({ autoUpdater } = require("electron-updater")); } catch (e) { return log("electron-updater absent"); }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m) => log(`maj: ${m}`), warn: (m) => log(`maj: ${m}`), error: (m) => log(`maj erreur: ${m}`), debug: () => {} };
  autoUpdater.on("update-downloaded", (info) => log(`maj ${info.version} téléchargée : elle sera installée à la fermeture de l'application`));
  setTimeout(() => autoUpdater.checkForUpdates().catch((e) => log(`maj indisponible: ${e.message}`)), 15000);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    try { if (config.accessibility !== false) app.setAccessibilitySupportEnabled(true); log(`accessibilité (Lexibar/WordQ) : ${app.isAccessibilitySupportEnabled() ? "activée" : "inactive"} ; UIA : ${config.uia === true ? "forcé" : config.uia === false ? "désactivé" : "défaut Chromium"} ; exe : ${path.basename(process.execPath)}`); } catch (e) { log(`accessibilité: ${e.message}`); }
    createWindow(); setupAutoUpdate();
    const { powerMonitor } = require("electron");
    const back = (ev) => { if (locked) { log(`${ev} → retour à l'examen`); setTimeout(() => reclaimFocus(ev), 200); setTimeout(reassertKiosk, 1200); } };
    powerMonitor.on("unlock-screen", () => back("unlock-screen"));
    powerMonitor.on("resume", () => back("resume"));
    powerMonitor.on("user-did-become-active", () => { if (locked && win && !win.isDestroyed() && !win.isFullScreen()) reassertKiosk(); });
    powerMonitor.on("shutdown", () => { autoSubmit("shutdown"); });
    try { powerMonitor.on("session-end", (ev) => { log(`session-end: ${(ev && ev.reasons || []).join(",")}`); autoSubmit("session-end"); }); } catch (e) { /* ancien Electron */ }
  });
  let quitReady = false;
  app.on("before-quit", (e) => {
    if (quitReady || !examState.active) return;
    e.preventDefault();
    autoSubmit("before-quit").finally(() => { quitReady = true; examState.active = false; app.quit(); });
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => { globalShortcut.unregisterAll(); stopKeyHook(); });
}
