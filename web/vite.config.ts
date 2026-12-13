import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { vibeDesign } from 'vibe-design/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const api = `http://127.0.0.1:${process.env.API_PORT || 8084}`;

export default defineConfig({
  root: here,
  // themeKey « theme » : garde le choix clair / sombre déjà enregistré par l'ancienne interface
  plugins: [react(), tailwindcss(), vibeDesign({ app: 'glance-admin', themeKey: 'theme' })],
  resolve: { alias: { '@': path.join(here, 'src') } },
  build: { outDir: path.join(here, '..', 'dist'), emptyOutDir: true, chunkSizeWarningLimit: 900 },
  server: { port: 5173, proxy: { '/api': api } },
});
