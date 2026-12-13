// Vue d'ensemble de la config, en lecture seule : les pages telles que Glance les voit (inclusions `$include`
// résolues), leurs colonnes et leurs widgets, l'origine de chaque widget (fichier et ligne), et la santé de
// chaque fichier YAML. Sert au centre de contrôle.
import path from "node:path";
import YAML, { isMap, isScalar, isSeq } from "yaml";
import { findMonitors, uniqueKeys, validate } from "./monitors.js";

// Même motif que Glance : la ligne entière est remplacée par le fichier inclus, indenté comme la directive.
const INCLUDE_RE = /^([ \t]*)(?:-[ \t]*)?(?:!|\$)include:[ \t]*(.+)$/;
const MAX_DEPTH = 8;

const plain = (n) => (isScalar(n) ? n.value : n?.toJSON?.() ?? n);

/** Chemin d'un fichier inclus, relatif au fichier qui l'inclut ; null s'il sort du dossier de config. */
export function includeTarget(from, target) {
  const t = target.trim().replace(/^["']|["']$/g, "");
  if (path.posix.isAbsolute(t)) return null;
  const p = path.posix.normalize(path.posix.join(path.posix.dirname(from), t));
  return p.startsWith("../") || p === ".." ? null : p;
}

/**
 * Résout les `$include` de `name` : lignes du texte final, chacune avec son origine { file, line }.
 * `problems` reçoit les inclusions impossibles (fichier absent, hors du dossier, boucle).
 */
export function resolveIncludes(name, texts, problems = [], depth = 0, stack = []) {
  const out = [];
  const text = texts[name];
  if (text == null) return out;
  text.split("\n").forEach((raw, i) => {
    const m = INCLUDE_RE.exec(raw);
    if (!m) return out.push({ text: raw, file: name, line: i + 1 });
    const target = includeTarget(name, m[2]);
    const where = { file: name, line: i + 1, include: m[2].trim() };
    if (!target) return problems.push({ ...where, message: "Inclusion hors du dossier de config" });
    if (texts[target] == null) return problems.push({ ...where, message: `Fichier inclus introuvable : ${target}` });
    if (stack.includes(target) || depth >= MAX_DEPTH) return problems.push({ ...where, message: `Inclusion en boucle : ${target}` });
    for (const l of resolveIncludes(target, texts, problems, depth + 1, [...stack, name])) out.push({ ...l, text: m[1] + l.text });
  });
  return out;
}

const parse = (text) => {
  const lineCounter = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { uniqueKeys, lineCounter });
  return { doc, line: (offset) => lineCounter.linePos(offset).line };
};

/** Widgets d'une liste `widgets:` (y compris ceux des groupes et des colonnes scindées). */
function widgets(seq, origin, monitorsAt) {
  if (!isSeq(seq)) return [];
  return seq.items.filter(isMap).map((w) => {
    const typeKey = w.items.find((p) => plain(p.key) === "type")?.key ?? w.items[0]?.key;
    const at = typeKey?.range ? origin(typeKey.range[0]) : null;
    const type = String(plain(w.get("type", true)) ?? "?");
    const out = { type, title: plain(w.get("title", true)) ?? "", file: at?.file ?? null, line: at?.line ?? null };
    if (type === "monitor") {
      const m = at && monitorsAt.get(`${at.file}:${at.line}`);
      const sites = w.get("sites", true);
      out.sites = isSeq(sites) ? sites.items.length : 0;
      if (m) out.monitor = { file: at.file, path: m.path };
    }
    const inner = w.get("widgets", true);
    if (isSeq(inner)) out.children = widgets(inner, origin, monitorsAt);
    return out;
  });
}

/**
 * Vue d'ensemble à partir des textes de tous les fichiers ({ nom: contenu | null }).
 * Le fichier principal est glance.yml (ou glance.yaml) ; sans lui, pas de pages, mais la santé des fichiers reste.
 */
export function buildOverview(texts) {
  const names = Object.keys(texts).sort();

  // où sont les monitors de chaque fichier (ligne de leur clé `type`) : pour relier un widget au tableau des monitors
  const monitorsAt = new Map();
  for (const n of names) {
    if (texts[n] == null) continue;
    const { doc, line } = parse(texts[n]);
    if (doc.errors.length) continue;
    for (const { node, path: p } of findMonitors(doc)) {
      const key = node.items.find((x) => plain(x.key) === "type")?.key;
      if (key?.range) monitorsAt.set(`${n}:${line(key.range[0])}`, { path: p });
    }
  }

  // santé de chaque fichier, ses propres inclusions résolues (comme Glance le lira)
  const files = names.map((n) => {
    if (texts[n] == null) return { name: n, readable: false, errors: [{ line: null, message: "Fichier illisible" }], warnings: [] };
    const problems = [];
    const lines = resolveIncludes(n, texts, problems);
    const text = lines.map((l) => l.text).join("\n");
    const { line } = parse(text);
    const marks = validate(text);
    const at = (offset) => lines[line(Math.min(offset, Math.max(0, text.length - 1))) - 1];
    const mark = (m) => ({ file: at(m.from)?.file ?? n, line: at(m.from)?.line ?? null, message: m.message });
    return {
      name: n,
      readable: true,
      size: texts[n].length,
      lines: texts[n].split("\n").length,
      includes: texts[n].split("\n").filter((l) => INCLUDE_RE.test(l)).length,
      errors: [...problems.map((p) => ({ file: p.file, line: p.line, message: p.message })), ...marks.filter((m) => m.severity === "error").map(mark)],
      warnings: marks.filter((m) => m.severity !== "error").map(mark),
    };
  });

  const main = ["glance.yml", "glance.yaml"].find((n) => texts[n] != null) ?? null;
  const problems = [];
  let pages = [];
  let error = null;
  if (main) {
    const lines = resolveIncludes(main, texts, problems);
    const text = lines.map((l) => l.text).join("\n");
    const { doc, line } = parse(text);
    if (doc.errors.length) {
      error = doc.errors[0].message.split("\n")[0];
    } else {
      const origin = (offset) => lines[line(offset) - 1] ?? null;
      const seq = doc.get("pages", true);
      pages = (isSeq(seq) ? seq.items : []).filter(isMap).map((p, i) => {
        const cols = p.get("columns", true);
        return {
          name: String(plain(p.get("name", true)) ?? `Page ${i + 1}`),
          slug: plain(p.get("slug", true)) ?? null,
          width: plain(p.get("width", true)) ?? null,
          head: widgets(p.get("head-widgets", true), origin, monitorsAt),
          columns: (isSeq(cols) ? cols.items : []).filter(isMap).map((c) => ({
            size: String(plain(c.get("size", true)) ?? "full"),
            widgets: widgets(c.get("widgets", true), origin, monitorsAt),
          })),
        };
      });
    }
  }
  // fichiers que Glance ne lit jamais (ni le principal, ni inclus depuis lui, même vides)
  const reached = new Set([main]);
  if (main) {
    const walk = (n, depth) => {
      for (const l of (texts[n] ?? "").split("\n")) {
        const m = INCLUDE_RE.exec(l);
        const t = m && includeTarget(n, m[2]);
        if (t && texts[t] != null && !reached.has(t) && depth < MAX_DEPTH) { reached.add(t); walk(t, depth + 1); }
      }
    };
    walk(main, 0);
  }
  for (const f of files) f.used = !main || reached.has(f.name);
  return { main, error, pages, problems, files };
}
