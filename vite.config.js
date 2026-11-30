import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5200, strictPort: true },
  preview: { port: 5201, strictPort: true },
  build: { target: 'es2022' },
});
