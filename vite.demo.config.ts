import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// Builds the demo as a static page for GitHub Pages (see .github/workflows/pages.yml).
// Relative addresses, so it works under any path.
export default defineConfig({
  root: 'demo',
  base: './',
  build: {
    outDir: resolve(__dirname, 'site'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
