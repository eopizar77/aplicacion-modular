import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.FORJA_SITE_URL || 'http://localhost:4321',
  base: process.env.FORJA_BASE_PATH || '/',
  outDir: process.env.FORJA_OUT || './dist',
  publicDir: process.env.FORJA_PUBLIC || './public',
  trailingSlash: 'ignore',
  compressHTML: true,
  devToolbar: { enabled: false },
  build: {
    format: 'directory',
    inlineStylesheets: 'auto',
  },
  vite: {
    // 0 = nunca incrustar scripts ejecutables en línea -> cumple CSP estricta (script-src 'self')
    build: { assetsInlineLimit: 0 },
  },
});
