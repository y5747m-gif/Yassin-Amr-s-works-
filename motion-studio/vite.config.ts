import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built app works inside the Android WebView (file/https origin)
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '0.0.0.0', port: 5173 },
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 1500 },
});
