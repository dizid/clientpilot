// Unit tests for the Netlify functions (T-0944), build scripts (T-1077)
// and small src helpers (T-1092, tests in scripts/__tests__). Separate
// from vite.config.ts so the Vue/Netlify dev plugins don't load during tests.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: {
    environment: 'node',
    include: ['netlify/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
})
