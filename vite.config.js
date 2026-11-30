import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
  // data/ holds the library (tens of thousands of images); watching it would swamp the dev server.
  server: { watch: { ignored: ['**/data/**', '**/dist/**'] } },
});
