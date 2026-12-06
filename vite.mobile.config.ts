// Builds the same React interface as a plain web app for the Android (Capacitor) shell.
import { resolve } from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import pkg from './package.json'

export default defineConfig({
  root: resolve('src/renderer'),
  base: './',
  resolve: { alias: { '@': resolve('src/renderer/src'), '@shared': resolve('src/shared') } },
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __TARGET__: JSON.stringify('android') },
  build: { outDir: resolve('dist-mobile'), emptyOutDir: true }
})
