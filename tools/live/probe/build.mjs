// Builds tools/live/probe/mini-probe.ts into one script (.live/mini-probe.js) a Spotify tab can run.
import { build } from 'vite';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../..', import.meta.url));
await build({
  root,
  logLevel: 'warn',
  configFile: false,
  build: {
    outDir: '.live/probe',
    emptyOutDir: true,
    minify: true,
    lib: { entry: 'tools/live/probe/mini-probe.ts', formats: ['iife'], name: 'skProbe', fileName: () => 'mini-probe.js' },
  },
});
console.log('.live/probe/mini-probe.js');
