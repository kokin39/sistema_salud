import { defineConfig } from 'vite'

export default defineConfig({
  base: '/',
  build: {
    outDir: 'dist',
    cssCodeSplit: true,
    sourcemap: false,
  },
})