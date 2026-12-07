import { useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { Bold, Italic, Underline, Heading2, List, ListOrdered, Undo2, Redo2, SpellCheck, BookOpen, BookMarked, AlignLeft, AlignCenter, AlignRight, AlignJustify } from "lucide-react";
import { toast } from "sonner";
import { stripHtml } from "@/lib/tools";
import { antidoteApiAvailable, launchAntidoteCorrector, launchAntidoteTool } from "@/lib/antidote";

const Btn = ({ onClick, active, children, label }) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    data-testid={`editor-btn-${label.toLowerCase().replace(/\s+/g, "-")}`}
    onMouseDown={(e) => { e.preventDefault(); onClick(); }}
    className={`grid h-8 w-8 place-items-center rounded-md transition-colors ${active ? "bg-blue-100 text-blue-900" : "text-slate-600 hover:bg-slate-100"}`}
  >
    {children}
  </button>
);

export const FONTS = ["Verdana", "Arial", "Calibri", "Tahoma", "Trebuchet MS", "Georgia", "Times New Roman", "Comic Sans MS"];
export const SIZES = [12, 14, 16, 18, 20, 24, 28];
const FONT_KEY = "monexam_editor_font";
export const loadFont = () => { try { const v = JSON.parse(localStorage.getItem(FONT_KEY) || "{}"); return { family: FONTS.includes(v.family) ? v.family : "Verdana", size: SIZES.includes(v.size) ? v.size : 14 }; } catch { return { family: "Verdana", size: 14 }; } };

export const RichEditor = ({ value, onChange, spellcheck = false, testId = "rich-editor", minHeight = 260, placeholder, allowPaste = false, antidote }) => {
  const [font, setFontS] = useState(loadFont);
  const setFont = (patch) => setFontS((f) => { const n = { ...f, ...patch }; localStorage.setItem(FONT_KEY, JSON.stringify(n)); return n; });
  const editor = useEditor({
    extensions: [StarterKit, TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] })],
    content: value || "",
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
    editorProps: {
      attributes: { spellcheck: String(!!spellcheck), "data-testid": testId, "aria-label": placeholder || "Zone de rédaction" },
      handlePaste: () => !allowPaste,
      handleDrop: () => true,
    },
  }, [allowPaste]);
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
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 bg-slate-50 px-2 py-1">
        <Btn label="Gras" active={editor.isActive("bold")} onClick={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></Btn>
        <Btn label="Italique" active={editor.isActive("italic")} onClick={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></Btn>
        <Btn label="Souligne" active={editor.isActive("underline")} onClick={() => c().toggleUnderline().run()}><Underline className="h-4 w-4" /></Btn>
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <Btn label="Titre" active={editor.isActive("heading", { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /></Btn>
        <Btn label="Liste" active={editor.isActive("bulletList")} onClick={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></Btn>
        <Btn label="Liste numerotee" active={editor.isActive("orderedList")} onClick={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Btn>
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <Btn label="Annuler" onClick={() => c().undo().run()}><Undo2 className="h-4 w-4" /></Btn>
        <Btn label="Retablir" onClick={() => c().redo().run()}><Redo2 className="h-4 w-4" /></Btn>
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <Btn label="Aligner a gauche" active={editor.isActive({ textAlign: "left" })} onClick={() => c().setTextAlign("left").run()}><AlignLeft className="h-4 w-4" /></Btn>
        <Btn label="Centrer" active={editor.isActive({ textAlign: "center" })} onClick={() => c().setTextAlign("center").run()}><AlignCenter className="h-4 w-4" /></Btn>
        <Btn label="Aligner a droite" active={editor.isActive({ textAlign: "right" })} onClick={() => c().setTextAlign("right").run()}><AlignRight className="h-4 w-4" /></Btn>
        <Btn label="Justifier" active={editor.isActive({ textAlign: "justify" })} onClick={() => c().setTextAlign("justify").run()}><AlignJustify className="h-4 w-4" /></Btn>
        <span className="mx-1 h-5 w-px bg-slate-300" />
        <select value={font.family} onChange={(e) => setFont({ family: e.target.value })} title="Police" aria-label="Police" className="h-8 rounded-md border border-slate-300 bg-white px-1.5 text-xs text-slate-700" data-testid={`${testId}-font-family`}>
          {FONTS.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
        </select>
        <select value={font.size} onChange={(e) => setFont({ size: Number(e.target.value) })} title="Taille du texte" aria-label="Taille du texte" className="h-8 rounded-md border border-slate-300 bg-white px-1.5 text-xs text-slate-700" data-testid={`${testId}-font-size`}>
          {SIZES.map((n) => <option key={n} value={n}>{n} pt</option>)}
        </select>
        {antidote && (
          <div className="ml-auto flex items-center gap-1">
            {antidoteApiAvailable() && (
              <>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); antidoteTool("dictionnaires"); }} title="Ouvrir les dictionnaires Antidote sur le mot sélectionné"
                  className="flex h-8 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-50" data-testid={`${testId}-antidote-dict-btn`}>
                  <BookOpen className="h-3.5 w-3.5" />Dictionnaires
                </button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); antidoteTool("guides"); }} title="Ouvrir les guides Antidote sur le mot sélectionné"
                  className="flex h-8 items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-50" data-testid={`${testId}-antidote-guide-btn`}>
                  <BookMarked className="h-3.5 w-3.5" />Guides
                </button>
              </>
            )}
            <button type="button" onMouseDown={(e) => { e.preventDefault(); correct(); }} title="Corriger le texte de la réponse avec Antidote"
              className="flex h-8 items-center gap-1.5 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-900 transition-colors hover:bg-emerald-100" data-testid={`${testId}-antidote-btn`}>
              <SpellCheck className="h-3.5 w-3.5" />Corriger avec Antidote
            </button>
          </div>
        )}
      </div>
      <EditorContent editor={editor} style={{ fontFamily: `"${font.family}", sans-serif`, fontSize: `${font.size}pt` }} data-testid={`${testId}-content`} />
    </div>
  );
};
