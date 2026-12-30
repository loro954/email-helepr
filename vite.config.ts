import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  ssr: {
    external: ['bun:sqlite'],
  },
  plugins: [tanstackStart(), viteReact()],
  server: {
    host: true,
    port: 3000,
  },
})

export default config
