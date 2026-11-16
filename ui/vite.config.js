import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';

export default defineConfig({
  plugins: [react({ jsxRuntime: 'classic' })],
  build: {
    outDir: '../.build/ui',
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    proxy: {
      '/api': process.env.API_PROXY_TARGET || 'http://localhost:8000',
      '/health': process.env.API_PROXY_TARGET || 'http://localhost:8000',
      '/status': process.env.API_PROXY_TARGET || 'http://localhost:8000',
      '/test-llm': process.env.API_PROXY_TARGET || 'http://localhost:8000',
      '/llm-limits': process.env.API_PROXY_TARGET || 'http://localhost:8000',
      '/analyze-requirement': process.env.API_PROXY_TARGET || 'http://localhost:8000',
    },
  },
  preview: {
    port: 3000,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    transformMode: {
      web: [/\.[jt]sx$/],
    },
    setupFiles: [],
  },
});
