// Fenêtres modales au style HUD : un cadre commun (<Modal>), et confirm() / prompt() en promesses,
// à la place des boîtes natives du navigateur.
import { useEffect, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react';
import { HudPop, cx, type HudTone } from 'vibe-design';

export function Modal({ open, onClose, title, icon, color, tone, word, width = 'w-[440px]', children, onDragOver, onDragLeave, onDrop, className }: {
  open: boolean; onClose: () => void; title: string; icon?: ComponentType<{ size?: number; style?: CSSProperties }>; color?: string; tone?: HudTone; word?: string;
  width?: string; children: ReactNode; className?: string;
  onDragOver?: (e: React.DragEvent) => void; onDragLeave?: (e: React.DragEvent) => void; onDrop?: (e: React.DragEvent) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="hud-dialog" onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      {open && (
        <HudPop title={title} icon={icon} color={color} tone={tone} word={word} onClose={onClose} className={cx('max-w-[calc(100vw-24px)] !p-4', width, className)}>
          {children}
        </HudPop>
      )}
    </dialog>
  );
}

type Req =
  | { kind: 'confirm'; title: string; message: ReactNode; ok?: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: 'prompt'; title: string; message?: ReactNode; ok?: string; value?: string; placeholder?: string; resolve: (v: string | null) => void };

let push: ((r: Req) => void) | null = null;

/** Demande une confirmation ; renvoie true si l'utilisateur accepte. */
export function confirmBox(o: { title: string; message: ReactNode; ok?: string; danger?: boolean }) {
  return new Promise<boolean>((resolve) => (push ? push({ kind: 'confirm', ...o, resolve }) : resolve(window.confirm(o.title))));
}
/** Demande un texte ; renvoie null si l'utilisateur annule. */
export function promptBox(o: { title: string; message?: ReactNode; ok?: string; value?: string; placeholder?: string }) {
  return new Promise<string | null>((resolve) => (push ? push({ kind: 'prompt', ...o, resolve }) : resolve(window.prompt(o.title, o.value))));
}

/** À poser une fois dans l'appli : affiche les demandes de confirmBox / promptBox. */
export function DialogHost() {
  const [req, setReq] = useState<Req | null>(null);
  const [value, setValue] = useState('');
  useEffect(() => {
    push = (r) => { setValue(r.kind === 'prompt' ? r.value ?? '' : ''); setReq(r); };
    return () => { push = null; };
  }, []);
  const answer = (ok: boolean) => {
    if (!req) return;
    if (req.kind === 'confirm') req.resolve(ok);
    else req.resolve(ok ? value : null);
    setReq(null);
  };
  const danger = req?.kind === 'confirm' && req.danger;
  return (
    <Modal open={!!req} onClose={() => answer(false)} title={req?.title ?? ''} color={danger ? 'var(--bad)' : undefined}>
      {req && (
        <form onSubmit={(e) => { e.preventDefault(); answer(true); }} className="space-y-3">
          {req.message && <div className="text-[13px] leading-snug text-text/85 [&_b]:font-semibold [&_code]:font-mono [&_code]:text-[12px] [&_code]:text-hud">{req.message}</div>}
          {req.kind === 'prompt' && (
            <input autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder={req.placeholder} spellCheck={false} className="w-full font-mono text-[13px]" />
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn" onClick={() => answer(false)}>Annuler</button>
            <button type="submit" autoFocus={req.kind === 'confirm'} className={cx('btn', danger ? 'border-bad/50 bg-bad/10 text-bad hover:border-bad hover:bg-bad/20 hover:text-bad' : 'btn-primary')}>
              {req.ok ?? 'OK'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
