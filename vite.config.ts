import { defineConfig } from 'vite';
import { bakeSink } from './tools/bakeSink.mjs';

export default defineConfig(({ mode }) => ({
  build: {
    target: 'es2022',
    // The design review is opt-in. It never ships with the public landing page.
    ...(mode === 'studio' && {
      outDir: '.vite/studio',
      rollupOptions: { input: ['index.html', 'stewards.html', 'presence.html'] },
    }),
  },
  plugins: [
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
