import { AgentConnectix, AgentTexteur } from "@druide-informatique/antidote-api-js/fr";

const blocksOf = (doc) => {
  const blocks = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) blocks.push({ pos, text: node.textBetween(0, node.content.size, undefined, "\n") });
  });
  return blocks;
};

const plainText = (doc) => blocksOf(doc).map((b) => b.text).join("\n");

const offsetToPos = (doc, offset) => {
  let start = 0;
  for (const b of blocksOf(doc)) {
    if (offset <= start + b.text.length) return b.pos + 1 + (offset - start);
    start += b.text.length + 1;
  }
  return doc.content.size - 1;
};

// Adaptateur générique : { key, alive(), text(), selection() -> {from,to} (offsets), replace(from,to,str), select(from,to), focus() }
class AgentTexteurGeneric extends AgentTexteur {
  constructor(adapter, title) {
    super();
    this.ad = adapter;
    this.title = title;
    this.onDone = null;
    this.onSession = null;
  }
  async configuration() {
    return { titreDocument: this.title, retourCharriot: "\n", permetRetourCharriot: false, permetEspaceInsecable: true, permetEspaceFine: false, remplaceSansSelection: true, filtreActif: "texte" };
  }
  async zonesDeTexteDisponibles() { return this.ad.alive(); }
  async zonesACorriger({ pourSelectionActive } = {}) {
    const text = this.ad.text();
    const { from, to } = this.ad.selection();
    const zone = { texte: text, idZone: "0", zoneEstEnFocus: true };
    if (from !== to) {
      zone.positionSelectionDebut = from;
      zone.positionSelectionFin = to;
    } else if (pourSelectionActive) {
      const left = text.slice(0, from).search(/[\p{L}\p{N}'’-]+$/u);
      const right = text.slice(from).match(/^[\p{L}\p{N}'’-]*/u)[0].length;
      zone.positionSelectionDebut = left === -1 ? from : left;
      zone.positionSelectionFin = from + right;
    }
    return [zone];
  }
  async peutCorriger({ contexte, positionDebut, positionFin }) {
    return this.ad.text().substring(positionDebut, positionFin) === contexte;
  }
  async corrigeDansTexteur({ nouvelleChaine, positionRemplacementDebut, positionRemplacementFin }) {
    this.ad.replace(positionRemplacementDebut, positionRemplacementFin, nouvelleChaine.replace(/\r?\n/g, " "));
    return true;
  }
  selectionneIntervalle({ positionDebut, positionFin }) { this.ad.select(positionDebut, positionFin); }
  retourneAuTexteur() { this.ad.focus(); this.onDone?.(); }
  metsFocusSurLeDocument() { this.ad.focus(); }
  sessionTerminee() { this.onDone?.(); this.onDone = null; this.onSession?.(); }
}

const tiptapAdapter = (editor) => {
  const posToOffset = (p) => { const doc = editor.state.doc; let off = 0; for (const b of blocksOf(doc)) { if (p <= b.pos + 1 + b.text.length) return off + Math.max(0, p - (b.pos + 1)); off += b.text.length + 1; } return plainText(doc).length; };
  return {
    key: editor,
    alive: () => !editor.isDestroyed,
    text: () => plainText(editor.state.doc),
    selection: () => { const { from, to } = editor.state.selection; return { from: posToOffset(from), to: posToOffset(to) }; },
    replace: (from, to, str) => { const doc = editor.state.doc; editor.view.dispatch(editor.state.tr.insertText(str, offsetToPos(doc, from), offsetToPos(doc, to))); },
    select: (from, to) => { const doc = editor.state.doc; editor.chain().setTextSelection({ from: offsetToPos(doc, from), to: offsetToPos(doc, to) }).scrollIntoView().run(); },
    focus: () => editor.commands.focus(),
  };
};

// Adaptateur pour un <textarea> (zones de texte PDF). getEl() renvoie l'élément courant ; onText(value) propage la valeur à l'état React.
export const textareaAdapter = (key, getEl, onText) => ({
  key,
  alive: () => !!getEl()?.isConnected,
  text: () => getEl()?.value ?? "",
  selection: () => { const el = getEl(); return el ? { from: el.selectionStart, to: el.selectionEnd } : { from: 0, to: 0 }; },
  replace: (from, to, str) => { const el = getEl(); if (!el) return; const v = el.value; onText(v.slice(0, from) + str + v.slice(to)); },
  select: (from, to) => { const el = getEl(); if (el) { el.focus(); el.setSelectionRange(from, to); } },
  focus: () => getEl()?.focus(),
});

let current = null;

export const antidoteApiAvailable = () => !!window.monExam?.antidotePort;

const isReady = (agent) => !!(agent.impl ? agent.impl.estInitialise : agent.estInitialise);

async function agentFor(target, title, onDone) {
  const port = await window.monExam.antidotePort();
  if (!port) throw new Error("Connectix introuvable");
  const adapter = target?.key ? target : tiptapAdapter(target);
  if (current && (current.key !== adapter.key || !current.texteur.ad.alive())) { try { current.agent.ferme(); } catch (e) { /* ignore */ } current = null; }
  if (!current) {
    const texteur = new AgentTexteurGeneric(adapter, title);
    const agent = new AgentConnectix(texteur, async () => port);
    texteur.onSession = () => { if (current?.agent === agent) current = null; };
    current = { agent, key: adapter.key, texteur };
  }
  current.texteur.onDone = onDone;
  if (!isReady(current.agent)) await current.agent.connecteAvecAntidote();
  if (!isReady(current.agent)) { current = null; throw new Error("Connexion à Antidote impossible"); }
  return current.agent;
}

export async function launchAntidoteCorrector(editor, title, onDone) {
  (await agentFor(editor, title, onDone)).lanceCorrecteur();
}

export async function launchAntidoteTool(editor, kind) {
  const agent = await agentFor(editor, "Réponse d'examen", null);
  if (kind === "guides") agent.lanceGuides(); else agent.lanceDictionnaires();
}
