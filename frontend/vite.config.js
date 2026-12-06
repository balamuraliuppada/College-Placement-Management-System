import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '0.0.0.0',
    strictPort: true,
    watch: { usePolling: true },
    proxy: { '/api': 'http://backend:5000' },
  },
});
