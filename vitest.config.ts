// Unit tests for the Netlify functions (T-0944) and build scripts (T-1077). Separate
// from vite.config.ts so the Vue/Netlify dev plugins don't load during tests.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['netlify/**/*.test.ts', 'scripts/**/*.test.ts', 'src/**/*.test.ts'],
  },
})
