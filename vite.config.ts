import { defineConfig } from 'vite';
import { bakeSink } from './tools/bakeSink.mjs';

export default defineConfig({
  build: { target: 'es2022' },
  plugins: [bakeSink()],
});
