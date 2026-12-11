import { defineConfig } from 'vite';
import { worldModelRevisions } from './scripts/world-model-revisions.ts';
import react from '@vitejs/plugin-react';

const hotReload = process.env.DUNHUANG_DEV_HMR === '1';

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [react()],
  // The public 3D-World release includes the existing developer tools.
  define: {
    'import.meta.env.DEV': 'true',
    __WORLD_GLB_REVISIONS__: JSON.stringify(command === 'build' ? worldModelRevisions(import.meta.dirname) : {}),
  },
  // Vite can send a full reload over its socket even when file HMR is disabled.
  server: { hmr: hotReload, ws: hotReload ? undefined : false },
  build: { outDir: 'outputs/web', emptyOutDir: false, chunkSizeWarningLimit: 2000 },
}));
