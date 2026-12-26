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

// frame-ancestors is ignored by CSP meta elements; retain it in response
// headers but omit it from the build-time meta policy.
const productionCspMetaPolicy = productionCsp
  .split(';')
  .filter((directive) => !directive.trim().startsWith('frame-ancestors'))
  .join('; ');

function productionCspMeta(command) {
  return {
    name: 'karmasetu-production-csp',
    transformIndexHtml: command === 'build'
      ? {
          order: 'post',
          handler(html) {
            return html.replace('</head>', `  <meta http-equiv="Content-Security-Policy" content="${productionCspMetaPolicy}" />\n  </head>`);
          },
        }
      : undefined,
  };
}

export default defineConfig(({ command }) => ({
  plugins: [react(), productionCspMeta(command)],
  // Member code now lives outside client/ (A/client, B/client, ...), so it would
  // resolve packages from the root node_modules. Dedupe keeps one copy of each.
  resolve: { dedupe: ['react', 'react-dom', 'react-router-dom', 'axios'] },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // The preview host is https://<port>-<sandbox>.e2b.app; allow it explicitly.
    allowedHosts: true,
    headers: { 'Content-Security-Policy': developmentCsp },
    // Member client code lives in ../A/client, ../B/client, ... outside client/.
    fs: { allow: ['..'] },
    proxy: {
      '/api': { target: 'http://127.0.0.1:5000', changeOrigin: true },
    },
  },
  preview: {
    host: '0.0.0.0',
    headers: { 'Content-Security-Policy': productionCsp },
  },
}));
