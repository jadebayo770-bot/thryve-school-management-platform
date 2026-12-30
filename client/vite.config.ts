import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Dev and preview proxy. Only used when the app calls the API on the same
// origin ('/api'). For a separate backend, set VITE_API_URL in .env instead.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:4000';
  const apiProxy = {
    '/api': {
      target,
      changeOrigin: false,
    },
  };

  return {
    plugins: [react()],
    server: { host: '127.0.0.1', port: 5173, proxy: apiProxy },
    preview: { host: '127.0.0.1', port: 4173, proxy: apiProxy },
    build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 1800 },
  };
});
