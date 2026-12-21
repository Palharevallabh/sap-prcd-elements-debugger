import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// frame-ancestors is omitted from <meta> because browsers ignore it outside HTTP headers.
const PROD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; worker-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none';";

function prodCspPlugin() {
  return {
    name: 'prod-csp',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string, ctx: { server?: unknown }) {
        if (ctx.server) return html; // allow HMR WebSockets in dev mode
        return html.replace(
          '</head>',
          `  <meta http-equiv="Content-Security-Policy" content="${PROD_CSP}" />\n  </head>`
        );
      },
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), prodCspPlugin()],
  server: {
    host: false,
  },
  test: {
    environment: 'node',
    include: ['src/core/__tests__/**/*.test.ts'],
  },
});
