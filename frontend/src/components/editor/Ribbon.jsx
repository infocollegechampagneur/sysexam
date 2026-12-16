import { useRef, useState } from "react";
import { Bold, Italic, Underline, Strikethrough, Subscript as SubIcon, Superscript as SupIcon, Baseline, Highlighter, Eraser, Heading2, List, ListOrdered, IndentDecrease, IndentIncrease, AlignLeft, AlignCenter, AlignRight, AlignJustify, Undo2, Redo2, Table as TableIcon, Minus, Rows3, Columns3, Trash2 } from "lucide-react";
import { Btn, Group, Sel, ColorBtn } from "./ToolbarBits";
import { TEXT_COLORS, HIGHLIGHTS, LINE_HEIGHTS } from "./extensions";

const TABS = [["accueil", "Accueil"], ["insertion", "Insertion"]];

export const Ribbon = ({ editor, font, setFont, fonts, sizes, testId, right, zoomCtl }) => {
  const [tab, setTab] = useState("accueil");
  const c = () => editor.chain().focus();
  const saved = useRef(null);
  const remember = () => { const { from, to, empty } = editor.state.selection; saved.current = empty ? null : { from, to }; };
  const withSel = (fn) => {
    const cur = editor.state.selection;
    const range = !cur.empty ? { from: cur.from, to: cur.to } : saved.current;
    if (!range) return false;
    fn(editor.chain().focus().setTextSelection(range));
    return true;
  };
  const curFont = editor.getAttributes("textStyle").fontFamily || font.family;
  const curSize = parseInt(editor.getAttributes("textStyle").fontSize, 10) || font.size;
  const applyFont = (family) => { if (!withSel((ch) => ch.setFontFamily(family).run())) setFont({ family }); };
  const applySize = (size) => { if (!withSel((ch) => ch.setFontSize(`${size}pt`).run())) setFont({ size: Number(size) }); };
  const inTable = editor.isActive("table");
  return (
    <div className="border-b border-slate-200 bg-slate-50" data-testid={`${testId}-ribbon`}>
      <div className="flex items-end gap-1 px-2 pt-1">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" onMouseDown={(e) => { e.preventDefault(); setTab(id); }} data-testid={`${testId}-tab-${id}`}
            className={`rounded-t-md px-3 py-1 text-xs font-medium transition-colors ${tab === id ? "bg-white text-blue-900 shadow-[0_-1px_0_#cbd5e1,1px_0_0_#cbd5e1,-1px_0_0_#cbd5e1]" : "text-slate-500 hover:text-slate-800"}`}>{label}</button>
        ))}
        <div className="ml-auto flex items-center gap-3 pb-1">{zoomCtl}{right}</div>
      </div>
      <div className="flex flex-wrap items-center gap-0.5 bg-white px-2 py-1">
        {tab === "accueil" ? (
          <>
            <Group title="Police">
              <Sel label="Police" onFocus={remember} testId={`${testId}-font-family`} value={curFont} onChange={applyFont} width="8.5rem" options={fonts.map((f) => [f, f, { fontFamily: f }])} />
              <Sel label="Taille du texte" onFocus={remember} testId={`${testId}-font-size`} value={curSize} onChange={applySize} options={sizes.map((n) => [n, `${n}`])} />
              <Btn label="Gras" active={editor.isActive("bold")} onClick={() => c().toggleBold().run()}><Bold className="h-4 w-4" /></Btn>
              <Btn label="Italique" active={editor.isActive("italic")} onClick={() => c().toggleItalic().run()}><Italic className="h-4 w-4" /></Btn>
              <Btn label="Souligne" active={editor.isActive("underline")} onClick={() => c().toggleUnderline().run()}><Underline className="h-4 w-4" /></Btn>
              <Btn label="Barre" active={editor.isActive("strike")} onClick={() => c().toggleStrike().run()}><Strikethrough className="h-4 w-4" /></Btn>
              <Btn label="Indice" active={editor.isActive("subscript")} onClick={() => c().unsetSuperscript().toggleSubscript().run()}><SubIcon className="h-4 w-4" /></Btn>
              <Btn label="Exposant" active={editor.isActive("superscript")} onClick={() => c().unsetSubscript().toggleSuperscript().run()}><SupIcon className="h-4 w-4" /></Btn>
              <ColorBtn label="Couleur du texte" testId={`${testId}-color`} icon={<Baseline className="h-3.5 w-3.5" />} color={editor.getAttributes("textStyle").color} colors={TEXT_COLORS} onPick={(col) => c().setColor(col).run()} onClear={() => c().unsetColor().run()} />
              <ColorBtn label="Surligner" testId={`${testId}-highlight`} icon={<Highlighter className="h-3.5 w-3.5" />} color={editor.getAttributes("highlight").color || "#fef08a"} colors={HIGHLIGHTS} onPick={(col) => c().setHighlight({ color: col }).run()} onClear={() => c().unsetHighlight().run()} />
              <Btn label="Effacer la mise en forme" onClick={() => c().unsetAllMarks().clearNodes().run()}><Eraser className="h-4 w-4" /></Btn>
            </Group>
            <Group title="Paragraphe">
              <Btn label="Liste" active={editor.isActive("bulletList")} onClick={() => c().toggleBulletList().run()}><List className="h-4 w-4" /></Btn>
              <Btn label="Liste numerotee" active={editor.isActive("orderedList")} onClick={() => c().toggleOrderedList().run()}><ListOrdered className="h-4 w-4" /></Btn>
              <Btn label="Diminuer le retrait" onClick={() => (editor.can().liftListItem("listItem") ? c().liftListItem("listItem").run() : c().outdent().run())}><IndentDecrease className="h-4 w-4" /></Btn>
              <Btn label="Augmenter le retrait" onClick={() => (editor.can().sinkListItem("listItem") ? c().sinkListItem("listItem").run() : c().indent().run())}><IndentIncrease className="h-4 w-4" /></Btn>
              <Btn label="Aligner a gauche" active={editor.isActive({ textAlign: "left" })} onClick={() => c().setTextAlign("left").run()}><AlignLeft className="h-4 w-4" /></Btn>
              <Btn label="Centrer" active={editor.isActive({ textAlign: "center" })} onClick={() => c().setTextAlign("center").run()}><AlignCenter className="h-4 w-4" /></Btn>
              <Btn label="Aligner a droite" active={editor.isActive({ textAlign: "right" })} onClick={() => c().setTextAlign("right").run()}><AlignRight className="h-4 w-4" /></Btn>
              <Btn label="Justifier" active={editor.isActive({ textAlign: "justify" })} onClick={() => c().setTextAlign("justify").run()}><AlignJustify className="h-4 w-4" /></Btn>
              <Sel label="Interligne" testId={`${testId}-line-height`} value={editor.getAttributes("paragraph").lineHeight || editor.getAttributes("heading").lineHeight || ""} onChange={(v) => (v ? c().setParagraphLineHeight(v).run() : c().unsetParagraphLineHeight().run())} options={[["", "Interligne"], ...LINE_HEIGHTS]} />
            </Group>
            <Group title="Edition">
              <Btn label="Annuler" onClick={() => c().undo().run()}><Undo2 className="h-4 w-4" /></Btn>
              <Btn label="Retablir" onClick={() => c().redo().run()}><Redo2 className="h-4 w-4" /></Btn>
            </Group>
          </>
        ) : (
          <>
            <Group title="Tableau">
              <Btn label="Inserer un tableau" onClick={() => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon className="h-4 w-4" /><span className="ml-1 text-xs">Tableau 3×3</span></Btn>
              <Btn label="Ajouter une ligne" disabled={!inTable} onClick={() => c().addRowAfter().run()}><Rows3 className="h-4 w-4" /><span className="ml-1 text-xs">+ ligne</span></Btn>
              <Btn label="Ajouter une colonne" disabled={!inTable} onClick={() => c().addColumnAfter().run()}><Columns3 className="h-4 w-4" /><span className="ml-1 text-xs">+ colonne</span></Btn>
              <Btn label="Supprimer la ligne" disabled={!inTable} onClick={() => c().deleteRow().run()}><Rows3 className="h-4 w-4" /><span className="ml-1 text-xs">− ligne</span></Btn>
              <Btn label="Supprimer la colonne" disabled={!inTable} onClick={() => c().deleteColumn().run()}><Columns3 className="h-4 w-4" /><span className="ml-1 text-xs">− colonne</span></Btn>
              <Btn label="Supprimer le tableau" disabled={!inTable} onClick={() => c().deleteTable().run()}><Trash2 className="h-4 w-4" /></Btn>
            </Group>
            <Group title="Autres">
              <Btn label="Titre" active={editor.isActive("heading", { level: 2 })} onClick={() => c().toggleHeading({ level: 2 }).run()}><Heading2 className="h-4 w-4" /><span className="ml-1 text-xs">Titre</span></Btn>
              <Btn label="Ligne horizontale" onClick={() => c().setHorizontalRule().run()}><Minus className="h-4 w-4" /><span className="ml-1 text-xs">Ligne</span></Btn>
            </Group>
          </>
        )}
      </div>
    </div>
  );
};
