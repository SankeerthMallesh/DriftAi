import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** Letter tables, fonts and picture decoders PDF.js asks for by name when a PDF needs them. */
function pdfParts(): Plugin {
  const from = join(import.meta.dirname, 'node_modules/pdfjs-dist')
  const wanted = (dir: string, f: string) => dir !== 'wasm' || !/quickjs/i.test(f)
  return {
    name: 'pdf-parts',
    generateBundle() {
      for (const dir of ['cmaps', 'standard_fonts', 'wasm']) for (const f of readdirSync(join(from, dir))) {
        if (wanted(dir, f)) this.emitFile({ type: 'asset', fileName: `pdf/${dir}/${f}`, source: readFileSync(join(from, dir, f)) })
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdf/', (req, res, next) => {
        const m = /^\/(cmaps|standard_fonts|wasm)\/([\w.-]+)$/.exec(req.url ?? ''), file = m && join(from, m[1], m[2])
        if (!file || !existsSync(file)) return next()
        if (file.endsWith('.wasm')) res.setHeader('content-type', 'application/wasm')
        res.end(readFileSync(file))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pdfParts()],
  build: {
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/recharts') || id.includes('node_modules/d3-') || id.includes('node_modules/victory-vendor')) {
            return 'recharts'
          }
          if (id.includes('node_modules/lucide-react')) {
            return 'icons'
          }
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor'
          }
        },
      },
    },
  },
  server: { port: 5173, strictPort: true },
})
