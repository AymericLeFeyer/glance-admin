// Banque d'images : envoi, grille, zone de dépôt, sélecteur (depuis l'icône d'un site).
// Les images vivent dans le dossier d'assets de Glance (server.assets-path) et s'utilisent comme icône via leur URL,
// par ex. « /assets/logo.png ».
import { useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { Empty, cx } from 'vibe-design';
import { api, useAssets, type Asset } from '@/lib/api';
import { assetSrc } from '@/lib/icons';
import { confirmBox, Modal } from './Dialogs';

const clean = (n: string) => n.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^[-.]+/, '');
export const kb = (n: number) => (n < 1024 ? `${n} o` : n < 1048576 ? `${(n / 1024).toFixed(1).replace('.', ',')} Ko` : `${(n / 1048576).toFixed(1).replace('.', ',')} Mo`);

/** Envoie des fichiers (confirmation avant de remplacer une image du même nom) ; renvoie le nombre d'envois réussis. */
export async function uploadFiles(list: FileList | File[], existing: Asset[]) {
  let ok = 0;
  for (const f of Array.from(list)) {
    const name = clean(f.name);
    try {
      const exists = existing.some((x) => x.name === name);
      if (exists && !(await confirmBox({ title: 'Remplacer l’image', message: <><b>{name}</b> existe déjà. La remplacer ?</>, ok: 'Remplacer' }))) continue;
      const r = await fetch(`/api/assets?name=${encodeURIComponent(name)}${exists ? '&overwrite=1' : ''}`, { method: 'POST', body: f });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Erreur ${r.status}`);
      ok++;
    } catch (e) {
      toast.error(`${f.name} : ${(e as Error).message}`);
    }
  }
  if (ok) toast.success(`${ok} image${ok > 1 ? 's' : ''} envoyée${ok > 1 ? 's' : ''}`);
  return ok;
}

/** Envoi + rafraîchissement de la banque, pour les boutons et les zones de dépôt. */
export function useUpload() {
  const qc = useQueryClient();
  const { data } = useAssets();
  return async (list: FileList | File[]) => {
    await uploadFiles(list, data?.files ?? []);
    await Promise.all([qc.invalidateQueries({ queryKey: ['assets'] }), qc.invalidateQueries({ queryKey: ['overview'] })]);
  };
}

export function UploadButton({ onFiles, label = 'Envoyer des images', primary = true }: { onFiles: (f: FileList) => void; label?: string; primary?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={cx('btn', primary && 'btn-primary')} onClick={() => input.current?.click()}><Upload size={14} />{label}</button>
      <input ref={input} type="file" multiple accept="image/*" hidden onChange={(e) => { if (e.target.files?.length) onFiles(e.target.files); e.target.value = ''; }} />
    </>
  );
}

/** Zone de dépôt de fichiers : renvoie les gestionnaires à poser sur l'élément et l'état « survolé ». */
export function useDropZone(onFiles: (f: FileList) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    handlers: {
      onDragOver: (e: React.DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true); } },
      onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); },
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        if (!e.dataTransfer?.files.length) return;
        e.preventDefault();
        onFiles(e.dataTransfer.files);
      },
    },
  };
}

/** Grille d'images. onPick : clic = choisir ; sinon clic = copier l'URL (et bouton de suppression). */
export function Gallery({ files, url, onPick, empty }: { files: Asset[]; url: string; onPick?: (u: string) => void; empty?: ReactNode }) {
  const qc = useQueryClient();
  if (!files.length) return <Empty>{empty ?? 'Aucune image pour le moment. Dépose-en ou envoie-en avec le bouton ci-dessus.'}</Empty>;
  const remove = async (f: Asset) => {
    if (!(await confirmBox({ title: 'Supprimer l’image', message: <>Supprimer <b>{f.name}</b> ? Les icônes qui l’utilisent n’afficheront plus rien.</>, ok: 'Supprimer', danger: true }))) return;
    try {
      await api(`/api/assets?name=${encodeURIComponent(f.name)}`, 'DELETE');
      toast.success(`${f.name} supprimée`);
      await Promise.all([qc.invalidateQueries({ queryKey: ['assets'] }), qc.invalidateQueries({ queryKey: ['overview'] })]);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-3">
      {files.map((f) => {
        const u = `${url}/${f.name}`;
        return (
          <div key={f.name} className="group relative rounded-lg border border-line bg-panel-2/60 p-2 transition hover:border-hud/50" title={u}>
            <button type="button" className="checker grid h-24 w-full place-items-center rounded-md p-1.5"
              onClick={() => (onPick ? onPick(u) : navigator.clipboard?.writeText(u).then(() => toast.success(`Copié : ${u}`), () => toast.error('Copie impossible')))}
              aria-label={onPick ? `Choisir ${f.name}` : `Copier l’URL de ${f.name}`}>
              <img src={assetSrc(u, url, files) ?? ''} alt={f.name} className="max-h-full max-w-full object-contain" />
            </button>
            <div className="flex min-w-0 flex-col px-0.5 pt-1.5">
              <span className="truncate font-mono text-[12px] text-text">{f.name}</span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted">
                <span className="num">{kb(f.size)}</span>
                {f.used === false && <span className="chip border-line !py-0 !text-[10px] text-faint">non utilisée</span>}
              </span>
            </div>
            {!onPick && (
              <button type="button" onClick={() => remove(f)} title="Supprimer cette image" aria-label={`Supprimer ${f.name}`}
                className="absolute right-3 top-3 rounded border border-line bg-overlay/90 p-1 text-muted opacity-0 transition hover:text-bad focus:opacity-100 group-hover:opacity-100">
                <Trash2 size={13} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Sélecteur d'image : la banque, avec envoi et dépôt ; `onClose(url | null)`. */
export function ImagePicker({ open, onClose }: { open: boolean; onClose: (url: string | null) => void }) {
  const { data, error } = useAssets();
  const upload = useUpload();
  const drop = useDropZone(upload);
  return (
    <Modal open={open} onClose={() => onClose(null)} title="Choisir une image" icon={ImageIcon} width="w-[760px]" {...drop.handlers}
      className={cx(drop.over && 'outline-2 outline-dashed -outline-offset-8 outline-hud')}>
      <div className="max-h-[56vh] overflow-y-auto pr-1">
        {error ? <Empty>{(error as Error).message}</Empty> : data ? <Gallery files={data.files} url={data.url} onPick={(u) => onClose(u)} empty="Aucune image : envoie-en une, ou dépose-la ici." /> : <Empty>Chargement…</Empty>}
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
        <UploadButton onFiles={upload} label="Envoyer" />
        <span className="text-[11.5px] text-muted">ou dépose des fichiers ici</span>
        <button type="button" className="btn ml-auto" onClick={() => onClose(null)}>Fermer</button>
      </div>
    </Modal>
  );
}
