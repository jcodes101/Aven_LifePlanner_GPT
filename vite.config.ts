import { existsSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const apiPort = process.env.PORT ?? '8787'

// https://vite.dev/config/
export default defineConfig({
  base: process.env.GITHUB_ACTIONS === 'true' ? '/Aven_LifePlanner_GPT/' : '/',
  define: {
    'import.meta.env.AVEN_HAS_DEMO': JSON.stringify(existsSync('public/demo.mp4')),
  },
  plugins: [react(), tailwindcss()],
  server: {
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/Aven-Adapters-*.zip', '**/ml/private/**', '**/ml/.venv/**', '**/submission/**', '**/Aven_IEEE_Team_Brief.pdf', '**/Aven-Stage1-Study/**'] },
    // Local development: the browser calls /api on the Vite origin and Vite
    // forwards it to the Aven API server (npm run dev:server).
    proxy: {
      '/api': `http://127.0.0.1:${apiPort}`,
    },
  },
})
