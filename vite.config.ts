import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertFinancialReleaseEnvironment } from './scripts/financial-release-guard.mjs'

// Identical Figma PNGs have one tracked source. Keep all existing light/dark
// URLs working in dev and in the static build, including cached older clients.
// If a future theme gets different artwork, restore that PNG and remove its alias.
const pipAliases = new Map<string, string>([
  ['/mascots/p260-pip-feedback-dark.png', '/mascots/p260-pip-feedback-light.png'],
  ['/mascots/p260-pip-recovery-dark.png', '/mascots/p260-pip-support-light.png'],
  ['/mascots/p260-pip-recovery-light.png', '/mascots/p260-pip-support-light.png'],
  ['/mascots/p260-pip-register-dark.png', '/mascots/p260-pip-register-light.png'],
  ['/mascots/p260-pip-support-dark.png', '/mascots/p260-pip-support-light.png'],
  ['/mascots/pip-groups-dark.png', '/mascots/pip-groups-light.png'],
  ['/mascots/pip-history-dark.png', '/mascots/pip-history-light.png'],
  ['/mascots/pip-home-dark.png', '/mascots/pip-home-light.png'],
  ['/mascots/pip-notifications-dark.png', '/mascots/pip-notifications-light.png'],
  ['/mascots/pip-ocr-error-dark.png', '/mascots/pip-ocr-error-light.png'],
  ['/mascots/pip-scanning-dark.png', '/mascots/pip-scanning-light.png'],
  ['/mascots/pip-settled-dark.png', '/mascots/pip-settled-light.png'],
]);

function pipAssetAliases(): Plugin {
  let publicDir: string;
  return {
    name: 'fairshare:pip-asset-aliases',
    configResolved(config) {
      publicDir = config.publicDir;
      for (const [alias, canonical] of pipAliases) {
        if (existsSync(resolve(publicDir, alias.slice(1)))) {
          throw new Error(`Pip asset alias conflicts with a physical PNG: ${alias}. Remove the alias to use distinct artwork.`);
        }
        if (!existsSync(resolve(publicDir, canonical.slice(1)))) {
          throw new Error(`Missing canonical Pip asset: ${canonical}`);
        }
      }
    },
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const url = request.url;
        if (url) {
          const queryIndex = url.indexOf('?');
          const pathname = queryIndex < 0 ? url : url.slice(0, queryIndex);
          const canonical = pipAliases.get(pathname);
          if (canonical) request.url = canonical + (queryIndex < 0 ? '' : url.slice(queryIndex));
        }
        next();
      });
    },
    generateBundle() {
      for (const [alias, canonical] of pipAliases) {
        this.emitFile({
          type: 'asset',
          fileName: alias.slice(1),
          source: readFileSync(resolve(publicDir, canonical.slice(1))),
        });
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  assertFinancialReleaseEnvironment({
    mode, env, deployment: process.env.VERCEL_ENV,
    stagingOrigin: process.env.FAIRSHARE_FINANCIAL_STAGING_ORIGIN,
  });
  return {
    plugins: [react(), pipAssetAliases()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'vendor-react';
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
            if (id.includes('node_modules/lucide-react') || id.includes('node_modules/framer-motion')) return 'vendor-ui';
          },
        },
      },
    },
  };
})
