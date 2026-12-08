import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const allowedHosts = (process.env.VITE_ALLOWED_HOSTS || '')
  .split(',')
  .map((host) => host.trim())
  .filter(Boolean);

const versionServiceWorker = () => ({
  name: 'version-service-worker',
  apply: 'build',
  async closeBundle() {
    const serviceWorkerPath = fileURLToPath(new URL('./dist/sw.js', import.meta.url));
    const serviceWorker = await readFile(serviceWorkerPath, 'utf8');
    const buildVersion = process.env.VERCEL_GIT_COMMIT_SHA || `local-${Date.now()}`;
    const versionedServiceWorker = serviceWorker.replace('__BUILD_VERSION__', buildVersion);
    if (versionedServiceWorker === serviceWorker) {
      throw new Error('The service worker build-version placeholder was not found.');
    }
    await writeFile(serviceWorkerPath, versionedServiceWorker);
  },
});

export default defineConfig({
  plugins: [react(), versionServiceWorker()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
    allowedHosts,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://127.0.0.1:5000',
        changeOrigin: true,
      },
    },
  },
});
