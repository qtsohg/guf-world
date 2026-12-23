import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  test: {
    include: ['test/**/*.test.ts'],
    // Whole worlds are generated in the tests; give them room when all files run at once.
    testTimeout: 20_000,
    environment: 'node',
  },
});
