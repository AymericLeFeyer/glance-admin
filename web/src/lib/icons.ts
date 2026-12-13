// Aperçu d'icône comme Glance : si:/mdi: (monochromes), sh:/di: (couleur, extension svg par défaut),
// image de la banque (« /assets/nom », aperçue via l'API de l'admin), ou URL.
import type { Asset } from './api';

export function iconSrc(icon: string | undefined | null, assetsUrl = '/assets', assets: Asset[] = []): { src: string; mono: boolean } | null {
  const v = (icon ?? '').trim();
  const m = /^(si|mdi|sh|di):(.+)$/.exec(v);
  if (m) {
    const [, kind, raw] = m;
    const ext = /\.(svg|png|webp)$/.exec(raw)?.[1];
    const name = ext ? raw.slice(0, -ext.length - 1) : raw;
    const e = ext ?? 'svg';
    return {
      si: { src: `https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/${name}.svg`, mono: true },
      mdi: { src: `https://cdn.jsdelivr.net/npm/@mdi/svg@latest/svg/${name}.svg`, mono: true },
      sh: { src: `https://cdn.jsdelivr.net/gh/selfhst/icons/${e}/${name}.${e}`, mono: false },
      di: { src: `https://cdn.jsdelivr.net/gh/homarr-labs/dashboard-icons/${e}/${name}.${e}`, mono: false },
    }[kind as 'si' | 'mdi' | 'sh' | 'di'];
  }
  const local = assetSrc(v, assetsUrl, assets);
  if (local) return { src: local, mono: false };
  if (/^(https?:)?\/\//.test(v) || v.startsWith('/')) return { src: v, mono: false };
  return null;
}

/** « /assets/logo.png » → URL d'aperçu servie par l'admin ; null si ce n'est pas une image de la banque. */
export function assetSrc(icon: string, assetsUrl = '/assets', assets: Asset[] = []) {
  const prefix = assetsUrl + '/';
  if (!icon.startsWith(prefix)) return null;
  const name = icon.slice(prefix.length);
  return /^[^/]+$/.test(name) ? `/api/asset?name=${encodeURIComponent(name)}&v=${assets.find((f) => f.name === name)?.size ?? ''}` : null;
}
