import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";
import Highlight from "@tiptap/extension-highlight";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import { Table, TableRow, TableCell, TableHeader } from "@tiptap/extension-table";

export const Indent = Extension.create({
  name: "indent",
  addGlobalAttributes() {
    return [{
      types: ["paragraph", "heading"],
      attributes: {
        indent: {
          default: 0,
          parseHTML: (el) => Math.min(8, Math.round(parseFloat(el.style.marginLeft || "0") / 2)) || 0,
          renderHTML: (attrs) => (attrs.indent ? { style: `margin-left: ${attrs.indent * 2}em` } : {}),
        },
        lineHeight: {
          default: null,
          parseHTML: (el) => el.style.lineHeight || null,
          renderHTML: (attrs) => (attrs.lineHeight ? { style: `line-height: ${attrs.lineHeight}` } : {}),
        },
      },
    }];
  },
  addCommands() {
    const shift = (d) => () => ({ tr, state, dispatch }) => {
      const { from, to } = state.selection;
      let changed = false;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (!["paragraph", "heading"].includes(node.type.name)) return;
        const next = Math.max(0, Math.min(8, (node.attrs.indent || 0) + d));
        if (next !== node.attrs.indent) { changed = true; if (dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next }); }
      });
      return changed;
    };
    const setLH = (v) => () => ({ tr, state, dispatch }) => {
      const { from, to } = state.selection;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (["paragraph", "heading"].includes(node.type.name) && dispatch) tr.setNodeMarkup(pos, undefined, { ...node.attrs, lineHeight: v });
      });
      return true;
    };
    return { indent: shift(1), outdent: shift(-1), setParagraphLineHeight: (v) => setLH(v)(), unsetParagraphLineHeight: () => setLH(null)() };
  },
});

export const editorExtensions = () => [
  StarterKit,
  TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }),
  TextStyleKit.configure({ lineHeight: false }),
  Highlight.configure({ multicolor: true }),
  Subscript,
  Superscript,
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  Indent,
];

export const TEXT_COLORS = ["#0f172a", "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0891b2", "#2563eb", "#7c3aed", "#db2777", "#64748b", "#ffffff"];
export const HIGHLIGHTS = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa", "#e9d5ff", "#e2e8f0"];
export const LINE_HEIGHTS = [["1", "Simple"], ["1.15", "1,15"], ["1.5", "1,5"], ["2", "Double"]];
