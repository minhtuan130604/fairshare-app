import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { assertFinancialReleaseEnvironment } from './scripts/financial-release-guard.mjs'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  assertFinancialReleaseEnvironment({
    mode, env, deployment: process.env.VERCEL_ENV,
    stagingOrigin: process.env.FAIRSHARE_FINANCIAL_STAGING_ORIGIN,
  });
  return {
    plugins: [react()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: (id) => {
            if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) return 'vendor-react';
            if (id.includes('node_modules/@supabase')) return 'vendor-supabase';
            if (id.includes('node_modules/lucide-react') || id.includes('node_modules/framer-motion') || id.includes('node_modules/html-to-image') || id.includes('node_modules/react-easy-crop') || id.includes('node_modules/react-image-crop')) return 'vendor-ui';
          },
        },
      },
    },
  };
})
