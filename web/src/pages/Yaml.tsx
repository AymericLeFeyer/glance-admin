// Fichiers YAML : liste des fichiers de config, éditeur CodeMirror (coloration, validation en direct,
// autocomplétion Glance, ⌘S), création de fichier, détection de modification concurrente (409).
// L'éditeur vit en dehors de la page : quitter l'onglet et y revenir garde le texte en cours et l'historique.
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { FileCode2, FilePlus2, Folder, Save } from 'lucide-react';
import { Empty, cx } from 'vibe-design';
import { api, useFiles, useOverview } from '@/lib/api';
import { createEditor, type YamlEditor } from '@/editor/editor';
import { confirmBox, promptBox } from '@/components/Dialogs';

// ---------- État de l'éditeur (module) ----------

interface Current { name: string; hash: string; original: string }
const store = {
  current: null as Current | null,
  dirty: false,
  status: { text: '', tone: '' as '' | 'ok' | 'err' },
  saving: false,
  version: 0,
};
const listeners = new Set<() => void>();
const emit = () => { store.version++; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
let editor: YamlEditor | null = null;
let onSaved: (() => void) | null = null;

function getEditor() {
  editor ??= createEditor({
    onChange: () => {
      if (!store.current) return;
      const d = editor!.value() !== store.current.original;
      if (d !== store.dirty || store.status.text !== (d ? 'Modifié' : '')) {
        store.dirty = d;
        store.status = { text: d ? 'Modifié' : '', tone: '' };
        emit();
      }
    },
    onSave: () => { void save(); },
  });
  return editor;
}

if (typeof window !== 'undefined') window.addEventListener('beforeunload', (e) => { if (store.dirty) e.preventDefault(); });

async function save() {
  const cur = store.current;
  if (!cur || !store.dirty || store.saving) return;
  store.saving = true;
  emit();
  const content = getEditor().value();
  try {
    const r = await api<{ hash: string }>('/api/file', 'PUT', { name: cur.name, content, hash: cur.hash });
    store.current = { ...cur, hash: r.hash, original: content };
    store.dirty = getEditor().value() !== content;
    store.status = { text: 'Enregistré, Glance recharge tout seul', tone: 'ok' };
    toast.success(`${cur.name} enregistré`);
    onSaved?.();
  } catch (e) {
    store.status = { text: (e as Error).message, tone: 'err' };
  } finally {
    store.saving = false;
    emit();
  }
}

async function openFile(name: string, line?: number) {
  if (name === store.current?.name) { if (line) getEditor().goto(line); return true; }
  if (store.dirty && store.current && !(await confirmBox({
    title: 'Modifications non enregistrées', ok: 'Abandonner', danger: true,
    message: <>Abandonner les modifications non enregistrées de <b>{store.current.name}</b> ?</>,
  }))) return false;
  try {
    const f = await api<{ content: string; hash: string }>(`/api/file?name=${encodeURIComponent(name)}`);
    store.current = { name, hash: f.hash, original: f.content };
    store.dirty = false;
    store.status = { text: '', tone: '' };
    const ed = getEditor();
    ed.open(f.content);
    if (line) ed.goto(line); else ed.focus();
    emit();
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

// ---------- Page ----------

export function YamlPage() {
  const { data: files, error } = useFiles();
  const { data: ov } = useOverview();
  const qc = useQueryClient();
  useSyncExternalStore(subscribe, () => store.version);
  const host = useRef<HTMLDivElement>(null);
  const [params, setParams] = useSearchParams();

  // l'éditeur (créé une fois) est posé dans la page à chaque visite
  useLayoutEffect(() => {
    const ed = getEditor();
    host.current?.appendChild(ed.dom);
    ed.remeasure();
    onSaved = () => { void Promise.all(['monitors', 'overview', 'status'].map((k) => qc.invalidateQueries({ queryKey: [k] }))); };
    return () => { ed.dom.remove(); onSaved = null; };
  }, [qc]);

  // ?fichier=…&ligne=… (depuis le centre de contrôle), sinon glance.yml ou le premier fichier
  const wanted = params.get('fichier');
  const line = Number(params.get('ligne')) || undefined;
  useEffect(() => {
    if (!files) return;
    if (wanted && files.includes(wanted)) {
      void openFile(wanted, line).then(() => setParams({}, { replace: true }));
    } else if (!store.current && files.length) {
      void openFile(files.includes('glance.yml') ? 'glance.yml' : files[0]);
    }
  }, [files, wanted, line, setParams]);

  const health = useMemo(() => new Map((ov?.files ?? []).map((f) => [f.name, f])), [ov]);

  const newFile = async () => {
    const cur = store.current?.name;
    let name = await promptBox({
      title: 'Nouveau fichier', ok: 'Créer', placeholder: 'widgets/jeux.yml', value: cur?.includes('/') ? cur.replace(/[^/]*$/, '') : '',
      message: <>Chemin du fichier dans le dossier de config (l’extension <code>.yml</code> est ajoutée si besoin).</>,
    });
    if (!name) return;
    name = name.trim().replace(/^\/+/, '');
    if (!/\.ya?ml$/.test(name)) name += '.yml';
    try {
      await api('/api/file', 'POST', { name, content: '' });
      await qc.invalidateQueries({ queryKey: ['files'] });
      await qc.invalidateQueries({ queryKey: ['overview'] });
      await openFile(name); // demande confirmation si le fichier courant a des modifications
      toast.success(`${name} créé`, { description: 'Glance ne le lit que s’il est référencé (« $include: … »).' });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // fichiers rangés par dossier
  const items: ({ dir: string } | { file: string })[] = [];
  let dir: string | null = null;
  for (const f of files ?? []) {
    const d = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '';
    if (d !== dir) { dir = d; if (d) items.push({ dir: d }); }
    items.push({ file: f });
  }
  const cur = store.current;

  return (
    <div className="-mx-3 -mt-5 grid grid-rows-[auto_1fr] md:-mx-8 md:-mb-10 md:-mt-8 md:h-dvh md:min-h-0 md:grid-cols-[250px_minmax(0,1fr)] md:grid-rows-1">
      <aside className="max-h-56 overflow-y-auto border-b border-line bg-overlay/60 px-2 py-3 md:max-h-none md:border-b-0 md:border-r">
        <button type="button" className="btn btn-primary mb-2 w-full" onClick={newFile}><FilePlus2 size={14} />Nouveau fichier</button>
        {error && <p className="px-2 text-[12px] text-bad">{(error as Error).message}</p>}
        <nav aria-label="Fichiers YAML" className="space-y-px">
          {items.map((it) => 'dir' in it ? (
            <div key={`d:${it.dir}`} className="label flex items-center gap-1.5 px-2.5 pb-1 pt-3 !text-[9.5px]"><Folder size={11} />{it.dir}/</div>
          ) : (() => {
            const h = health.get(it.file);
            const bad = !!h?.errors.length, warn = !bad && !!h?.warnings.length;
            const active = it.file === cur?.name;
            return (
              <button key={it.file} type="button" title={it.file + (h && !h.used ? ' (pas inclus par glance.yml)' : '')} onClick={() => void openFile(it.file)}
                className={cx('flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left font-mono text-[12.5px] transition',
                  active ? 'bg-hud/10 text-hud shadow-[inset_2px_0_0_var(--hud)]' : 'text-text/80 hover:bg-panel-2 hover:text-text', h && !h.used && !active && 'text-faint')}>
                <span className="min-w-0 flex-1 truncate">{it.file.split('/').pop()}</span>
                {active && store.dirty && <span className="text-warn" title="Modifié">●</span>}
                {(bad || warn) && <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', bad ? 'bg-bad' : 'bg-warn')} title={bad ? 'Erreur YAML' : 'Avertissement'} />}
              </button>
            );
          })())}
        </nav>
      </aside>
      <div className="flex min-h-[60vh] min-w-0 flex-col md:min-h-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-overlay/60 px-4 py-2 backdrop-blur">
          <FileCode2 size={15} className="text-hud" />
          <strong className="font-mono text-[13px] font-semibold">{cur?.name ?? '—'}</strong>
          <span className={cx('min-w-0 flex-1 truncate text-[12px]', store.status.tone === 'err' ? 'text-bad' : store.status.tone === 'ok' ? 'text-good' : store.dirty ? 'text-warn' : 'text-muted')}>
            {store.status.text}
          </span>
          <button type="button" className="btn btn-primary" disabled={!store.dirty || store.saving} onClick={() => void save()}>
            <Save size={14} />Enregistrer <kbd className="num text-[10.5px] opacity-70">⌘S</kbd>
          </button>
        </div>
        {files && !files.length && <div className="p-6"><Empty>Aucun fichier YAML. Crée-en un avec « Nouveau fichier ».</Empty></div>}
        <div ref={host} className="min-h-0 flex-1 overflow-hidden bg-[var(--ed-bg)] [&>.cm-editor]:h-full" />
      </div>
    </div>
  );
}
