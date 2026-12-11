import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/@xyflow/') || id.includes('/node_modules/@dagrejs/')) return 'diagram'
          if (id.includes('/node_modules/@codemirror/') && id.includes('/lang-')) return 'source-languages'
          if (/\/node_modules\/(?:@codemirror|@lezer|codemirror)\//.test(id)) return 'source-editor'
        },
      },
    },
  },
})
