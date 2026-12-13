// Banque d'images : liste, envoi (bouton ou dépôt sur la page), copie de l'URL, suppression.
import { Empty, PageHeader, Panel, cx } from 'vibe-design';
import { useAssets, useOverview } from '@/lib/api';
import { Gallery, UploadButton, useDropZone, useUpload } from '@/components/Gallery';

export function ImagesPage() {
  const { data, error, isLoading } = useAssets();
  const { data: ov } = useOverview(); // « non utilisée » : aucun fichier de config n'y fait référence
  const upload = useUpload();
  const drop = useDropZone(upload);
  const n = data?.files.length ?? 0;
  return (
    <div className="space-y-5" {...drop.handlers}>
      <PageHeader kicker="Banque d’images" title="Images" right={<>
        {data && <span className="chip border-line text-muted">{n} image{n > 1 ? 's' : ''}</span>}
        {data && <UploadButton onFiles={upload} />}
      </>} />
      {error ? <Empty>{(error as Error).message}</Empty> : (
        <Panel className={cx('transition', drop.over && 'outline-2 outline-dashed outline-offset-4 outline-hud')}>
          <p className="mb-4 text-[13px] text-muted [&_code]:rounded [&_code]:bg-panel-2 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[12px] [&_code]:text-hud">
            Clique sur une image pour copier son URL (à mettre dans « Icône » ou dans le YAML). Glance ne les sert que si <code>server.assets-path</code> pointe
            vers ce dossier, accessible sur <code>{data?.url ?? '/assets'}/…</code>. Dépose des fichiers n’importe où sur la page pour les envoyer
            (png, jpg, gif, webp, svg, ico, avif ; 5 Mo max).
          </p>
          {isLoading || !data ? <Empty>Chargement…</Empty> : <Gallery files={data.files.map((f) => ({ ...f, used: ov?.assets?.find((a) => a.name === f.name)?.used }))} url={data.url} />}
        </Panel>
      )}
    </div>
  );
}
