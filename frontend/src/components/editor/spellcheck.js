import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const spellKey = new PluginKey("spellcheck");

// Texte brut du document + table offset-texte → position ProseMirror.
function flatten(doc) {
  let text = "";
  const map = [];
  doc.descendants((node, pos) => {
    if (node.isText) { for (let i = 0; i < node.text.length; i++) map.push(pos + i); text += node.text; }
    else if (node.isBlock && text.length && !text.endsWith("\n")) { map.push(pos); text += "\n"; }
    return true;
  });
  map.push(doc.content.size);
  return { text, map };
}

async function check(text, language, sessionToken) {
  const r = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/spell/check`, {
    method: "POST", credentials: "include",
    headers: { "Content-Type": "application/json", ...(sessionToken ? { "X-Session-Token": sessionToken } : {}) },
    body: JSON.stringify({ text, language }),
  });
  if (!r.ok) throw new Error("spell");
  return (await r.json()).matches;
}

export const SpellCheck = Extension.create({
  name: "spellcheck",
  addOptions() { return { language: "fr-CA", sessionToken: null, onMatches: null }; },
  addProseMirrorPlugins() {
    const opts = this.options;
    let timer = null;
    let seq = 0;
    let view = null;
    const run = () => {
      if (!view) return;
      const { text, map } = flatten(view.state.doc);
      const mine = ++seq;
      if (!text.trim()) { view.dispatch(view.state.tr.setMeta(spellKey, { matches: [], map, text })); return; }
      check(text, opts.language, opts.sessionToken).then((matches) => {
        if (mine !== seq || !view) return;
        view.dispatch(view.state.tr.setMeta(spellKey, { matches, map, text }));
      }).catch(() => {});
    };
    const schedule = (ms = 1200) => { clearTimeout(timer); timer = setTimeout(run, ms); };
    return [new Plugin({
      key: spellKey,
      state: {
        init: () => ({ decos: DecorationSet.empty, matches: [], ignored: new Set() }),
        apply(tr, prev, _old, state) {
          const meta = tr.getMeta(spellKey);
          if (meta?.ignore) {
            const ignored = new Set(prev.ignored); ignored.add(meta.ignore);
            return build(state.doc, prev.matches, ignored);
          }
          if (meta?.matches) return build(state.doc, meta.matches.map((m) => ({ ...m, from: meta.map[m.offset], to: meta.map[m.offset + m.length - 1] + 1, word: meta.text.slice(m.offset, m.offset + m.length) })), prev.ignored);
          if (tr.docChanged) return { ...prev, decos: prev.decos.map(tr.mapping, tr.doc), matches: prev.matches.map((m) => ({ ...m, from: tr.mapping.map(m.from), to: tr.mapping.map(m.to) })) };
          return prev;
        },
      },
      props: { decorations(state) { return spellKey.getState(state).decos; } },
      view(v) {
        view = v; schedule(400);
        return {
          update(_v, prevState) { if (!v.state.doc.eq(prevState.doc)) schedule(); if (opts.onMatches) opts.onMatches(spellKey.getState(v.state).matches); },
          destroy() { clearTimeout(timer); view = null; },
        };
      },
    })];
  },
});

function build(doc, matches, ignored) {
  const kept = matches.filter((m) => m.from !== undefined && m.to > m.from && m.to <= doc.content.size && !ignored.has(m.word.toLowerCase()));
  const decos = kept.map((m, i) => Decoration.inline(m.from, m.to, { class: m.kind === "spelling" ? "sp-miss" : "sp-gram", "data-sp": String(i) }));
  return { decos: DecorationSet.create(doc, decos), matches: kept, ignored };
}

export function matchAt(state, pos) {
  return spellKey.getState(state)?.matches.find((m) => pos >= m.from && pos <= m.to) || null;
}
