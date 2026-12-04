import { defineConfig } from 'vite';

// `base: './'` keeps asset paths relative so the same build works when loaded
// from disk by Electron and when hosted under a sub-path (e.g. GitHub Pages).
export default defineConfig({
  base: './',
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  server: { port: 5173 },
});
