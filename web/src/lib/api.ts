// Accès à l'API du serveur (mêmes routes que l'ancienne interface) et requêtes partagées.
import { useQuery } from '@tanstack/react-query';

export async function api<T = unknown>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((data as { error?: string }).error || `Erreur ${r.status}`), { status: r.status });
  return data as T;
}

// ---------- Types ----------

export type Path = (string | number)[];

export interface Site {
  _i?: number;
  title?: string;
  url?: string;
  icon?: string;
  'check-url'?: string;
  'error-url'?: string;
  timeout?: string;
  'allow-insecure'?: boolean;
  'same-tab'?: boolean;
  'alt-status-codes'?: number[] | string;
  'hide-url'?: boolean;
  'expected-status'?: number;
}
export interface MonitorWidget { path: Path; title: string; cache: string; sites: Site[] }
export interface MonitorFile { file: string; hash: string; widgets: MonitorWidget[] }

export interface SiteStatus {
  file: string; path: Path; i: number; section: string; title: string; url: string; target: string;
  up: boolean; status: number | null; ms: number | null; error: string | null;
  icon: string | null; iconState: 'ok' | 'broken' | 'none' | 'unknown'; iconError: string | null;
}
export interface StatusReport { checkedAt: number; sites: SiteStatus[] }

export interface WidgetInfo {
  type: string; title: string; file: string | null; line: number | null;
  sites?: number; monitor?: { file: string; path: Path }; children?: WidgetInfo[];
}
export interface PageInfo { name: string; slug: string | null; width: string | null; head: WidgetInfo[]; columns: { size: string; widgets: WidgetInfo[] }[] }
export interface FileMark { file: string; line: number | null; message: string }
export interface FileHealth { name: string; readable: boolean; size?: number; lines?: number; includes?: number; used: boolean; errors: FileMark[]; warnings: FileMark[] }
export interface Asset { name: string; size: number; used?: boolean }
export interface Overview {
  main: string | null; error: string | null; pages: PageInfo[]; problems: (FileMark & { include: string })[]; files: FileHealth[];
  readMs: number; assets: Asset[] | null; assetsUrl: string; at: number;
}
export interface StorageState { label: string; kind: string; ok: boolean; ms: number; files: number; at: number; error: string | null }

// ---------- Requêtes ----------

export const siteKey = (file: string, path: Path, i: number) => `${file}#${JSON.stringify(path)}#${i}`;
export const widgetKey = (file: string, path: Path) => `${file}#${JSON.stringify(path)}`;

export const useMonitors = () => useQuery({ queryKey: ['monitors'], queryFn: () => api<MonitorFile[]>('/api/monitors') });
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/api/overview') });
export const useStorage = () => useQuery({ queryKey: ['storage'], queryFn: () => api<StorageState>('/api/storage'), refetchInterval: 60_000 });
export const useAssets = () => useQuery({ queryKey: ['assets'], queryFn: () => api<{ url: string; files: Asset[] }>('/api/assets'), retry: false });
export const useFiles = () => useQuery({ queryKey: ['files'], queryFn: () => api<string[]>('/api/files') });
/** État des sites (vérifié côté serveur, une minute de cache) ; `refreshStatus` force une nouvelle vérification. */
export const useStatus = () => useQuery({ queryKey: ['status'], queryFn: () => api<StatusReport>('/api/status'), refetchInterval: 60_000, staleTime: 50_000 });
export const refreshStatus = () => api<StatusReport>('/api/status?refresh=1');

/** Sites au-delà de ce temps de réponse : lents. */
export const SLOW_MS = 1000;
