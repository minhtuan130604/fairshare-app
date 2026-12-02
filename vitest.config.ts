import { defineConfig, configDefaults } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',

    include: [
      'src/**/*.{test,spec}.{ts,tsx,js,jsx}',
    ],

    exclude: [
      ...configDefaults.exclude,
      '**/.fairshare-patches/**',
      '**/backup-*/**',
    ],
  },
});