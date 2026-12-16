import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import { SpellCheck, BookOpen, BookMarked } from "lucide-react";
import { Ribbon } from "@/components/editor/Ribbon";
import { ZoomCtl, useStoredZoom } from "@/components/student/ZoomCtl";
import { editorExtensions } from "@/components/editor/extensions";
import { SpellCheck as SpellCheckExt } from "@/components/editor/spellcheck";
import { SpellPopover } from "@/components/editor/SpellPopover";
import { toast } from "sonner";
import { stripHtml } from "@/lib/tools";
import { antidoteApiAvailable, launchAntidoteCorrector, launchAntidoteTool } from "@/lib/antidote";

export const FONTS = ["Verdana", "Arial", "Calibri", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Comic Sans MS"];
export const SIZES = [10, 11, 12, 14, 16, 18, 20, 24, 28, 36];
const FONT_KEY = "monexam_editor_font";
export const loadFont = () => { try { const v = JSON.parse(localStorage.getItem(FONT_KEY) || "{}"); return { family: FONTS.includes(v.family) ? v.family : "Verdana", size: SIZES.includes(v.size) ? v.size : 14 }; } catch { return { family: "Verdana", size: 14 }; } };

export const RichEditor = ({ value, onChange, spellcheck = false, spellLanguage = "fr-CA", testId = "rich-editor", minHeight = 260, placeholder, allowPaste = false, antidote }) => {
  const [font, setFontS] = useState(loadFont);
  const [zoom, setZoom] = useStoredZoom("editor");
  const setFont = (patch) => setFontS((f) => { const n = { ...f, ...patch }; localStorage.setItem(FONT_KEY, JSON.stringify(n)); return n; });
  const editor = useEditor({
    extensions: [...editorExtensions(), ...(spellcheck ? [SpellCheckExt.configure({ language: spellLanguage, sessionToken: sessionStorage.getItem("exam_token") })] : [])],
    shouldRerenderOnTransaction: true,
    content: value || "",
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: { spellcheck: "false", "data-testid": testId, "aria-label": placeholder || "Zone de rédaction" },
      handlePaste: () => !allowPaste,
      handleDrop: () => true,
    },
  }, [allowPaste, spellcheck, spellLanguage]);
  if (!editor) return null;
  const c = () => editor.chain().focus();
  const correct = async () => {
    const text = stripHtml(editor.getHTML()).trim();
    if (!text) return toast.info("Écrivez d'abord votre texte, puis cliquez sur « Corriger avec Antidote ».");
    antidote.onCorrect?.(text);
    if (antidoteApiAvailable()) {
      try {
        await launchAntidoteCorrector(editor, "Réponse d'examen", () => toast.success("Corrections Antidote appliquées dans votre réponse."));
        return toast.success("Le correcteur Antidote s'ouvre avec votre texte. Les corrections seront appliquées directement ici.", { duration: 8000 });
      } catch (e) {
        toast.error("Antidote (Connectix) n'a pas répondu sur ce poste. Utilisez Ctrl+C+C sur le texte sélectionné.", { duration: 8000 });
      }
    }
    editor.chain().focus().selectAll().run();
    toast.success("Texte sélectionné. Appuyez maintenant deux fois rapidement sur Ctrl+C (Ctrl+C+C) : le correcteur Antidote s'ouvre avec votre texte. Une fois la correction terminée, fermez le correcteur : le texte corrigé est remis ici.", { duration: 14000 });
  };
  const antidoteTool = async (kind) => {
    const { from, to } = editor.state.selection;
    const sel = editor.state.doc.textBetween(from, to, " ").trim();
    antidote.onTool?.(kind, sel);
    try {
      await launchAntidoteTool(editor, kind);
      toast.success(`${kind === "guides" ? "Guides" : "Dictionnaires"} Antidote ouverts${sel ? ` sur « ${sel.slice(0, 40)} »` : ""}.`);
    } catch (e) {
      toast.error("Antidote (Connectix) n'a pas répondu sur ce poste.");
    }
  };
  return (
    <div data-answer-zone="" className="overflow-hidden rounded-lg border border-slate-300 bg-white" style={{ "--editor-min": `${minHeight}px` }}>
      <Ribbon editor={editor} font={font} setFont={setFont} fonts={FONTS} sizes={SIZES} testId={testId} zoomCtl={<ZoomCtl zoom={zoom} setZoom={setZoom} testId={`${testId}-zoom`} />} right={antidote && (
        <div className="flex items-center gap-1">
          {antidoteApiAvailable() && (
            <>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); antidoteTool("dictionnaires"); }} title="Ouvrir les dictionnaires Antidote sur le mot sélectionné"
                className="flex h-7 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-50" data-testid={`${testId}-antidote-dict-btn`}>
                <BookOpen className="h-3.5 w-3.5" />Dictionnaires
              </button>
              <button type="button" onMouseDown={(e) => { e.preventDefault(); antidoteTool("guides"); }} title="Ouvrir les guides Antidote sur le mot sélectionné"
                className="flex h-7 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-50" data-testid={`${testId}-antidote-guide-btn`}>
                <BookMarked className="h-3.5 w-3.5" />Guides
              </button>
            </>
          )}
          <button type="button" onMouseDown={(e) => { e.preventDefault(); correct(); }} title="Corriger le texte de la réponse avec Antidote"
            className="flex h-7 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100" data-testid={`${testId}-antidote-btn`}>
            <SpellCheck className="h-3.5 w-3.5" />Corriger avec Antidote
          </button>
        </div>
      )} />
      <div className="relative">
        <EditorContent editor={editor} style={{ fontFamily: `"${font.family}", sans-serif`, fontSize: `${font.size}pt`, zoom }} data-testid={`${testId}-content`} />
        {spellcheck && <SpellPopover editor={editor} />}
      </div>
    </div>
  );
};
