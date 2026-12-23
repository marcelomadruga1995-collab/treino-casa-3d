import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
  },
  test: {
    testTimeout: 60_000,
  },
})
