// Centre de contrôle : à gauche la carte du tableau de bord Glance (pages, colonnes, widgets, sites en points) ;
// à droite « En bref » (une pastille par sujet) et les indices ; dessous quelques chiffres.
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Activity, FileWarning, HardDrive, ImageOff, Timer, type LucideIcon } from 'lucide-react';
import { BriefTag, Empty, HudPop, Indices, Notice, PageHeader, Panel, Stat, cx, useDismiss, useMedia, type HudTone, type IndexItem } from 'vibe-design';
import { useMonitors, useOverview, useStatus, useStorage } from '@/lib/api';
import { derive, names, plural, type Derived } from '@/lib/derive';
import { GlanceMap, type Zone } from '@/components/GlanceMap';

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : null);
const title = (s: { site: { title?: string; url?: string } }) => s.site.title || s.site.url || '?';

export function ControlPage() {
  const { data: ov, error } = useOverview();
  const { data: monitors } = useMonitors();
  const { data: status, isFetching } = useStatus();
  const { data: storage } = useStorage();
  const d = useMemo(() => derive(ov, monitors, status), [ov, monitors, status]);
  const desktop = useMedia('(min-width: 1024px)');
  const gauge = useMedia('(min-width: 640px)') ? 104 : 92;

  // « En bref » : survol → aperçu sur la carte ; clic → la zone s'ouvre sur la carte (ordinateur) ou en fenêtre (téléphone)
  const [preview, setPreview] = useState<Zone | null>(null);
  const [pinned, setPinned] = useState<Zone | null>(null);
  const [pin, setPin] = useState<{ zone: Zone; n: number } | null>(null);
  const [open, setOpen] = useState<Zone | null>(null);
  const brief = useDismiss<HTMLDivElement>(open !== null, () => setOpen(null));
  const scanRef = useRef<HTMLDivElement>(null);
  const pick = (z: Zone) => {
    if (!desktop) return setOpen(z);
    setPin({ zone: z, n: Date.now() });
    const r = scanRef.current?.getBoundingClientRect();
    if (r && (r.bottom < 120 || r.top > window.innerHeight - 120)) scanRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const highlight = preview ?? pinned;

  const items = useMemo(() => brief_(d, storage && { ok: storage.ok, ms: storage.ms, label: storage.label, error: storage.error, kind: storage.kind }), [d, storage]);
  const indices = useMemo(() => indices_(d), [d]);
  const wide = (n: number) => n === 0 || (n === items.length - 1 && n % 2 === 1);

  if (error) return <div className="space-y-5"><PageHeader kicker="Centre de contrôle" title="Glance Admin" /><Notice tone="warn">{(error as Error).message}</Notice></div>;

  return (
    <div className="space-y-5 lg:space-y-4">
      <PageHeader kicker="Centre de contrôle" title={ov?.main ? `${plural(d.pages.length, 'page')}, ${plural(d.shown.length, 'site')} surveillé${d.shown.length > 1 ? 's' : ''}` : 'Glance Admin'}
        right={<div className="flex flex-wrap gap-2"><Link to="/monitors" className="btn btn-primary"><Activity size={14} />Monitors</Link><Link to="/yaml" className="btn">Fichiers YAML</Link></div>} />

      {!ov ? <Empty>Lecture de la config…</Empty> : (
        <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr] lg:gap-4 [&>*]:min-w-0">
          <div ref={scanRef} className="scroll-mt-20">
            <Panel className="h-full overflow-hidden !p-0">
              <GlanceMap d={d} ov={ov} storage={storage} checkedAt={status?.checkedAt} fetching={isFetching && !status} highlight={highlight} pin={pin} onPin={setPinned} />
            </Panel>
          </div>

          <div className="flex flex-col gap-5 lg:gap-4">
            <Panel title="En bref" accent="var(--hud)" className="flex-1">
              {/* sur ordinateur, le clic ouvre la zone sur la carte : il ne doit pas atteindre le document (la carte le prendrait pour un clic « ailleurs ») */}
              <div ref={brief} className="grid gap-2.5 sm:grid-cols-2" onClick={(e) => { if (desktop) e.nativeEvent.stopImmediatePropagation(); }}>
                {items.map((it, n) => !desktop && open === it.key ? (
                  <HudPop key={it.key} title={it.label} color={it.color} tone={it.tone} word={it.word} icon={it.icon} onClose={() => setOpen(null)}
                    className={cx('w-full max-w-none', wide(n) && 'sm:col-span-2')}>
                    {it.body}
                  </HudPop>
                ) : (
                  <BriefTag key={it.key} icon={it.icon} label={it.label} tone={it.tone} word={it.word} text={it.text} color={it.color} wide={wide(n)}
                    on={desktop ? pinned === it.key || preview === it.key : false}
                    onPointerDown={(e) => desktop && e.nativeEvent.stopImmediatePropagation()}
                    onClick={() => pick(it.key)} onMouseEnter={() => desktop && setPreview(it.key)} onMouseLeave={() => setPreview(null)} />
                ))}
              </div>
            </Panel>
            <Panel title="Indices" accent="var(--hud)">
              <Indices size={gauge} items={indices} />
            </Panel>
          </div>
        </div>
      )}

      {ov && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Pages" value={d.pages.length} color="var(--hud)" sub={`${plural(d.columns, 'colonne')} · ${plural(d.widgets, 'widget')}`} />
          <Stat label="Sites surveillés" value={d.shown.length} color="var(--hud)"
            sub={`${plural(d.pages.reduce((n, p) => n + p.columns.flatMap((c) => c.widgets).filter((w) => w.sites).length, 0), 'section')} de monitors`} />
          <Stat label="Réponse médiane" value={d.medianMs != null ? Math.round(d.medianMs) : '—'} unit="ms" color="var(--c-speed)"
            sub={d.up.length ? `la plus lente : ${title([...d.up].sort((a, b) => (b.st!.ms ?? 0) - (a.st!.ms ?? 0))[0])}` : 'pas encore vérifié'} />
          <Stat label="Banque d’images" value={ov.assets?.length ?? '—'} color="var(--c-icon)"
            sub={ov.assets ? `${ov.assets.filter((a) => a.used).length} utilisée${ov.assets.filter((a) => a.used).length > 1 ? 's' : ''} dans la config` : 'indisponible'} />
        </div>
      )}
    </div>
  );
}

interface Item { key: Zone; label: string; icon: LucideIcon; color: string; tone: HudTone; word?: string; text: string; body: ReactNode }

/** Les pastilles « En bref » (avec le contenu de leur fenêtre sur téléphone). */
function brief_(d: Derived, storage?: { ok: boolean; ms: number; label: string; error: string | null; kind: string }): Item[] {
  const checked = d.checked.length;
  const down = d.down.length;
  const list = (xs: { key: string; site: { title?: string; url?: string } }[], right: (k: string) => ReactNode) => (
    <ul className="space-y-0.5">{xs.slice(0, 10).map((s) => <li key={s.key} className="flex items-center gap-2 text-[12.5px]"><span className="min-w-0 flex-1 truncate">{title(s)}</span>{right(s.key)}</li>)}</ul>
  );
  const iconsBad = d.brokenIcon.length, iconsNone = d.noIcon.length;
  const files = d.files.length;
  const valid = files - d.badFiles.length;
  return [
    {
      key: 'down', label: 'Services', icon: Activity, color: 'var(--hud)',
      tone: !checked ? 'none' : !down ? 'good' : down <= Math.max(1, checked / 10) ? 'warn' : 'bad',
      word: !checked ? 'En attente' : down ? `${down} hors ligne` : 'Tout répond',
      text: !d.shown.length ? 'Aucun site dans les monitors des pages.' : !checked ? `${plural(d.shown.length, 'site')} à vérifier…`
        : down ? `${d.up.length} en ligne sur ${checked} ; ${names(d.down.map(title))} ne ${down > 1 ? 'répondent' : 'répond'} pas.`
        : `Les ${checked} sites répondent${d.medianMs != null ? `, en ${Math.round(d.medianMs)} ms (médiane)` : ''}.`,
      body: down ? list(d.down, (k) => <span className="max-w-[50%] truncate text-[11px] text-bad">{d.down.find((x) => x.key === k)?.st?.error}</span>) : <p className="text-sm text-muted">Tous les sites vérifiés répondent.</p>,
    },
    {
      key: 'slow', label: 'Réactivité', icon: Timer, color: 'var(--c-speed)',
      tone: !d.up.length ? 'none' : !d.slow.length ? 'good' : d.slow.length <= 2 ? 'warn' : 'bad',
      word: !d.up.length ? undefined : d.slow.length ? `${d.slow.length} lent${d.slow.length > 1 ? 's' : ''}` : 'Rapide',
      text: !d.up.length ? 'Pas encore de mesure.' : d.slow.length ? `${names(d.slow.map(title))} : plus d’une seconde pour répondre.` : 'Tous les sites répondent en moins d’une seconde.',
      body: list([...d.up].sort((a, b) => (b.st!.ms ?? 0) - (a.st!.ms ?? 0)).slice(0, 6), (k) => <span className="num text-[11.5px] text-muted">{d.up.find((x) => x.key === k)?.st?.ms} ms</span>),
    },
    {
      key: 'icons', label: 'Icônes', icon: ImageOff, color: 'var(--c-icon)',
      tone: !d.shown.length ? 'none' : iconsBad >= 3 ? 'bad' : iconsBad || iconsNone ? 'warn' : 'good',
      word: iconsBad ? `${iconsBad} cassée${iconsBad > 1 ? 's' : ''}` : iconsNone ? `${iconsNone} sans` : 'Complètes',
      text: iconsBad || iconsNone
        ? [iconsBad && (iconsBad === 1 ? `Icône de ${title(d.brokenIcon[0])} introuvable` : `${iconsBad} icônes introuvables`), iconsNone && `${plural(iconsNone, 'site')} sans icône`].filter(Boolean).join(' ; ') + '.'
        : 'Chaque site a une icône qui s’affiche.',
      body: list([...d.brokenIcon, ...d.noIcon], (k) => <span className="text-[11px]" style={{ color: 'var(--c-icon)' }}>{d.noIcon.some((x) => x.key === k) ? 'pas d’icône' : 'introuvable'}</span>),
    },
    {
      key: 'config', label: 'Config', icon: FileWarning, color: 'var(--c-yaml)',
      tone: !files ? 'none' : d.badFiles.length ? 'bad' : d.warnFiles.length ? 'warn' : 'good',
      word: d.badFiles.length ? `${d.badFiles.length} en erreur` : d.warnFiles.length ? 'À revoir' : 'Valide',
      text: `${valid}/${files} fichiers valides${d.warnFiles.length ? ` ; ${plural(d.warnFiles.length, 'avertissement')}` : ''}${d.orphans.length ? `, ${d.orphans.length} non inclus` : ''}.`,
      body: <ul className="space-y-0.5">{[...d.badFiles, ...d.warnFiles].map((f) => (
        <li key={f.name}><Link to={`/yaml?fichier=${encodeURIComponent(f.name)}`} className="flex items-center gap-2 text-[12.5px] hover:text-hud">
          <span className={cx('h-1.5 w-1.5 rounded-full', f.errors.length ? 'bg-bad' : 'bg-warn')} /><span className="truncate font-mono">{f.name}</span></Link></li>
      ))}{!d.badFiles.length && !d.warnFiles.length && <li className="text-sm text-muted">Tous les fichiers sont valides.</li>}</ul>,
    },
    {
      key: 'storage', label: storage?.kind === 'local' ? 'Dossier local' : 'Connexion SSH', icon: HardDrive, color: 'var(--hud)',
      tone: !storage ? 'none' : !storage.ok ? 'bad' : storage.ms > 2000 ? 'warn' : 'good',
      word: !storage ? undefined : storage.ok ? `${storage.ms} ms` : 'Erreur',
      text: !storage ? 'Vérification…' : storage.ok ? `${storage.label.replace(/^(ssh|local):/, '')} répond.` : storage.error ?? 'Injoignable.',
      body: <p className="break-all font-mono text-[11.5px] text-muted">{storage?.label}</p>,
    },
  ];
}

/** Les indices (0 à 100), avec le calcul expliqué et les valeurs du moment. */
function indices_(d: Derived): IndexItem[] {
  const checked = d.checked.length;
  const iconBase = d.shown.length - d.iconUnknown.length;
  const files = d.files.length;
  const clean = d.files.filter((f) => !f.errors.length && !f.warnings.length).length;
  const health = files ? Math.round(((clean + 0.5 * d.warnFiles.length) / files) * 100) : null;
  return [
    {
      key: 'dispo', label: 'Dispo.', value: pct(d.up.length, checked), color: 'var(--hud)', title: 'Indice de disponibilité',
      explain: <>
        <p>La part des sites des monitors (ceux que Glance affiche sur ses pages) qui répondent : code HTTP sous 400, ou accepté par <b>alt-status-codes</b>, sur <b>check-url</b> s’il est donné, comme le fait Glance.</p>
        <p><b>{d.up.length}</b> en ligne sur <b>{checked}</b> vérifiés, soit <b>{pct(d.up.length, checked) ?? '—'} %</b>.{d.down.length ? <> Hors ligne : {names(d.down.map(title), 3)}.</> : null}</p>
      </>,
    },
    {
      key: 'icones', label: 'Icônes', value: pct(d.iconOk.length, iconBase), color: 'var(--c-icon)', title: 'Indice des icônes',
      explain: <>
        <p>La part des sites dont l’icône s’affiche : icône donnée (si:, sh:, di:, mdi:, URL ou image de la banque) et trouvée à son adresse. Un site sans icône ou dont l’icône est introuvable fait baisser l’indice ; les icônes servies par Glance lui-même (chemin relatif) ne comptent pas, faute de pouvoir les vérifier.</p>
        <p><b>{d.iconOk.length}</b> sur <b>{iconBase}</b>, soit <b>{pct(d.iconOk.length, iconBase) ?? '—'} %</b> ; {plural(d.noIcon.length, 'site')} sans icône, {plural(d.brokenIcon.length, 'icône introuvable', 'icônes introuvables')}.</p>
      </>,
    },
    {
      key: 'config', label: 'Config', value: health, color: 'var(--c-yaml)', title: 'Santé de la config',
      explain: <>
        <p>Les fichiers YAML lus tels que Glance les voit (inclusions <b>$include</b> résolues) : un fichier sans erreur ni avertissement compte 1, un fichier avec seulement des avertissements (type de widget inconnu, site sans url) compte ½, un fichier en erreur (YAML invalide, inclusion introuvable) compte 0.</p>
        <p><b>{clean}</b> propres, <b>{d.warnFiles.length}</b> avec avertissement, <b>{d.badFiles.length}</b> en erreur sur <b>{files}</b>, soit <b>{health ?? '—'}</b>.{d.orphans.length ? <> {plural(d.orphans.length, 'fichier')} {d.orphans.length > 1 ? 'ne sont inclus' : 'n’est inclus'} nulle part (sans effet sur l’indice).</> : null}</p>
      </>,
    },
  ];
}
