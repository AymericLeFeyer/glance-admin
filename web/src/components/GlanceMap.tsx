// Scan du centre de contrôle : la carte du tableau de bord Glance. Chaque page est un petit écran (barre d'onglets,
// colonnes small / full, widgets à leur place) ; les sites des monitors y sont des points, verts s'ils répondent,
// orange s'ils sont lents, rouges s'ils sont hors ligne. Au centre, un œil parcourt les écrans (c'est « Glance »)
// et regarde celui qu'on survole. Étiquettes HUD reliées à chaque écran ; clic sur une étiquette, un widget ou un point :
// la fenêtre « // … » avec le détail et les liens pour modifier.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { Activity, AppWindow, FileWarning, HardDrive, ImageOff, LayoutDashboard, PanelsTopLeft, Timer } from 'lucide-react';
import { HudPop, HudStat, RefreshButton, ScanBackdrop, StatusDot, ago, cx, useDismiss, type HudTone } from 'vibe-design';
import { refreshStatus, SLOW_MS, type Overview, type StorageState } from '@/lib/api';
import { iconIssue, names, plural, siteState, STATE_COLOR, STATE_TONE, STATE_WORD, type Derived, type MapPage, type MapSite, type MapWidget } from '@/lib/derive';
import { sectionId, IconPreview } from '@/pages/Monitors';

export type Zone = 'down' | 'slow' | 'icons' | 'config' | 'storage';

// ---------- Géométrie d'un écran (unités SVG) ----------

const W = 128, PAD = 4, HEAD = 11, GAP = 3.5, WGAP = 3, TITLE = 7, CELL = 7.2;
const BODY: Record<string, number> = { clock: 9, weather: 15, calendar: 20, bookmarks: 14, rss: 24, videos: 20, reddit: 24, 'hacker-news': 22, lobsters: 22, markets: 15, search: 6, 'custom-api': 13, 'server-stats': 16, 'docker-containers': 18, 'dns-stats': 18, releases: 18, iframe: 22, html: 10, 'to-do': 14, 'twitch-channels': 16 };

interface Box { w: MapWidget; x: number; y: number; width: number; h: number; perRow: number }
function layoutScreen(p: MapPage) {
  const weights = p.columns.map((c) => (c.size === 'small' ? 1 : 2.3));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const inner = W - 2 * PAD - GAP * Math.max(0, p.columns.length - 1);
  let x = PAD;
  const boxes: Box[] = [];
  let bottom = HEAD + PAD + 20;
  p.columns.forEach((c, ci) => {
    const width = (inner * weights[ci]) / sum;
    let y = HEAD + PAD;
    for (const w of c.widgets) {
      const perRow = Math.max(1, Math.floor((width - 3) / CELL));
      const body = w.sites ? Math.max(1, Math.ceil(w.sites.length / perRow)) * CELL + 2
        : w.children?.length ? 6 + Math.min(4, w.children.length) * 5 : BODY[w.type] ?? 12;
      const h = TITLE + body;
      boxes.push({ w, x, y, width, h, perRow });
      y += h + WGAP;
    }
    bottom = Math.max(bottom, y - WGAP);
    x += width + GAP;
  });
  return { boxes, H: Math.max(60, bottom + PAD) };
}

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s);

/** État d'une page ou d'un groupe de sites : rouge si 2 hors ligne ou plus (ou plus d'un sur dix), orange s'il y en a un ou des lents. */
export function groupTone(sites: MapSite[]): HudTone {
  const checked = sites.filter((s) => s.st);
  if (!sites.length || !checked.length) return 'none';
  const down = checked.filter((s) => !s.st!.up).length;
  if (down >= 2 && down > checked.length / 10) return 'bad';
  if (down || checked.some((s) => siteState(s) === 'slow')) return 'warn';
  return 'good';
}

// ---------- Le scan ----------

type Open = { kind: 'page'; page: number } | { kind: 'widget'; id: string; page: number } | { kind: 'site'; key: string; page: number } | { kind: 'zone'; zone: Zone } | null;

export function GlanceMap({ d, ov, storage, checkedAt, fetching, highlight, pin, onPin }: {
  d: Derived; ov: Overview; storage?: StorageState; checkedAt?: number; fetching: boolean;
  /** zone mise en avant au survol d'une pastille « En bref » */
  highlight: Zone | null;
  /** zone ouverte au clic sur une pastille ; `n` change à chaque demande */
  pin: { zone: Zone; n: number } | null; onPin: (z: Zone | null) => void;
}) {
  const [open, setOpenRaw] = useState<Open>(null);
  const setOpen = (o: Open) => { setOpenRaw(o); onPin(o?.kind === 'zone' ? o.zone : null); };
  const box = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));
  const [hoverPage, setHoverPage] = useState<number | null>(null);
  const [tip, setTip] = useState<{ s: MapSite; x: number; y: number } | null>(null);
  useLayoutEffect(() => { if (pin) setOpenRaw({ kind: 'zone', zone: pin.zone }); }, [pin]);

  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  const mobile = width > 0 && width < 560;
  const pages = d.pages;
  const cols = mobile || pages.length < 2 ? 1 : 2;
  const rows = Math.ceil(pages.length / cols);
  const geoms = useMemo(() => pages.map(layoutScreen), [pages]);

  // l'œil : au centre des écrans ; il regarde l'écran survolé ou ouvert
  const screens = useRef<(HTMLDivElement | null)[]>([]);
  const [eye, setEye] = useState<{ x: number; y: number; targets: { x: number; y: number }[] } | null>(null);
  useLayoutEffect(() => {
    const root = box.current;
    if (!root || mobile || pages.length < 2) { setEye(null); return; }
    const r0 = root.getBoundingClientRect();
    const rects = screens.current.slice(0, pages.length).map((el) => el?.getBoundingClientRect()).filter(Boolean) as DOMRect[];
    if (rects.length < 2) return;
    const targets = rects.map((r) => ({ x: r.left + r.width / 2 - r0.left, y: r.top + r.height / 2 - r0.top }));
    let x: number, y: number;
    if (rows >= 2) {
      x = (rects[0].right + rects[1].left) / 2 - r0.left;
      y = (Math.max(rects[0].bottom, rects[1].bottom) + Math.min(...rects.slice(2).map((r) => r.top))) / 2 - r0.top;
    } else {
      x = (rects[0].right + rects[1].left) / 2 - r0.left;
      y = Math.min(rects[0].top, rects[1].top) - r0.top - 4;
    }
    setEye({ x, y, targets });
  }, [width, pages.length, rows, mobile, geoms]);

  const lookAt = open?.kind === 'page' || open?.kind === 'widget' || open?.kind === 'site' ? open.page : hoverPage;
  const look = eye && lookAt !== null && eye.targets[lookAt] ? (() => {
    const t = eye.targets[lookAt], dx = t.x - eye.x, dy = t.y - eye.y, n = Math.hypot(dx, dy) || 1;
    return { x: (dx / n) * 7, y: (dy / n) * 3.2 };
  })() : null;

  const dimSite = (s: MapSite) => {
    if (highlight === 'down') return siteState(s) !== 'down';
    if (highlight === 'slow') return siteState(s) !== 'slow';
    if (highlight === 'icons') return !iconIssue(s);
    if (highlight === 'config' || highlight === 'storage') return true;
    return false;
  };
  const badFile = useMemo(() => new Set([...d.badFiles, ...d.warnFiles].map((f) => f.name)), [d]);
  const dimWidget = (w: MapWidget) => highlight === 'config' && !(w.file && badFile.has(w.file));

  const openSite = open?.kind === 'site' ? d.pages[open.page]?.sites.find((s) => s.key === open.key) ?? null : null;
  const findWidget = (ws: MapWidget[], id: string): MapWidget | null => {
    for (const w of ws) { if (w.id === id) return w; const c = findWidget(w.children ?? [], id); if (c) return c; }
    return null;
  };
  const openWidget = open?.kind === 'widget' ? findWidget(d.pages[open.page]?.columns.flatMap((c) => c.widgets) ?? [], open.id) : null;
  const openPage = open?.kind === 'page' ? d.pages[open.page] : null;

  // fenêtre posée du côté opposé à l'écran concerné (en bas sur téléphone)
  const popStyle = (page: number | null): CSSProperties => {
    if (mobile) return {};
    const left = page !== null && cols === 2 && page % cols === 1;
    const below = page !== null && rows >= 2 && Math.floor(page / cols) === rows - 1;
    return { ...(left ? { left: 12 } : { right: 12 }), width: 340, ...(below ? { top: 44 } : { bottom: 40 }) };
  };
  const popCls = cx(mobile ? 'fixed inset-x-2 bottom-[84px] z-40 max-h-[62vh] w-auto overflow-y-auto' : 'absolute max-h-[calc(100%-56px)] overflow-y-auto');

  // sur téléphone, la fenêtre se pose en bas de l'écran, hors du panneau (dont le flou décale les éléments « fixed ») ;
  // un clic dedans ne doit pas la refermer (elle n'est plus dans le cadre suivi par useDismiss)
  const place = (node: ReactNode) => (mobile ? createPortal(<div onClick={(e) => e.nativeEvent.stopImmediatePropagation()}>{node}</div>, document.body) : node);

  const counts = { up: d.up.length - d.slow.length, slow: d.slow.length, down: d.down.length, unknown: d.unknown.length };

  return (
    <div ref={box} className="@container relative select-none lg:h-full lg:min-h-[640px]">
      <ScanBackdrop label="Carte du tableau de bord" />
      <div className="absolute right-3 top-2.5 z-20 flex items-center gap-2 font-mono text-[10.5px] text-muted">
        {fetching ? <span className="blink text-hud">vérification des sites…</span> : checkedAt ? <span title={new Date(checkedAt).toLocaleString('fr-FR')}>vérifié {ago(checkedAt)}</span> : null}
        <RefreshButton run={refreshStatus} title="Revérifier les sites" />
      </div>

      {!pages.length ? (
        <div className="relative flex min-h-[420px] items-center justify-center p-8 text-center text-sm text-muted">
          {ov.error ? <>glance.yml ne se lit pas : {ov.error}</> : ov.main ? 'Aucune page dans glance.yml.' : 'Pas de glance.yml dans le dossier de config.'}
        </div>
      ) : (
        <div className={cx('relative grid gap-y-3 px-3 pb-12 pt-11 @lg:px-5 lg:h-full lg:content-center', cols === 2 ? 'grid-cols-2 gap-x-14' : 'grid-cols-1')}>
          {pages.map((p, i) => {
            const g = geoms[i];
            const row = Math.floor(i / cols);
            const below = !mobile && rows >= 2 && row === rows - 1;
            const right = cols === 2 && i % 2 === 1;
            const lone = cols === 2 && i === pages.length - 1 && pages.length % 2 === 1;
            const on = hoverPage === i || (open !== null && 'page' in open && open.page === i);
            const tone = groupTone(p.sites);
            const up = p.sites.filter((s) => s.st?.up).length;
            const tag = (
              <button type="button" onClick={() => setOpen(open?.kind === 'page' && open.page === i ? null : { kind: 'page', page: i })}
                onMouseEnter={() => setHoverPage(i)} onMouseLeave={() => setHoverPage(null)} aria-expanded={openPage?.index === i}
                className={cx('hud-tag relative z-10 w-[150px] rounded-md px-2.5 py-1.5 text-left transition-opacity @lg:w-[168px]', right && !lone && 'self-end text-right', open && !on && 'opacity-40')}
                style={{ ['--c' as string]: 'var(--hud)' }} data-on={on}>
                <div className={cx('flex items-center gap-1.5', right && !lone && 'flex-row-reverse')}>
                  <PanelsTopLeft size={12} className="shrink-0 text-hud" />
                  <span className="label truncate !text-[9.5px] !text-hud">{p.name}</span>
                  <span className={right && !lone ? 'mr-auto' : 'ml-auto'}><StatusDot tone={tone} size={6} /></span>
                </div>
                <div className="num truncate text-lg font-semibold leading-tight">{p.sites.length ? <>{up}<span className="text-[0.65em] font-medium text-muted">/{p.sites.length} en ligne</span></> : <span className="text-[0.75em] text-muted">sans monitor</span>}</div>
                <div className="truncate text-[10.5px] text-muted">{plural(p.columns.length, 'colonne')} · {plural(p.widgets, 'widget')}</div>
              </button>
            );
            // trait de l'étiquette au coin de l'écran
            const link = (
              <svg className={cx('pointer-events-none h-4 w-full overflow-visible', right && !lone && '-scale-x-100')} aria-hidden>
                <polyline points={below ? '24,16 24,8 54,0' : '24,0 24,8 54,16'} fill="none" stroke="var(--hud)" strokeWidth={on ? 1.4 : 1} opacity={on ? 1 : open ? 0.2 : 0.55}
                  strokeDasharray={on ? '4 4' : undefined} className={on ? 'dash' : undefined} />
                <circle cx={54} cy={below ? 0 : 16} r={on ? 3 : 2.2} fill="var(--hud)" style={{ filter: 'drop-shadow(0 0 4px var(--hud))' }} />
              </svg>
            );
            return (
              <div key={p.index} className={cx('flex min-w-0 flex-col', lone && 'col-span-2 mx-auto w-[calc(50%-1.75rem)]', below && 'flex-col-reverse')}>
                {tag}
                {link}
                <div ref={(el) => { screens.current[i] = el; }} onMouseEnter={() => setHoverPage(i)} onMouseLeave={() => setHoverPage(null)}
                  className={cx('relative transition-opacity', open && !on && open.kind !== 'zone' && 'opacity-50')}>
                  <Screen p={p} g={g} lit={on} dimSite={dimSite} dimWidget={dimWidget} highlight={highlight}
                    selectedSite={openSite?.key} selectedWidget={openWidget?.id}
                    onWidget={(w) => setOpen({ kind: 'widget', id: w.id, page: i })}
                    onSite={(s) => setOpen(openSite?.key === s.key ? null : { kind: 'site', key: s.key, page: i })}
                    onTip={(s, e) => {
                      const r0 = box.current!.getBoundingClientRect();
                      setTip(s && e ? { s, x: e.clientX - r0.left, y: e.clientY - r0.top } : null);
                    }} />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {eye && <Eye x={eye.x} y={eye.y} look={look} />}

      {tip && !open && (
        <div className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-[calc(100%+12px)] items-center gap-2 whitespace-nowrap rounded-md border border-hud/40 bg-overlay/95 py-1.5 pl-1.5 pr-3 text-xs backdrop-blur"
          style={{ left: tip.x, top: tip.y }}>
          <IconPreview s={tip.s.site} size={22} />
          <span>
            <span className="block font-semibold text-text">{tip.s.site.title || tip.s.site.url}</span>
            <span style={{ color: STATE_COLOR[siteState(tip.s)] }}>{STATE_WORD[siteState(tip.s)]}{tip.s.st?.ms != null && tip.s.st.up ? ` · ${tip.s.st.ms} ms` : tip.s.st?.error ? ` · ${tip.s.st.error}` : ''}</span>
          </span>
        </div>
      )}

      {openSite && open?.kind === 'site' && place(
        <HudPop key={`s${openSite.key}`} title={openSite.site.title || 'Site'} icon={AppWindow} tone={STATE_TONE[siteState(openSite)]} word={STATE_WORD[siteState(openSite)]}
          onClose={() => setOpen(null)} className={popCls} style={popStyle(open.page)}>
          <SiteBody s={openSite} />
        </HudPop>
      )}
      {openWidget && open?.kind === 'widget' && place(
        <HudPop key={`w${openWidget.id}`} title={openWidget.title || openWidget.type} icon={LayoutDashboard} tone={openWidget.sites ? groupTone(openWidget.sites) : undefined}
          onClose={() => setOpen(null)} className={popCls} style={popStyle(open.page)}>
          <WidgetBody w={openWidget} onSite={(s) => setOpen({ kind: 'site', key: s.key, page: open.page })} />
        </HudPop>
      )}
      {openPage && place(
        <HudPop key={`p${openPage.index}`} title={openPage.name} icon={PanelsTopLeft} tone={groupTone(openPage.sites)} onClose={() => setOpen(null)} className={popCls} style={popStyle(openPage.index)}>
          <PageBody p={openPage} onWidget={(w) => setOpen({ kind: 'widget', id: w.id, page: openPage.index })} />
        </HudPop>
      )}
      {open?.kind === 'zone' && place(
        <HudPop key={`z${open.zone}`} {...ZONE[open.zone]} onClose={() => setOpen(null)} className={popCls} style={popStyle(null)}>
          <ZoneBody zone={open.zone} d={d} ov={ov} storage={storage} onSite={(s) => { const p = d.pages.find((x) => x.sites.some((y) => y.key === s.key)); if (p) setOpen({ kind: 'site', key: s.key, page: p.index }); }} />
        </HudPop>
      )}

      {/* légende */}
      {pages.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-3 text-[10.5px] text-muted">
          {(['up', 'slow', 'down', 'unknown'] as const).map((k) => (
            <span key={k} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: STATE_COLOR[k] }} />{STATE_WORD[k]} · {counts[k]}</span>
          ))}
        </div>
      )}
    </div>
  );
}

const ZONE: Record<Zone, { title: string; icon: typeof Activity; color: string }> = {
  down: { title: 'Sites hors ligne', icon: Activity, color: 'var(--hud)' },
  slow: { title: 'Temps de réponse', icon: Timer, color: 'var(--c-speed)' },
  icons: { title: 'Icônes', icon: ImageOff, color: 'var(--c-icon)' },
  config: { title: 'Fichiers de config', icon: FileWarning, color: 'var(--c-yaml)' },
  storage: { title: 'Stockage', icon: HardDrive, color: 'var(--hud)' },
};

// ---------- Un écran ----------

function Screen({ p, g, lit, dimSite, dimWidget, highlight, selectedSite, selectedWidget, onWidget, onSite, onTip }: {
  p: MapPage; g: ReturnType<typeof layoutScreen>; lit: boolean; dimSite: (s: MapSite) => boolean; dimWidget: (w: MapWidget) => boolean; highlight: Zone | null;
  selectedSite?: string; selectedWidget?: string; onWidget: (w: MapWidget) => void; onSite: (s: MapSite) => void;
  onTip: (s: MapSite | null, e?: React.PointerEvent) => void;
}) {
  return (
    <svg viewBox={`0 0 ${W} ${g.H}`} className="block h-auto w-full overflow-visible" role="img"
      aria-label={`Page ${p.name} : ${plural(p.columns.length, 'colonne')}, ${plural(p.widgets, 'widget')}, ${plural(p.sites.length, 'site')}`}>
      <rect x={0.5} y={0.5} width={W - 1} height={g.H - 1} rx={4} fill="var(--panel)" fillOpacity={0.55}
        stroke={lit ? 'var(--hud)' : 'var(--line)'} strokeWidth={lit ? 1 : 0.7} style={lit ? { filter: 'drop-shadow(0 0 6px color-mix(in srgb, var(--hud) 45%, transparent))' } : undefined} />
      {/* barre de navigation de Glance */}
      <line x1={PAD} x2={W - PAD} y1={HEAD} y2={HEAD} stroke="var(--line)" strokeWidth={0.5} />
      <circle cx={PAD + 2} cy={HEAD / 2 + 0.5} r={1.6} fill="var(--hud)" />
      <text x={PAD + 6} y={HEAD / 2 + 2.2} fontSize={5.4} fill={lit ? 'var(--hud)' : 'var(--text)'} className="font-mono" fontWeight={600}>{short(p.name, 28)}</text>
      {g.boxes.map(({ w, x, y, width, h, perRow }) => {
        const dim = dimWidget(w);
        const sel = selectedWidget === w.id;
        const hl = highlight === 'config' && !dim;
        return (
          <g key={w.id} opacity={dim ? 0.3 : 1} className="transition-opacity duration-300">
            <rect x={x} y={y} width={width} height={h} rx={1.8} className="cursor-pointer" onClick={() => onWidget(w)}
              fill={w.sites ? 'color-mix(in srgb, var(--hud) 5%, var(--panel-2))' : 'var(--panel-2)'} fillOpacity={0.9}
              stroke={sel ? 'var(--hud)' : hl ? 'var(--c-yaml)' : 'var(--line)'} strokeWidth={sel || hl ? 0.9 : 0.5}>
              <title>{`${w.title || w.type} (${w.type})`}</title>
            </rect>
            <text x={x + 2.5} y={y + 4.9} fontSize={3.9} fill={w.sites ? 'var(--text)' : 'var(--muted)'} className="pointer-events-none font-mono" opacity={0.9}>
              {short(w.title || w.type, Math.floor((width - 4) / 2.3))}
            </text>
            {w.sites ? w.sites.map((s, k) => {
              const st = siteState(s);
              const cx0 = x + 1.5 + CELL / 2 + (k % perRow) * CELL, cy0 = y + TITLE + 0.8 + CELL / 2 + Math.floor(k / perRow) * CELL;
              const d = dimSite(s);
              const sel = selectedSite === s.key;
              const ring = highlight === 'icons' && !d;
              return (
                <g key={s.key} transform={`translate(${cx0} ${cy0})`} opacity={d ? 0.18 : 1} className="cursor-pointer transition-opacity duration-300"
                  role="button" tabIndex={0} aria-label={`${s.site.title || s.site.url} : ${STATE_WORD[st].toLowerCase()}`}
                  onClick={(e) => { e.stopPropagation(); onSite(s); }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSite(s); } }}
                  onPointerEnter={(e) => onTip(s, e)} onPointerLeave={() => onTip(null)}>
                  <circle r={CELL / 2} fill="transparent" />
                  {st === 'down' && <circle r={2.6} fill={STATE_COLOR[st]} className="ping" opacity={0.6} />}
                  <circle r={sel ? 2.9 : 2.3} fill={st === 'unknown' ? 'transparent' : STATE_COLOR[st]} stroke={STATE_COLOR[st]} strokeWidth={0.6}
                    style={st !== 'unknown' ? { filter: `drop-shadow(0 0 1.5px ${STATE_COLOR[st]})` } : undefined} />
                  {ring && <circle r={3.4} fill="none" stroke="var(--c-icon)" strokeWidth={0.6} strokeDasharray={iconIssue(s) === 'none' ? '1 0.8' : undefined} />}
                  {sel && <circle r={3.6} fill="none" stroke="var(--hud)" strokeWidth={0.5} />}
                </g>
              );
            }) : (
              // widget sans site : quelques lignes, comme un aperçu
              Array.from({ length: Math.max(1, Math.min(3, Math.floor((h - TITLE - 2) / 4))) }, (_, k) => (
                <rect key={k} x={x + 2.5} y={y + TITLE + 1 + k * 4} width={(width - 5) * (k % 2 ? 0.55 : 0.8)} height={1.6} rx={0.8} fill="var(--c-widget)" opacity={0.28} className="pointer-events-none" />
              ))
            )}
          </g>
        );
      })}
      {!g.boxes.length && <text x={W / 2} y={g.H / 2} textAnchor="middle" fontSize={5} fill="var(--muted)">page vide</text>}
    </svg>
  );
}

/** L'œil de Glance : une amande, un iris qui regarde l'écran survolé, un battement de paupière. */
function Eye({ x, y, look }: { x: number; y: number; look: { x: number; y: number } | null }) {
  return (
    <svg className="pointer-events-none absolute z-10 overflow-visible" style={{ left: x - 30, top: y - 15, width: 60, height: 30 }} viewBox="-30 -15 60 30" aria-hidden>
      <path d="M-27 0C-17 -13 17 -13 27 0C17 13 -17 13 -27 0Z" fill="var(--bg)" stroke="var(--hud)" strokeWidth={1.6} style={{ filter: 'drop-shadow(0 0 6px color-mix(in srgb, var(--hud) 50%, transparent))' }} />
      {/* au repos, l'iris parcourt les écrans ; au survol, il regarde l'écran visé */}
      <g className={look ? undefined : 'glance-eye'} style={look ? { transform: `translate(${look.x}px, ${look.y}px)`, transition: 'transform .35s ease' } : undefined}>
        <circle r={6.5} fill="none" stroke="var(--hud)" strokeWidth={1.6} />
        <circle r={2} fill="var(--text)" />
      </g>
    </svg>
  );
}

// ---------- Fenêtres ----------

const editLink = (file: string | null, line: number | null) => (file ? `/yaml?fichier=${encodeURIComponent(file)}${line ? `&ligne=${line}` : ''}` : '/yaml');

function SiteRowItem({ s, onClick, right }: { s: MapSite; onClick?: () => void; right?: ReactNode }) {
  const st = siteState(s);
  return (
    <li>
      <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12.5px] hover:bg-panel-2">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: STATE_COLOR[st] }} />
        <span className="min-w-0 flex-1 truncate text-text">{s.site.title || s.site.url}</span>
        {right ?? <span className="num shrink-0 text-[11.5px]" style={{ color: STATE_COLOR[st] }}>{s.st ? (s.st.up ? `${s.st.ms} ms` : s.st.status ? `HTTP ${s.st.status}` : 'injoignable') : '—'}</span>}
      </button>
    </li>
  );
}

function SiteBody({ s }: { s: MapSite }) {
  const st = s.st;
  const issue = iconIssue(s);
  return <>
    <div className="mb-3 flex items-center gap-3">
      <IconPreview s={s.site} size={34} />
      <div className="min-w-0">
        <div className="truncate font-display text-base font-semibold text-text">{s.site.title || 'Sans titre'}</div>
        <a href={s.site.url} target="_blank" rel="noreferrer" className="block truncate font-mono text-[11.5px] text-muted hover:text-hud">{s.site.url}</a>
      </div>
    </div>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Réponse" value={st?.ms != null ? `${st.ms} ms` : '—'} color={st ? STATE_COLOR[siteState(s)] : undefined} />
      <HudStat label="Code" value={st?.status ?? '—'} />
      <HudStat label="Section" value={<span className="text-sm">{s.section || '—'}</span>} />
    </div>
    {st && !st.up && <p className="mb-1.5 text-[12px] text-bad">{st.error}</p>}
    {st?.target && st.target !== s.site.url && <p className="mb-1.5 text-[11.5px] text-muted">Testé sur <span className="font-mono">{st.target}</span> (check-url).</p>}
    {issue && <p className="mb-1.5 text-[11.5px]" style={{ color: 'var(--c-icon)' }}>{issue === 'none' ? 'Pas d’icône : Glance affiche la première lettre.' : `Icône introuvable (${st?.iconError}) : ${s.site.icon}`}</p>}
    {st?.ms != null && st.up && st.ms >= SLOW_MS && <p className="mb-1.5 text-[11.5px] text-warn">Plus d’une seconde pour répondre.</p>}
    <Link to={`/monitors#${sectionId(s.file, s.path)}`} className="label mt-2 inline-block hover:text-hud" style={{ color: 'var(--hud)' }}>modifier dans Monitors →</Link>
  </>;
}

function WidgetBody({ w, onSite }: { w: MapWidget; onSite: (s: MapSite) => void }) {
  return <>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Type" value={<span className="text-sm">{w.type}</span>} />
      {w.sites ? <>
        <HudStat label="Sites" value={w.sites.length} color="var(--hud)" />
        <HudStat label="En ligne" value={w.sites.filter((s) => s.st?.up).length} color="var(--good)" />
      </> : <HudStat label="Fichier" value={<span className="text-[12px]">{w.file?.split('/').pop() ?? '—'}</span>} />}
    </div>
    {w.sites && (
      <ul className="max-h-56 space-y-0.5 overflow-y-auto pr-1">{w.sites.map((s) => <SiteRowItem key={s.key} s={s} onClick={() => onSite(s)} />)}</ul>
    )}
    {w.children && <p className="text-[12px] text-muted">Contient {w.children.map((c) => c.title || c.type).join(', ')}.</p>}
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
      {w.monitor && <Link to={`/monitors#${sectionId(w.monitor.file, w.monitor.path)}`} className="label hover:text-hud" style={{ color: 'var(--hud)' }}>modifier dans Monitors →</Link>}
      {w.file && <Link to={editLink(w.file, w.line)} className="label hover:text-hud">{w.file}{w.line ? `:${w.line}` : ''} →</Link>}
    </div>
  </>;
}

function PageBody({ p, onWidget }: { p: MapPage; onWidget: (w: MapWidget) => void }) {
  const mons = p.columns.flatMap((c) => c.widgets).filter((w) => w.sites);
  const down = p.sites.filter((s) => siteState(s) === 'down');
  return <>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Colonnes" value={p.columns.map((c) => (c.size === 'small' ? 'S' : 'F')).join(' ') || '—'} />
      <HudStat label="Widgets" value={p.widgets} />
      <HudStat label="Sites" value={`${p.sites.filter((s) => s.st?.up).length}/${p.sites.length}`} color="var(--hud)" />
    </div>
    {down.length > 0 && <p className="mb-2 text-[12px] text-bad">Hors ligne : {names(down.map((s) => s.site.title || s.site.url || '?'), 4)}.</p>}
    {mons.length ? (
      <ul className="space-y-0.5">
        {mons.map((w) => {
          const t = groupTone(w.sites!);
          return (
            <li key={w.id}><button type="button" onClick={() => onWidget(w)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12.5px] hover:bg-panel-2">
              <StatusDot tone={t} size={6} /><span className="min-w-0 flex-1 truncate text-text">{w.title || 'Sans titre'}</span>
              <span className="num text-[11.5px] text-muted">{w.sites!.filter((s) => s.st?.up).length}/{w.sites!.length}</span>
            </button></li>
          );
        })}
      </ul>
    ) : <p className="text-[12.5px] text-muted">Aucun monitor sur cette page.</p>}
  </>;
}

function ZoneBody({ zone, d, ov, storage, onSite }: { zone: Zone; d: Derived; ov: Overview; storage?: StorageState; onSite: (s: MapSite) => void }) {
  if (zone === 'down') return d.down.length ? (
    <ul className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
      {d.down.map((s) => <SiteRowItem key={s.key} s={s} onClick={() => onSite(s)} right={<span className="max-w-[45%] truncate text-[11px] text-bad">{s.st?.error}</span>} />)}
    </ul>
  ) : <p className="text-sm text-muted">Tous les sites vérifiés répondent{d.unknown.length ? ` (${d.unknown.length} pas encore vérifiés)` : ''}.</p>;
  if (zone === 'slow') {
    const list = [...d.up].sort((a, b) => (b.st!.ms ?? 0) - (a.st!.ms ?? 0)).slice(0, 8);
    return <>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <HudStat label="Médiane" value={d.medianMs != null ? `${Math.round(d.medianMs)} ms` : '—'} color="var(--c-speed)" />
        <HudStat label="Lents" value={d.slow.length} />
        <HudStat label="Seuil" value="1 s" />
      </div>
      <div className="label mb-1 !text-[9px]">Les plus lents</div>
      <ul className="space-y-0.5">{list.map((s) => <SiteRowItem key={s.key} s={s} onClick={() => onSite(s)} />)}</ul>
    </>;
  }
  if (zone === 'icons') {
    const list = [...d.brokenIcon, ...d.noIcon];
    return list.length ? (
      <ul className="max-h-64 space-y-0.5 overflow-y-auto pr-1">
        {list.map((s) => <SiteRowItem key={s.key} s={s} onClick={() => onSite(s)}
          right={<span className="shrink-0 text-[11px]" style={{ color: 'var(--c-icon)' }}>{iconIssue(s) === 'none' ? 'pas d’icône' : 'introuvable'}</span>} />)}
      </ul>
    ) : <p className="text-sm text-muted">Chaque site a une icône qui s’affiche.</p>;
  }
  if (zone === 'config') {
    const list = [...d.badFiles, ...d.warnFiles];
    return <>
      <div className="mb-3 grid grid-cols-3 gap-2">
        <HudStat label="Fichiers" value={d.files.length} color="var(--c-yaml)" />
        <HudStat label="En erreur" value={d.badFiles.length} color={d.badFiles.length ? 'var(--bad)' : undefined} />
        <HudStat label="Non inclus" value={d.orphans.length} />
      </div>
      {list.length > 0 && (
        <ul className="mb-2 space-y-1">
          {list.map((f) => {
            const m = f.errors[0] ?? f.warnings[0];
            return (
              <li key={f.name}><Link to={editLink(m?.file ?? f.name, m?.line ?? null)} className="block rounded px-1.5 py-1 hover:bg-panel-2">
                <span className="flex items-center gap-2 text-[12.5px]"><span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', f.errors.length ? 'bg-bad' : 'bg-warn')} />
                  <span className="min-w-0 flex-1 truncate font-mono text-text">{f.name}</span>
                  <span className="num text-[11px] text-muted">{f.errors.length + f.warnings.length}</span></span>
                <span className="block truncate pl-3.5 text-[11.5px] text-muted">{m?.line ? `ligne ${m.line} : ` : ''}{m?.message}</span>
              </Link></li>
            );
          })}
        </ul>
      )}
      {d.orphans.length > 0 && <p className="text-[11.5px] text-muted">Pas inclus par {ov.main ?? 'glance.yml'} (Glance ne les lit pas) : <span className="font-mono">{d.orphans.map((f) => f.name).join(', ')}</span>.</p>}
      {!list.length && !d.orphans.length && <p className="text-sm text-muted">Tous les fichiers sont valides et inclus.</p>}
    </>;
  }
  return <>
    <div className="mb-3 grid grid-cols-3 gap-2">
      <HudStat label="Réponse" value={storage?.ok ? `${storage.ms} ms` : '—'} color={storage?.ok ? 'var(--good)' : 'var(--bad)'} />
      <HudStat label="Lecture" value={`${ov.readMs} ms`} />
      <HudStat label="Images" value={ov.assets?.length ?? '—'} />
    </div>
    <p className="break-all font-mono text-[11.5px] text-muted">{storage?.label}</p>
    {storage?.error && <p className="mt-1.5 text-[12px] text-bad">{storage.error}</p>}
    <p className="mt-2 text-[11.5px] text-muted">Lecture de tous les fichiers ({d.files.length}) en {ov.readMs} ms pour cette carte.</p>
  </>;
}
