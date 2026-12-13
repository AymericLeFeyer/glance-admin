import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { Empty } from 'vibe-design';
import { Layout } from '@/components/Layout';
import { DialogHost } from '@/components/Dialogs';
import { ControlPage } from '@/pages/Control';
import { MonitorsPage } from '@/pages/Monitors';
import { ImagesPage } from '@/pages/Images';
// l'éditeur (CodeMirror) n'est chargé qu'à l'ouverture de la page
const YamlPage = lazy(() => import('@/pages/Yaml').then((m) => ({ default: m.YamlPage })));

export function App() {
  return (
    <>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<ControlPage />} />
          <Route path="monitors" element={<MonitorsPage />} />
          <Route path="images" element={<ImagesPage />} />
          <Route path="yaml" element={<Suspense fallback={<Empty>Chargement de l’éditeur…</Empty>}><YamlPage /></Suspense>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <DialogHost />
    </>
  );
}
