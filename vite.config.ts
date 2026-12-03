import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import electron from 'vite-plugin-electron/simple'

// https://vite.dev/config/
export default defineConfig({
  server: {
    watch: {
      ignored: [
        '**/config/**',
        '**/memory/**',
        '**/actions/**',
        '**/plugins/**',
        '**/core/**',
        '**/dashboard/**',
        '**/__pycache__/**',
        '**/*.log',
        '**/*.db',
        '**/*.db-wal',
        '**/*.db-shm',
        '**/*.py',
        '**/*.pyc',
      ],
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    electron({
      main: {
        entry: 'electron/main.ts',
      },
      preload: {
        input: 'electron/preload.ts',
      },
      renderer: {},
    }),
  ],
})
