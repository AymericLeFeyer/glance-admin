// Ce que montre le centre de contrôle, calculé à partir de la vue d'ensemble (pages, widgets, fichiers),
// des monitors (sites) et de leur état (vérifié par le serveur).
import { siteKey, widgetKey, SLOW_MS, type MonitorFile, type Overview, type PageInfo, type Site, type SiteStatus, type StatusReport, type WidgetInfo } from './api';
import type { HudTone } from 'vibe-design';

export interface MapSite { key: string; site: Site; st?: SiteStatus; section: string; file: string; path: (string | number)[]; i: number }
export interface MapWidget {
  id: string; type: string; title: string; file: string | null; line: number | null;
  sites?: MapSite[]; monitor?: { file: string; path: (string | number)[] }; children?: MapWidget[];
}
export interface MapPage { index: number; name: string; columns: { size: string; widgets: MapWidget[] }[]; head: MapWidget[]; sites: MapSite[]; widgets: number }

export type SiteState = 'up' | 'slow' | 'down' | 'unknown';
export const siteState = (s: MapSite): SiteState => (!s.st ? 'unknown' : !s.st.up ? 'down' : s.st.ms !== null && s.st.ms >= SLOW_MS ? 'slow' : 'up');
export const STATE_TONE: Record<SiteState, HudTone> = { up: 'good', slow: 'warn', down: 'bad', unknown: 'none' };
export const STATE_COLOR: Record<SiteState, string> = { up: 'var(--good)', slow: 'var(--warn)', down: 'var(--bad)', unknown: 'var(--faint)' };
export const STATE_WORD: Record<SiteState, string> = { up: 'En ligne', slow: 'Lent', down: 'Hors ligne', unknown: 'Non vérifié' };
/** L'icône d'un site pose problème : absente, ou introuvable à son adresse. */
export const iconIssue = (s: MapSite) => (!s.site.icon ? 'none' : s.st?.iconState === 'broken' ? 'broken' : null);

export function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function derive(ov: Overview | undefined, monitors: MonitorFile[] | undefined, status: StatusReport | undefined) {
  const st = new Map((status?.sites ?? []).map((s) => [siteKey(s.file, s.path, s.i), s]));
  const mons = new Map<string, { file: string; path: (string | number)[]; title: string; sites: Site[] }>();
  for (const g of monitors ?? []) for (const w of g.widgets) mons.set(widgetKey(g.file, w.path), { file: g.file, ...w });

  let seq = 0;
  const toWidget = (w: WidgetInfo): MapWidget => {
    const m = w.monitor ? mons.get(widgetKey(w.monitor.file, w.monitor.path)) : undefined;
    return {
      id: `w${seq++}`, type: w.type, title: w.title || (m?.title ?? ''), file: w.file, line: w.line, monitor: w.monitor,
      sites: m ? m.sites.map((site, i) => ({ key: siteKey(m.file, m.path, i), site, st: st.get(siteKey(m.file, m.path, i)), section: m.title, file: m.file, path: m.path, i })) : undefined,
      children: w.children?.map(toWidget),
    };
  };
  const pages: MapPage[] = (ov?.pages ?? []).map((p: PageInfo, index) => {
    const columns = p.columns.map((c) => ({ size: c.size, widgets: c.widgets.map(toWidget) }));
    const head = p.head.map(toWidget);
    const all = [...head, ...columns.flatMap((c) => c.widgets)];
    const flat = (ws: MapWidget[]): MapWidget[] => ws.flatMap((w) => [w, ...flat(w.children ?? [])]);
    const sites = dedupe(flat(all).flatMap((w) => w.sites ?? []));
    return { index, name: p.name, columns, head, sites, widgets: flat(all).length };
  });

  // les sites affichés par Glance (chacun une fois, même si un monitor est inclus dans deux pages)
  const shown = dedupe(pages.flatMap((p) => p.sites));
  const by = (k: SiteState) => shown.filter((s) => siteState(s) === k);
  const up = [...by('up'), ...by('slow')];
  const checked = shown.filter((s) => s.st);
  const files = ov?.files ?? [];
  return {
    pages, shown, checked, up, down: by('down'), slow: by('slow'), unknown: by('unknown'),
    medianMs: median(up.map((s) => s.st!.ms ?? 0)),
    noIcon: shown.filter((s) => iconIssue(s) === 'none'),
    brokenIcon: shown.filter((s) => iconIssue(s) === 'broken'),
    iconOk: shown.filter((s) => s.site.icon && s.st && s.st.iconState === 'ok'),
    iconUnknown: shown.filter((s) => s.site.icon && (!s.st || s.st.iconState === 'unknown')),
    files,
    badFiles: files.filter((f) => f.errors.length),
    warnFiles: files.filter((f) => !f.errors.length && f.warnings.length),
    orphans: files.filter((f) => !f.used),
    widgets: pages.reduce((n, p) => n + p.widgets, 0),
    columns: pages.reduce((n, p) => n + p.columns.length, 0),
  };
}
export type Derived = ReturnType<typeof derive>;

function dedupe(xs: MapSite[]) {
  const seen = new Set<string>();
  return xs.filter((s) => (seen.has(s.key) ? false : (seen.add(s.key), true)));
}

/** « A, B et 3 autres » */
export function names(list: string[], n = 2) {
  if (list.length <= n) return list.join(' et ');
  const rest = list.length - n;
  return `${list.slice(0, n).join(', ')} et ${rest} autre${rest > 1 ? 's' : ''}`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
