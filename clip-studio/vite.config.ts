import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' so the built app works inside the Android WebView (file/https origin).
// allowedHosts: the sandbox preview proxies this server under its own hostname.
export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '0.0.0.0', port: 5173, allowedHosts: true },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: true },
  build: { outDir: 'dist', target: 'es2020', chunkSizeWarningLimit: 1500 },
});
