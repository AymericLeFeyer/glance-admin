// Monitors : tableau WYSIWYG de toutes les sections `type: monitor` (titre, URL, icône, options avancées),
// glisser-déposer, ajout / suppression de sites et de sections. Les commentaires du YAML sont conservés par le serveur.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronDown, GripVertical, ImagePlus, LayoutList, Plus, Trash2, X } from 'lucide-react';
import { Empty, PageHeader, StatusDot, cx, type HudTone } from 'vibe-design';
import { api, siteKey, useAssets, useMonitors, useStatus, SLOW_MS, type MonitorFile, type MonitorWidget, type Site, type SiteStatus } from '@/lib/api';
import { iconSrc } from '@/lib/icons';
import { confirmBox, Modal } from '@/components/Dialogs';
import { ImagePicker } from '@/components/Gallery';

export const sectionId = (file: string, path: MonitorWidget['path']) => `m-${file}-${path.join('.')}`.replace(/[^\w.-]/g, '-');

export function MonitorsPage() {
  const { data: groups, error, isLoading } = useMonitors();
  const { data: status } = useStatus();
  const qc = useQueryClient();
  // empreinte de chaque fichier : partagée par ses sections (enregistrer l'une ne bloque pas l'autre)
  const [hashes, setHashes] = useState<Record<string, string>>({});
  useEffect(() => { if (groups) setHashes(Object.fromEntries(groups.map((g) => [g.file, g.hash]))); }, [groups]);
  const [creating, setCreating] = useState(false);
  const [picker, setPicker] = useState<((u: string | null) => void) | null>(null);
  const pickImage = () => new Promise<string | null>((resolve) => setPicker(() => resolve));
  const byKey = useMemo(() => new Map((status?.sites ?? []).map((s) => [siteKey(s.file, s.path, s.i), s])), [status]);

  // arrivée depuis le centre de contrôle (#m-fichier-chemin) : la section défile jusqu'à l'écran et s'allume
  const { hash } = useLocation();
  useEffect(() => {
    if (!groups || !hash) return;
    const el = document.getElementById(decodeURIComponent(hash.slice(1)));
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.dataset.flash = 'true';
    const t = setTimeout(() => delete el.dataset.flash, 1800);
    return () => clearTimeout(t);
  }, [groups, hash]);

  const reload = () => Promise.all(['monitors', 'overview', 'status'].map((k) => qc.invalidateQueries({ queryKey: [k] })));
  const count = groups?.reduce((n, g) => n + g.widgets.length, 0) ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader kicker="Disponibilité des services" title="Monitors" right={<>
        {groups && <span className="chip border-line text-muted">{count} section{count > 1 ? 's' : ''}</span>}
        <button type="button" className="btn btn-primary" disabled={!groups?.length} onClick={() => setCreating(true)}><Plus size={14} />Nouvelle section</button>
      </>} />
      {error ? <Empty>{(error as Error).message}</Empty>
        : isLoading || !groups ? <Empty>Chargement…</Empty>
        : !groups.length ? <Empty>Aucun widget « monitor » trouvé dans la config.</Empty>
        : groups.flatMap((g) => g.widgets.map((w) => (
          // la clé change avec le fichier : une modification faite ailleurs (éditeur YAML) recharge la section
          <Section key={`${g.file}${JSON.stringify(w.path)}${g.hash}`} group={g} widget={w} hash={hashes[g.file] ?? g.hash}
            onHash={(h) => setHashes((x) => ({ ...x, [g.file]: h }))} onReload={reload} pickImage={pickImage} status={byKey} />
        )))}
      {groups && <NewSection open={creating} groups={groups} hashes={hashes} onClose={() => setCreating(false)} onDone={reload} />}
      <ImagePicker open={!!picker} onClose={(u) => { picker?.(u); setPicker(null); }} />
    </div>
  );
}

function NewSection({ open, groups, hashes, onClose, onDone }: { open: boolean; groups: MonitorFile[]; hashes: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [file, setFile] = useState(groups[0]?.file ?? '');
  useEffect(() => { if (open) { setTitle(''); setFile((f) => (groups.some((g) => g.file === f) ? f : groups[0]?.file ?? '')); } }, [open, groups]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/monitors', 'POST', { file, hash: hashes[file], title: title.trim() });
      toast.success('Section créée');
      onClose();
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Nouvelle section" icon={LayoutList}>
      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1"><span className="label">Titre</span>
          <input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ex. Maison connectée" className="w-full" /></label>
        <label className="block space-y-1"><span className="label">Fichier</span>
          <select value={file} onChange={(e) => setFile(e.target.value)} className="w-full font-mono text-[13px]">
            {groups.map((g) => <option key={g.file} value={g.file}>{g.file}</option>)}
          </select></label>
        <p className="text-[11.5px] text-muted">La section est ajoutée après le dernier monitor du fichier.</p>
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn" onClick={onClose}>Annuler</button>
          <button type="submit" className="btn btn-primary">Créer</button>
        </div>
      </form>
    </Modal>
  );
}

type Row = Site & { _key: number };
let keySeq = 0;
const withKeys = (sites: Site[]): Row[] => sites.map((s) => ({ ...s, _key: ++keySeq }));

function Section({ group, widget: initial, hash, onHash, onReload, pickImage, status }: {
  group: MonitorFile; widget: MonitorWidget; hash: string; onHash: (h: string) => void; onReload: () => void;
  pickImage: () => Promise<string | null>; status: Map<string, SiteStatus>;
}) {
  const [widget, setWidget] = useState(initial);
  const [sites, setSites] = useState<Row[]>(() => withKeys(initial.sites));
  const [title, setTitle] = useState(initial.title);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [drag, setDrag] = useState<{ from: number; over: number | null; after: boolean } | null>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);

  const mark = () => setDirty(true);
  const edit = (i: number, patch: Partial<Site>) => { setSites((xs) => xs.map((s, j) => (j === i ? { ...s, ...patch } : s))); mark(); };
  const addSite = () => { setSites((xs) => [...xs, { title: '', url: '', _key: ++keySeq }]); focusLast.current = true; mark(); };
  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    rowsRef.current?.querySelector<HTMLInputElement>('[data-row]:last-child input[data-field="title"]')?.focus();
  }, [sites.length]);

  const move = (from: number, to: number) => {
    if (from === to || from + 1 === to) return;
    setSites((xs) => {
      const next = [...xs];
      const [x] = next.splice(from, 1);
      next.splice(to > from ? to - 1 : to, 0, x);
      return next;
    });
    mark();
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await api<{ hash: string; widgets: MonitorWidget[] }>('/api/monitors', 'PUT', {
        file: group.file, path: widget.path, hash, title, sites: sites.map(({ _key, ...s }) => s),
      });
      onHash(res.hash);
      const fresh = res.widgets.find((x) => JSON.stringify(x.path) === JSON.stringify(widget.path));
      if (fresh) { setWidget(fresh); setSites(withKeys(fresh.sites)); setTitle(fresh.title); }
      setDirty(false);
      toast.success(`${group.file} enregistré, Glance recharge tout seul`);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const cancel = () => { setSites(withKeys(widget.sites)); setTitle(widget.title); setDirty(false); };
  const remove = async () => {
    const ok = await confirmBox({
      title: 'Supprimer la section', ok: 'Supprimer', danger: true,
      message: <>Supprimer la section <b>« {title || 'sans titre'} »</b> et ses {sites.length} site{sites.length > 1 ? 's' : ''} ? Une copie <code>.bak</code> du fichier est conservée.</>,
    });
    if (!ok) return;
    try {
      await api('/api/monitors', 'DELETE', { file: group.file, path: widget.path, hash });
      toast.success('Section supprimée');
      onReload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // même largeur de colonnes sur toutes les lignes (la dernière, celle des actions, est fixe)
  const grid = 'grid grid-cols-[20px_30px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 md:grid-cols-[20px_30px_minmax(110px,1fr)_minmax(170px,2fr)_minmax(120px,1fr)_104px] lg:grid-cols-[20px_30px_minmax(110px,1fr)_minmax(170px,2fr)_minmax(120px,1fr)_236px]';
  return (
    <section id={sectionId(group.file, widget.path)} className="panel scroll-mt-24 transition-shadow data-[flash=true]:shadow-[0_0_0_2px_var(--hud),0_0_30px_-6px_var(--hud)]">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2.5 md:px-4">
        <span className="h-3 w-[3px] shrink-0 rounded-full bg-hud shadow-[0_0_8px_var(--hud)]" />
        <input value={title} onChange={(e) => { setTitle(e.target.value); mark(); }} placeholder="Titre de la section" aria-label="Titre de la section"
          className="w-60 max-w-[55vw] !border-transparent !bg-transparent !px-1.5 !py-1 font-display text-base font-semibold hover:!border-line focus:!border-hud focus:!bg-panel-2" />
        <span className="chip border-line text-muted">{sites.length} site{sites.length > 1 ? 's' : ''}</span>
        <span className="chip border-line font-mono text-faint" title="Fichier">{group.file}</span>
        <button type="button" className="btn ml-auto !border-transparent !bg-transparent text-muted hover:!text-bad" onClick={remove}><Trash2 size={14} /><span className="hidden sm:inline">Supprimer la section</span></button>
      </header>

      <div className={cx(grid, 'hidden px-3 pb-1 pt-2.5 md:grid md:px-4')}>
        <span /><span /><span className="label">Titre</span><span className="label">URL</span><span className="label">Icône</span><span />
      </div>

      <div ref={rowsRef} className="py-1">
        {sites.map((s, i) => (
          <SiteRow key={s._key} s={s} i={i} grid={grid} last={i === sites.length - 1} open={open.has(s._key)}
            st={s._i !== undefined && !dirty ? status.get(siteKey(group.file, widget.path, s._i)) : undefined}
            onToggle={() => setOpen((o) => { const n = new Set(o); if (n.has(s._key)) n.delete(s._key); else n.add(s._key); return n; })}
            onEdit={(p) => edit(i, p)} onDelete={() => { setSites((xs) => xs.filter((_, j) => j !== i)); mark(); }} onAdd={addSite}
            onPick={async () => { const u = await pickImage(); if (u) edit(i, { icon: u }); }}
            drag={drag} setDrag={setDrag} onDrop={(to) => { if (drag) move(drag.from, to); setDrag(null); }} />
        ))}
        {!sites.length && <div className="px-4 py-3 text-[13px] text-muted">Aucun site dans cette section.</div>}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-line-soft px-3 py-2.5 md:px-4">
        <button type="button" className="btn !border-transparent !bg-transparent text-hud" onClick={addSite}><Plus size={14} />Ajouter un site</button>
        {dirty && <span className="text-[12px] text-warn">Modifications non enregistrées</span>}
        <span className="flex-1" />
        {dirty && <button type="button" className="btn" onClick={cancel}>Annuler</button>}
        <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </footer>
    </section>
  );
}

function siteTone(st: SiteStatus | undefined): HudTone {
  if (!st) return 'none';
  if (!st.up) return 'bad';
  return st.ms !== null && st.ms >= SLOW_MS ? 'warn' : 'good';
}

export function IconPreview({ s, size = 26 }: { s: Site; size?: number }) {
  const { data } = useAssets();
  const src = iconSrc(s.icon, data?.url, data?.files);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [src?.src]);
  const letter = (s.title || s.url || '?').trim()[0]?.toUpperCase() ?? '?';
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-md border border-line-soft bg-panel-2 font-display text-[12px] font-bold text-muted" style={{ width: size, height: size }}>
      {src && !broken ? <img src={src.src} alt="" onError={() => setBroken(true)} className={cx('object-contain', src.mono && 'ico-mono')} style={{ width: size * 0.68, height: size * 0.68 }} /> : letter}
    </span>
  );
}

function SiteRow({ s, i, grid, last, open, st, onToggle, onEdit, onDelete, onAdd, onPick, drag, setDrag, onDrop }: {
  s: Row; i: number; grid: string; last: boolean; open: boolean; st?: SiteStatus;
  onToggle: () => void; onEdit: (p: Partial<Site>) => void; onDelete: () => void; onAdd: () => void; onPick: () => void;
  drag: { from: number; over: number | null; after: boolean } | null; setDrag: (d: { from: number; over: number | null; after: boolean } | null) => void; onDrop: (to: number) => void;
}) {
  const [draggable, setDraggable] = useState(false);
  const input = (key: 'title' | 'url' | 'icon', ph: string, cls = '') => (
    <input data-field={key} value={(s[key] as string) ?? ''} placeholder={ph} spellCheck={false} aria-label={key === 'title' ? 'Titre' : key === 'url' ? 'URL' : 'Icône'}
      onChange={(e) => onEdit({ [key]: e.target.value })}
      onKeyDown={(e) => { if (e.key === 'Enter' && last && key !== 'title') { e.preventDefault(); onAdd(); } }}
      className={cx('min-w-0 !border-transparent !bg-transparent !px-2 !py-1.5 hover:!border-line focus:!border-hud focus:!bg-panel-2', cls)} />
  );
  const alt = ([] as (number | string)[]).concat(s['alt-status-codes'] ?? []).join('/');
  const badges = [s['allow-insecure'] && 'insecure', s['same-tab'] && 'même onglet', alt, s['check-url'] && 'check-url'].filter(Boolean) as string[];
  const tone = siteTone(st);
  const over = drag && drag.over === i;
  return (
    <div data-row draggable={draggable}
      onDragStart={(e) => { setDrag({ from: i, over: null, after: false }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
      onDragEnd={() => { setDraggable(false); setDrag(null); }}
      onDragOver={(e) => {
        if (!drag) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        if (drag.over !== i || drag.after !== after) setDrag({ ...drag, over: i, after });
      }}
      onDrop={(e) => { e.preventDefault(); if (drag) onDrop(i + (drag.after ? 1 : 0)); }}
      className={cx('group relative px-3 py-0.5 transition-colors hover:bg-panel-2/50 md:px-4', drag?.from === i && 'opacity-40', over && (drag.after ? 'drop-after' : 'drop-before'))}>
      <div className={grid}>
        <span onMouseDown={() => setDraggable(true)} onMouseUp={() => setDraggable(false)} title="Glisser pour réordonner"
          className="cursor-grab text-faint opacity-60 transition group-hover:opacity-100"><GripVertical size={16} /></span>
        <span className="relative" title={st ? (st.up ? `En ligne${st.status ? ` (HTTP ${st.status})` : ''} · ${st.ms} ms` : `Hors ligne : ${st.error}`) : undefined}>
          <IconPreview s={s} />
          {st && <span className="absolute -bottom-0.5 -right-0.5"><StatusDot tone={tone} size={7} /></span>}
        </span>
        {input('title', 'Titre', 'font-medium')}
        <span className="col-start-3 row-start-2 min-w-0 md:col-auto md:row-auto">{input('url', 'https://…', 'w-full font-mono text-[12.5px] text-muted')}</span>
        <span className="col-start-3 row-start-3 flex min-w-0 items-center md:col-auto md:row-auto">
          {input('icon', 'si:nom, sh:nom, mdi:nom, URL…', 'flex-1 font-mono text-[12.5px] text-muted')}
          <button type="button" onClick={onPick} title="Choisir dans la banque d’images" aria-label="Choisir dans la banque d’images"
            className="shrink-0 rounded p-1 text-faint transition hover:text-hud group-hover:text-muted"><ImagePlus size={15} /></button>
        </span>
        <span className="col-start-4 row-span-3 row-start-1 flex items-center justify-end gap-1 md:col-auto md:row-auto md:row-span-1">
          <span className="hidden gap-1 lg:flex">{badges.map((b) => <span key={b} className="chip border-line-soft !py-0 !text-[10px] text-muted">{b}</span>)}</span>
          <button type="button" onClick={onToggle} aria-expanded={open} title="Options avancées"
            className={cx('inline-flex items-center gap-1 rounded px-1.5 py-1 text-[12px] transition hover:text-text', open || badges.length ? 'text-hud' : 'text-muted')}>
            <span className="hidden sm:inline">Options</span>{badges.length > 0 && <span className="num text-[10px] lg:hidden">{badges.length}</span>}<ChevronDown size={13} className={cx('transition-transform', open && 'rotate-180')} />
          </button>
          <button type="button" onClick={onDelete} title="Supprimer ce site" aria-label="Supprimer ce site" className="rounded p-1 text-faint transition hover:text-bad"><X size={15} /></button>
        </span>
      </div>
      {open && (
        <div className="grid gap-x-4 gap-y-2.5 pb-3 pl-0 pt-2 sm:grid-cols-2 md:pl-[58px] lg:grid-cols-3">
          <Field label="URL testée (si différente de l’URL)" ph="https://…" value={s['check-url'] ?? ''} onChange={(v) => onEdit({ 'check-url': v })} />
          <Field label="Délai (timeout)" ph="3s" value={s.timeout ?? ''} onChange={(v) => onEdit({ timeout: v })} />
          <Field label="Codes HTTP acceptés en plus" ph="401, 403" value={Array.isArray(s['alt-status-codes']) ? s['alt-status-codes'].join(', ') : s['alt-status-codes'] ?? ''}
            onChange={(v) => onEdit({ 'alt-status-codes': v })} />
          <Check label="Certificat non valide accepté" on={!!s['allow-insecure']} onChange={(v) => onEdit({ 'allow-insecure': v })} />
          <Check label="Ouvrir dans le même onglet" on={!!s['same-tab']} onChange={(v) => onEdit({ 'same-tab': v })} />
          <Check label="Masquer l’URL" on={!!s['hide-url']} onChange={(v) => onEdit({ 'hide-url': v })} />
          {st && !st.up && <p className="text-[12px] text-bad sm:col-span-2 lg:col-span-3">Dernière vérification : {st.error}{st.target !== st.url ? ` (sur ${st.target})` : ''}.</p>}
        </div>
      )}
    </div>
  );
}

function Field({ label, ph, value, onChange }: { label: string; ph: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] text-muted">{label}</span>
      <input value={value} placeholder={ph} onChange={(e) => onChange(e.target.value)} spellCheck={false} className="!py-1.5 font-mono text-[12.5px]" />
    </label>
  );
}
function Check({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 self-end py-1.5 text-[13px]">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="!h-4 !w-4 !p-0 accent-[var(--hud)]" />
      {label}
    </label>
  );
}
