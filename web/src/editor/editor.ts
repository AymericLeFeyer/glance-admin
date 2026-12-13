// Éditeur YAML (CodeMirror 6) : coloration, validation côté serveur, autocomplétion Glance.
// Les couleurs viennent de variables CSS (--ed-*, --syn-*, définies dans index.css à partir des tokens de Vibe Design) :
// l'éditeur suit le thème clair / sombre (data-theme) sans être recréé.
import { EditorSelection, EditorState, type Text } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { HighlightStyle, syntaxHighlighting, indentUnit, foldGutter, foldKeymap, bracketMatching } from '@codemirror/language';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { linter, lintGutter, lintKeymap, type Diagnostic } from '@codemirror/lint';
import { yaml } from '@codemirror/lang-yaml';
import { tags as t } from '@lezer/highlight';
import * as S from './schema';

const theme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--ed-bg)', color: 'var(--ed-fg)', fontSize: '13px' },
  '.cm-scroller': { fontFamily: 'var(--font-code)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--hud)', padding: '10px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--hud)', borderLeftWidth: '2px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-gutters': { backgroundColor: 'var(--ed-bg)', color: 'var(--faint)', border: 'none', borderRight: '1px solid var(--line-soft)' },
  '.cm-activeLine': { backgroundColor: 'var(--ed-active)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--ed-active)', color: 'var(--hud)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'var(--ed-selection) !important' },
  '.cm-matchingBracket': { backgroundColor: 'var(--ed-selection)', outline: 'none' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--panel-2)', border: '1px solid var(--line)', color: 'var(--muted)' },
  '.cm-tooltip': { backgroundColor: 'var(--overlay)', color: 'var(--text)', border: '1px solid color-mix(in srgb, var(--hud) 40%, var(--line))', borderRadius: '6px', overflow: 'hidden', boxShadow: '0 12px 30px -12px var(--shadow)' },
  '.cm-tooltip-autocomplete > ul': { fontFamily: 'var(--font-code)', maxHeight: '260px' },
  '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: 'color-mix(in srgb, var(--hud) 18%, transparent)', color: 'var(--hud)' },
  '.cm-completionDetail': { opacity: '.7', marginLeft: '1em', fontStyle: 'normal', fontFamily: 'var(--font-body)' },
  '.cm-diagnostic': { fontFamily: 'var(--font-body)', fontSize: '12px' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--bad)' },
  '.cm-diagnostic-warning': { borderLeftColor: 'var(--warn)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--bad)' },
  '.cm-lintRange-warning': { backgroundImage: 'none', textDecoration: 'underline wavy var(--warn)' },
  '.cm-searchMatch': { backgroundColor: 'var(--ed-selection)' },
  '.cm-searchMatch-selected': { outline: '1px solid var(--hud)' },
  '.cm-panels': { backgroundColor: 'var(--panel)', color: 'var(--text)', borderColor: 'var(--line)' },
  '.cm-panels input, .cm-panels button': { font: 'inherit', fontSize: '12px' },
  '.cm-textfield': { backgroundColor: 'var(--panel-2)', border: '1px solid var(--line)', borderRadius: '4px', color: 'var(--text)' },
  '.cm-button': { backgroundImage: 'none', backgroundColor: 'var(--panel-2)', border: '1px solid var(--line)', borderRadius: '4px', color: 'var(--text)' },
});

const highlight = HighlightStyle.define([
  { tag: t.comment, color: 'var(--syn-comment)', fontStyle: 'italic' },
  { tag: [t.propertyName, t.definition(t.propertyName)], color: 'var(--syn-key)' },
  { tag: [t.string, t.content], color: 'var(--syn-string)' },
  { tag: [t.number, t.bool, t.null], color: 'var(--syn-number)' },
  { tag: [t.keyword, t.atom, t.labelName], color: 'var(--syn-keyword)' },
  { tag: [t.meta, t.separator, t.punctuation, t.squareBracket, t.brace], color: 'var(--syn-punct)' },
  { tag: [t.typeName, t.tagName], color: 'var(--syn-keyword)' },
]);

// ---------- Autocomplétion ----------

const indentOf = (s: string) => s.length - s.trimStart().length;
const keyOf = (s: string) => (s.trim().replace(/^-\s+/, '').match(/^([\w$-]+)\s*:/) || [])[1];

function keyOptions(keys: string[], docs = S.KEY_DOCS) {
  return keys.map((k) => ({ label: k, type: 'property', detail: docs[k], apply: `${k}: `, boost: k === 'type' ? 5 : 0 }));
}

// Remonte les lignes à indentation plus faible pour connaître le contexte (chaîne de clés parentes).
function context(doc: Text, lineNo: number) {
  const lines = (n: number) => doc.line(n).text;
  const cur = lines(lineNo);
  const curIndent = indentOf(cur.replace(/^(\s*)-\s+/, '$1  '));
  const chain: { key: string | undefined; indent: number; line: string }[] = [];
  let ind = curIndent;
  for (let n = lineNo - 1; n >= 1 && ind > 0; n--) {
    const l = lines(n);
    if (!l.trim() || l.trim().startsWith('#')) continue;
    const li = indentOf(l.replace(/^(\s*)-\s+/, '$1  '));
    if (li < ind) {
      chain.unshift({ key: keyOf(l), indent: li, line: l });
      ind = li;
    }
  }
  // widget courant : `type: X` dans le même bloc (même indentation, avant ou après)
  let type: string | undefined;
  const scan = (from: number, step: number) => {
    for (let n = from; n >= 1 && n <= doc.lines && !type; n += step) {
      const l = lines(n);
      if (!l.trim()) continue;
      const li = indentOf(l.replace(/^(\s*)-\s+/, '$1  '));
      if (li < curIndent) return;
      if (li === curIndent) {
        if (step === -1 && /^\s*-\s/.test(l) && n !== lineNo) {
          const m = l.match(/^\s*-\s+type:\s*([\w-]+)/);
          if (m) type = m[1];
          return; // début de l'élément de liste
        }
        const m = l.match(/^\s*(?:-\s+)?type:\s*([\w-]+)/);
        if (m) type = m[1];
        if (step === 1 && /^\s*-\s/.test(l)) return;
      }
    }
  };
  scan(lineNo - 1, -1);
  if (!type) scan(lineNo + 1, 1);
  return { chain, type, curIndent };
}

function glanceCompletions(ctx: CompletionContext): CompletionResult | null {
  const { state, pos } = ctx;
  const line = state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from);

  // type: <valeur>
  let m = before.match(/^(\s*(?:-\s+)?type:\s*)([\w-]*)$/);
  if (m) {
    return {
      from: pos - m[2].length,
      options: Object.entries(S.WIDGET_TYPES).map(([k, d]) => ({ label: k, type: 'class', detail: d })),
      validFor: /^[\w-]*$/,
    };
  }
  // clé: <valeur>
  m = before.match(/^\s*(?:-\s+)?([\w$-]+):\s+([\w-]*)$/);
  if (m) {
    const vals = S.VALUES[m[1]];
    if (!vals) return null;
    return { from: pos - m[2].length, options: vals.map((v) => ({ label: v, type: 'enum' })), validFor: /^[\w-]*$/ };
  }
  // nouvelle clé
  m = before.match(/^(\s*(?:-\s+)?)([\w$-]*)$/);
  if (!m || (!m[2] && !ctx.explicit)) return null;
  const { chain, type } = context(state.doc, line.number);
  const parent = chain.at(-1)?.key;
  let keys: string[];
  if (chain.some((c) => c.key === 'sites') && parent === 'sites') keys = S.SITE_KEYS;
  else if (type) keys = [...new Set([...S.COMMON, ...(S.WIDGET_KEYS[type] ?? [])])];
  else if (!chain.length) keys = S.ROOT_KEYS;
  else if (parent === 'theme') keys = S.THEME_KEYS;
  else if (parent === 'server') keys = S.SERVER_KEYS;
  else if (parent === 'branding') keys = S.BRANDING_KEYS;
  else if (parent === 'pages') keys = S.PAGE_KEYS;
  else if (parent === 'columns') keys = S.COLUMN_KEYS;
  else if (parent === 'widgets') keys = ['type', '$include'];
  else keys = [];
  if (!keys.length) return null;
  return { from: pos - m[2].length, options: keyOptions(keys), validFor: /^[\w$-]*$/ };
}

// ---------- Validation (serveur) ----------

const serverLint = linter(
  async (view): Promise<Diagnostic[]> => {
    const content = view.state.doc.toString();
    try {
      const r = await fetch('/api/validate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content }) });
      if (!r.ok) return [];
      const marks = (await r.json()) as Diagnostic[];
      const len = content.length;
      return marks.map((m) => ({ from: Math.min(m.from, len), to: Math.min(Math.max(m.to, m.from), len), severity: m.severity, message: m.message }));
    } catch {
      return [];
    }
  },
  { delay: 350 },
);

// ---------- API ----------

export interface YamlEditor {
  /** ouvre un texte (historique d'annulation neuf) */
  open: (text: string) => void;
  value: () => string;
  focus: () => void;
  /** place le curseur au début de la ligne n (1 = première) et la centre */
  goto: (line: number) => void;
  /** l'élément à poser dans la page (il peut changer de parent sans perdre son état) */
  dom: HTMLElement;
  remeasure: () => void;
}

export function createEditor({ onChange, onSave }: { onChange: () => void; onSave: () => void }): YamlEditor {
  const make = (doc: string) =>
    EditorState.create({
      doc,
      extensions: [
        lineNumbers(), foldGutter(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(),
        history(), bracketMatching(), closeBrackets(), highlightSelectionMatches(),
        EditorState.tabSize.of(2), indentUnit.of('  '),
        yaml(), syntaxHighlighting(highlight), theme,
        autocompletion({ override: [glanceCompletions], activateOnTyping: true }),
        lintGutter(), serverLint,
        keymap.of([
          { key: 'Mod-s', preventDefault: true, run: () => (onSave(), true) },
          indentWithTab, ...closeBracketsKeymap, ...completionKeymap, ...lintKeymap, ...searchKeymap, ...foldKeymap, ...historyKeymap, ...defaultKeymap,
        ]),
        EditorView.updateListener.of((u) => { if (u.docChanged) onChange(); }),
      ],
    });
  const view = new EditorView({ state: make('') });
  return {
    open: (text) => view.setState(make(text)), // un état neuf = historique d'annulation propre à chaque fichier
    value: () => view.state.doc.toString(),
    focus: () => view.focus(),
    goto: (n) => {
      const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, n)));
      view.dispatch({ selection: EditorSelection.cursor(line.from), effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
      view.focus();
    },
    dom: view.dom,
    remeasure: () => view.requestMeasure(),
  };
}
