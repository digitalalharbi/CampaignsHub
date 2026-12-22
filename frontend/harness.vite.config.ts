import { defineConfig, mergeConfig } from 'vite'
import base from './vite.config'
export default mergeConfig(base as never, defineConfig({ base: './', build: { outDir: '/tmp/harness-dist', emptyOutDir: true, rollupOptions: { input: 'harness/index.html' } } }))
