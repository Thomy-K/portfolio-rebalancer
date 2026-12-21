import react from '@vitejs/plugin-react';
import { type ProxyOptions, defineConfig } from 'vite';

/**
 * Browsers cannot call Yahoo Finance directly (it sends no CORS headers), so the
 * dev and preview servers forward `/quotes/<SYMBOL>` to its chart endpoint.
 * Only the symbol leaves the machine; no portfolio data is ever sent.
 */
const quotesProxy: Record<string, ProxyOptions> = {
  '/quotes': {
    target: 'https://query1.finance.yahoo.com',
    changeOrigin: true,
    rewrite: (path) => {
      const symbol = path.replace(/^\/quotes\//, '').split('?')[0] ?? '';
      return `/v8/finance/chart/${symbol}?range=1d&interval=1d`;
    },
    headers: { 'User-Agent': 'Mozilla/5.0' },
  },
};

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [react()],
  server: { port: 5173, proxy: quotesProxy },
  preview: { port: 4173, proxy: quotesProxy },
  build: { outDir: '../dist-web', emptyOutDir: true },
});
