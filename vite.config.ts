/// <reference types="vitest/config" />
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { splitFiles } from './service-worker/files.ts'

/** Writes dist/sw.js: the service worker with the list of this build's files on top. */
function serviceWorker(): Plugin {
  let outDir = 'dist'
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]))
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir)
    },
    closeBundle() {
      const files = splitFiles(walk(outDir).map((file) => relative(outDir, file).split(sep).join('/')))
      const source = readFileSync(fileURLToPath(new URL('./service-worker/sw.js', import.meta.url)), 'utf8')
      writeFileSync(join(outDir, 'sw.js'), `const FILES = ${JSON.stringify(files)}\n${source}`)
    },
  }
}

// On GitHub Pages a project site lives at /<repo>/, so the workflow passes BASE_PATH.
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: { chunkSizeWarningLimit: 700 },
  test: {
    environment: 'node',
  },
})
