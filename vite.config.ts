import { defineConfig } from 'vite';
import { workshop } from './tools/workshop.mjs';
import { bakeSink } from './tools/bakeSink.mjs';

export default defineConfig(({ mode }) => ({
  // A study that is mid-edit shows as a gap in the studio, not as an error over the page.
  server: { hmr: { overlay: false }, watch: { ignored: ['**/workshop/verdicts.json*'] } },
  build: {
    target: 'es2022',
    // The design review is opt-in. It never ships with the public landing page.
    ...(mode === 'studio' && {
      outDir: '.vite/studio',
      rollupOptions: { input: ['index.html', 'stewards.html', 'presence.html', 'companions.html'] },
    }),
  },
  plugins: [
    workshop(),
    bakeSink(),
    {
      name: 'sirium-first-paint',
      apply: 'build',
      transformIndexHtml(html, { bundle }) {
        // Include the styles with the document so the seal can paint on the first response.
        return html.replace(/<link rel="stylesheet"[^>]*href="\/([^"]+\.css)"[^>]*>/g, (tag, path) => {
          const asset = bundle?.[path];
          return asset?.type === 'asset' ? '<style>' + asset.source + '</style>' : tag;
        });
      },
    },
  ],
}));
