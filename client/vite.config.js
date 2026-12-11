import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const developmentCsp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const productionCsp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function productionCspMeta(command) {
  return {
    name: 'karmasetu-production-csp',
    transformIndexHtml: command === 'build'
      ? {
          order: 'post',
          handler(html) {
            return html.replace('</head>', `  <meta http-equiv="Content-Security-Policy" content="${productionCsp}" />\n  </head>`);
          },
        }
      : undefined,
  };
}

export default defineConfig(({ command }) => ({
  plugins: [react(), productionCspMeta(command)],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // The preview host is https://<port>-<sandbox>.e2b.app; allow it explicitly.
    allowedHosts: true,
    headers: { 'Content-Security-Policy': developmentCsp },
    proxy: {
      '/api': { target: 'http://127.0.0.1:5000', changeOrigin: true },
    },
  },
  preview: {
    host: '0.0.0.0',
    headers: { 'Content-Security-Policy': productionCsp },
  },
}));
