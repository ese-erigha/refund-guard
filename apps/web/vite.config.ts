import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { fixtureApi } from './fixtures/fixture-api.ts'

const VITE_COMMAND = {
  SERVE: 'serve',
} as const

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), command === VITE_COMMAND.SERVE ? fixtureApi() : cloudflare()],
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/.cloudflare/**'] },
  },
}))
