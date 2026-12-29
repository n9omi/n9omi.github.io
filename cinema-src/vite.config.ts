import { defineConfig } from 'vite';
// base './' so the build works at /themes/cinema/ on GitHub Pages and in any preview host
// CINEMA_SET=first builds only the rooms released so far (Matrix Blue and Red, Case Files); the default builds all nine.
const first = process.env.CINEMA_SET === 'first';
export default defineConfig({
  base: './',
  define: { __ALL_ROOMS__: JSON.stringify(!first) },
  build: { target: 'es2022', assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
});
