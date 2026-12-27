import { cpSync } from 'node:fs';
import { defineConfig } from 'vite';

// The level files and the cover stay at the repository root, next to index.html.
// The build copies them unchanged so the export has the same layout.
const siteFiles = ['levels', 'cover.webp'];

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  plugins: [
    {
      name: 'copy-site-files',
      apply: 'build',
      writeBundle(options) {
        for (const file of siteFiles) cpSync(file, `${options.dir}/${file}`, { recursive: true });
      },
    },
  ],
});
