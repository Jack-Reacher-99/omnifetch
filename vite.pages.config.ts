// Builds only the homepage as a static site for GitHub Pages (no server, so no web downloader).
import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  root: resolve('src/renderer'),
  base: '/',
  resolve: { alias: { '@': resolve('src/renderer/src'), '@shared': resolve('src/shared') } },
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __TARGET__: JSON.stringify('web'), __STATIC__: 'true' },
  build: {
    outDir: resolve('dist-pages'),
    emptyOutDir: true,
    rollupOptions: { input: { landing: resolve('src/renderer/landing.html') } }
  }
})
