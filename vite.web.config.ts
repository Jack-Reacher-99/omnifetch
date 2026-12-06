// Builds the website: the homepage (landing.html) and the web app (index.html, served at /app).
import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  root: resolve('src/renderer'),
  base: '/',
  resolve: { alias: { '@': resolve('src/renderer/src'), '@shared': resolve('src/shared') } },
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __TARGET__: JSON.stringify('web'), __STATIC__: 'false' },
  build: {
    outDir: resolve('dist-web'),
    emptyOutDir: true,
    rollupOptions: { input: { app: resolve('src/renderer/index.html'), landing: resolve('src/renderer/landing.html') } }
  }
})
