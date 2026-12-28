import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The worker is embedded as a classic script, because module workers from blob: URLs do not start under file://.
// manifold-3d loads another module under Node. In the browser this only creates a second file that the embedded worker cannot find.
const noNode: Plugin = { name: 'no-node', transform: (code, id) => (id.includes('manifold-3d/manifold.js') ? code.replace('await import("node:module")', '{}').replaceAll('import.meta.url', 'self.location.href') : null) };

// A single HTML file that runs without a server and without a network
export default defineConfig({
  base: './', plugins: [viteSingleFile()],
  worker: { format: 'iife', plugins: () => [noNode] },
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
  test: { testTimeout: 30000 }, // solids take a while on a busy machine
});
