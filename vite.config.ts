import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `--mode artifact` bundles everything (JS, CSS, font) into one HTML file
// so it can be published as a Claude Artifact.
// The artifact entry defaults to kite.html (kite game only); set ARTIFACT_ENTRY to build another one.
const artifactEntry =process.env.ARTIFACT_ENTRY ?? 'kite.html';

export default defineConfig(({ mode }) => ({
  plugins: mode === 'artifact' ? [react(), viteSingleFile()] : [react()],
  // Relative asset paths so the build works under GitHub Pages' /happynewyear/ subpath.
  base: './',
  build: {
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
    assetsInlineLimit: mode === 'artifact' ? 100_000_000 : 4096,
    rollupOptions: {
      input: mode === 'artifact' ? artifactEntry : { main: 'index.html', kite: 'kite.html', jeon: 'jeon.html' },
    },
  },
}));
