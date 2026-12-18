import { Info, Globe, Monitor } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TOOLS } from "@/lib/tools";

const Row = ({ title, desc, checked, onChange, testId }) => (
  <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-blue-300">
    <span>
      <span className="block text-sm font-medium text-slate-900">{title}</span>
      <span className="mt-0.5 block text-xs text-slate-500">{desc}</span>
    </span>
    <Switch checked={checked} onCheckedChange={onChange} data-testid={testId} />
  </label>
);

export const SettingsPanel = ({ settings, onChange }) => {
  const set = (k, v) => onChange({ ...settings, [k]: v });
  const toggleTool = (id, on) => set("allowed_tools", on ? [...settings.allowed_tools, id] : settings.allowed_tools.filter((t) => t !== id));
  return (
    <div className="space-y-8" data-testid="settings-panel">
      <section>
        <h3 className="font-display text-lg font-semibold text-slate-900">Outils d'aide autorisés</h3>
        <p className="mt-1 text-sm text-slate-500">Seuls les outils activés seront proposés à l'élève pendant l'examen.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {TOOLS.map((t) => (
            <Row key={t.id} title={<span className="flex items-center gap-1.5">{t.kind === "web" ? <Globe className="h-3.5 w-3.5 text-blue-700" /> : <Monitor className="h-3.5 w-3.5 text-blue-700" />}{t.label}</span>}
              desc={t.desc} checked={settings.allowed_tools.includes(t.id)} onChange={(v) => toggleTool(t.id, v)} testId={`tool-toggle-${t.id}`} />
          ))}
        </div>
        {settings.allowed_tools.some((t) => ["antidote", "wordq", "lexibar"].includes(t)) && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="desktop-tools-notice">
            Antidote, WordQ et Lexibar corrigent le texte via le presse-papiers : le copier/coller est donc permis <strong>dans la zone de réponse</strong> (journalisé, non compté) et la sortie du plein écran n'est pas comptée. Le copier depuis l'énoncé reste bloqué. La détection de ces logiciels n'est possible que dans l'application Windows.
          </p>
        )}
      </section>
      <section>
        <h3 className="font-display text-lg font-semibold text-slate-900">Sécurité</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Row title="Plein écran obligatoire" desc="L'examen est masqué tant que l'élève n'est pas en plein écran." checked={settings.require_fullscreen} onChange={(v) => set("require_fullscreen", v)} testId="setting-require-fullscreen" />
          <Row title="Bloquer copier / coller" desc="Copier, couper, coller, glisser-déposer et clic droit désactivés." checked={settings.block_clipboard} onChange={(v) => set("block_clipboard", v)} testId="setting-block-clipboard" />
          {settings.block_clipboard && <Row title="Autoriser le copier-coller à l'intérieur de l'examen" desc="L'élève peut copier et coller un texte provenant de l'examen (énoncé, sa réponse). Tout collage d'un texte externe reste bloqué et signalé." checked={settings.clipboard_internal !== false} onChange={(v) => set("clipboard_internal", v)} testId="setting-clipboard-internal" />}
          <div className="flex items-start justify-between gap-4 rounded-lg border border-slate-200 p-3" data-testid="setting-auto-submit">
            <div>
              <p className="text-sm font-medium text-slate-800">Remise automatique si l'élève disparaît</p>
              <p className="text-xs text-slate-500">Ordinateur fermé, session Windows fermée ou application quittée sans « Remettre » : la copie est remise avec la dernière sauvegarde. L'application Windows remet immédiatement ; le serveur remet aussi après ce délai sans aucune activité (0 = jamais).</p>
            </div>
            <label className="flex shrink-0 items-center gap-1 text-sm"><input type="number" min={0} max={240} value={settings.auto_submit_minutes ?? 20} onChange={(e) => set("auto_submit_minutes", Math.max(0, parseInt(e.target.value || "0", 10)))} className="h-9 w-20 rounded-md border border-slate-300 px-2" data-testid="setting-auto-submit-minutes" /> min</label>
          </div>
          <Row title="Correcteur orthographique et grammatical" desc="Comme dans Word : les fautes sont soulignées (rouge = orthographe, bleu = grammaire) et un clic propose des corrections." checked={settings.browser_spellcheck} onChange={(v) => set("browser_spellcheck", v)} testId="setting-browser-spellcheck" />
          {settings.browser_spellcheck && (
            <label className="flex items-center justify-between gap-3 py-2 text-sm" data-testid="setting-spell-language-row">
              <span className="text-slate-700">Langue du correcteur</span>
              <select value={settings.spell_language || "fr-CA"} onChange={(e) => set("spell_language", e.target.value)} className="h-8 rounded-md border border-slate-300 bg-white px-2 text-sm" data-testid="setting-spell-language">
                <option value="fr-CA">Français</option>
                <option value="en-CA">Anglais</option>
                <option value="auto">Détection automatique</option>
              </select>
            </label>
          )}
          <Row title="Application Windows obligatoire" desc="Les élèves doivent utiliser l'application MonExamEnLigne pour Windows (mode kiosque, captures d'écran bloquées). Le site web sera refusé." checked={!!settings.require_desktop} onChange={(v) => set("require_desktop", v)} testId="setting-require-desktop" />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white p-4" data-testid="exit-code-panel">
          <span className="text-sm text-slate-700">Code de sortie d'urgence (application Windows, <kbd className="rounded bg-slate-100 px-1 text-xs">Ctrl+Alt+Maj+U</kbd>) :</span>
          <span className="font-mono text-lg font-bold tracking-[0.3em] text-blue-900" data-testid="exit-code-value">{settings.exit_code || "généré à l'enregistrement"}</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => set("exit_code", String(Math.floor(100000 + Math.random() * 900000)))} data-testid="exit-code-regenerate-btn">Nouveau code</Button>
          <span className="w-full text-xs text-slate-500">Ne le donnez pas aux élèves. Chaque utilisation est notée dans l'historique.</span>
        </div>
        <div className="mt-4 rounded-xl border-2 border-rose-200 bg-rose-50/50 p-5" data-testid="violations-settings">
          <p className="font-semibold text-slate-900">Signalements et blocage</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Label htmlFor="maxv" className="text-sm">Nombre de signalements permis</Label>
            <Input id="maxv" type="number" min={1} max={50} value={settings.max_violations} onChange={(e) => set("max_violations", Math.max(1, Number(e.target.value)))} className="w-24 bg-white" data-testid="setting-max-violations" />
          </div>
          <label className="mt-4 flex cursor-pointer items-center justify-between gap-4">
            <span className="text-sm text-slate-700">Bloquer l'examen au seuil, jusqu'à ce que l'enseignant le débloque</span>
            <Switch checked={settings.lock_on_max} onCheckedChange={(v) => set("lock_on_max", v)} data-testid="setting-lock-on-max" />
          </label>
          <p className="mt-3 rounded-md bg-white px-3 py-2 text-sm text-rose-800" data-testid="violations-rule-preview">
            {settings.lock_on_max
              ? `À ${settings.max_violations} signalement(s), l'examen de l'élève est bloqué. Vous recevez une alerte, consultez son historique (onglet quitté, copier-coller, plein écran…) et décidez de le débloquer.`
              : `Les signalements sont enregistrés dans l'historique de l'élève, mais l'examen n'est jamais bloqué.`}
          </p>
        </div>
      </section>
      <section>
        <h3 className="font-display text-lg font-semibold text-slate-900">Correction et affichage des questions</h3>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Row title="Barème partiel (choix multiples à plusieurs réponses)" desc="Points × (bonnes cochées − mauvaises cochées) ÷ nombre de bonnes réponses, minimum 0. Désactivé : tout ou rien." checked={!!settings.partial_credit} onChange={(v) => set("partial_credit", v)} testId="setting-partial-credit" />
          <Row title="Mélanger les choix de réponse" desc="Chaque élève voit les choix des questions à choix multiple dans un ordre différent." checked={!!settings.shuffle_options} onChange={(v) => set("shuffle_options", v)} testId="setting-shuffle-options" />
          <Row title="Bouton « J'ai besoin d'aide »" desc="L'élève peut vous envoyer une alerte (cloche, Teams/courriel) pour que vous veniez le voir." checked={settings.help_button !== false} onChange={(v) => set("help_button", v)} testId="setting-help-button" />
          <Row title="Bouton « Lire » dans les PDF" desc="L'élève peut faire lire à voix haute le texte qu'il sélectionne dans le document PDF (voix de Windows). La sélection de texte pour WordQ / Lexibar reste toujours possible." checked={settings.pdf_read_aloud !== false} onChange={(v) => set("pdf_read_aloud", v)} testId="setting-pdf-read-aloud" />
        </div>
      </section>
      <div className="flex gap-3 rounded-r-lg border-l-4 border-amber-500 bg-amber-50 p-4 text-sm text-amber-900" data-testid="settings-limits-note">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Un site web ne peut pas couper Internet ni fermer les autres logiciels de l'ordinateur. MonExamEnLigne bloque le presse-papier, impose le plein écran et <strong>détecte et consigne chaque sortie</strong> de la fenêtre. Les logiciels permis (Antidote, WordQ, Lexibar) ne comptent pas comme infraction. Pour un blocage total du poste, combinez avec Safe Exam Browser ou la gestion des postes de l'école.
        </p>
      </div>
    </div>
  );
};
