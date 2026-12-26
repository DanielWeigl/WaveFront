import { defineConfig, type Plugin } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Der Worker wird als klassisches Skript eingebettet, denn Modul-Worker aus blob:-URLs starten bei file:// nicht.
// manifold-3d lädt unter Node ein Modul nach. Im Browser erzeugt das nur eine zweite Datei, die der eingebettete Worker nicht findet.
const noNode: Plugin = { name: 'no-node', transform: (code, id) => (id.includes('manifold-3d/manifold.js') ? code.replace('await import("node:module")', '{}').replaceAll('import.meta.url', 'self.location.href') : null) };

// Eine einzige HTML-Datei, die ohne Server und ohne Netz läuft
export default defineConfig({
  base: './', plugins: [viteSingleFile()],
  worker: { format: 'iife', plugins: () => [noNode] },
  build: { target: 'es2022', chunkSizeWarningLimit: 5000 },
});
