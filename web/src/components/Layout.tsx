// Cadre de l'app : celui de Vibe Design, avec la navigation et l'état du stockage (connexion SSH ou dossier local).
import { Activity, FileCode2, Gauge, Images } from 'lucide-react';
import { AppShell, RefreshButton, SidebarSection, SourceRow, StatusRow, type NavItem } from 'vibe-design';
import { useMemo } from 'react';
import { refreshStatus, useMonitors, useOverview, useStatus, useStorage } from '@/lib/api';
import { derive } from '@/lib/derive';

export const NAV: NavItem[] = [
  { to: '/', label: 'Contrôle', icon: Gauge, end: true },
  { to: '/monitors', label: 'Monitors', icon: Activity },
  { to: '/images', label: 'Images', icon: Images },
  { to: '/yaml', label: 'Fichiers YAML', short: 'YAML', icon: FileCode2 },
];

/** Revérifie les sites (le bouton recharge ensuite toutes les données affichées). */
const refresh = () => refreshStatus();

export function Layout() {
  const { data: st, error } = useStorage();
  const { data: status } = useStatus();
  const { data: ov } = useOverview();
  const { data: monitors } = useMonitors();
  const where = st?.label.replace(/^(ssh|local):/, '') ?? '';
  // les sites que Glance affiche (monitors des pages), vérifiés
  const sites = useMemo(() => derive(ov, monitors, status).checked.map((s) => s.st!), [ov, monitors, status]);
  const down = sites.filter((s) => !s.up).length;
  return (
    <AppShell
      brand={{ name: 'Glance Admin', tagline: 'tableau de bord', icon: '/logo.svg' }}
      nav={NAV}
      actions={<RefreshButton run={refresh} title="Revérifier les sites et recharger" size={18} />}
      sidebar={<>
        <SidebarSection title="Stockage" action={<RefreshButton run={refresh} title="Revérifier les sites et recharger" />}>
          {/* le stockage est relu chaque minute : orange au-delà de 5 min sans réponse, rouge si la dernière lecture a échoué */}
          <SourceRow label={st?.kind === 'local' ? 'Dossier local' : 'Connexion SSH'} at={st?.ok ? st.at : null}
            error={error ? (error as Error).message : st && !st.ok ? st.error : null} stale={5 * 60_000} />
          {st?.ok && <StatusRow label="Temps de réponse" value={`${st.ms} ms`} tone={st.ms > 2000 ? 'warn' : 'good'} />}
          {st?.ok && <StatusRow label="Fichiers YAML" value={st.files} tone="info" />}
          {where && <div className="truncate font-mono text-[10px] text-faint" title={st?.label}>{where}</div>}
        </SidebarSection>
        {status && sites.length > 0 && (
          <StatusRow label="Sites en ligne" value={`${sites.length - down}/${sites.length}`} tone={!down ? 'good' : down <= Math.max(1, sites.length / 10) ? 'warn' : 'bad'}
            title={down ? `Hors ligne : ${sites.filter((s) => !s.up).map((s) => s.title).join(', ')}` : 'Tous les sites répondent'} />
        )}
      </>}
    />
  );
}
