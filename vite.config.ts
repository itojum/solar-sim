import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  // 配信物に含まれるライブラリの著作権表示を同梱する。
  build: { license: { fileName: 'third-party-licenses.md' } },
  plugins: [
    react(),
    {
      name: 'population-study',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0]
          if (
            !path ||
            !/^\/reports\/(population(35|36)?|health37|labor38|growth39|growth40|economy4[12])\.(html|csv)$/.test(
              path,
            )
          )
            return next()
          res.setHeader(
            'Content-Type',
            path.endsWith('csv')
              ? 'text/csv; charset=utf-8'
              : 'text/html; charset=utf-8',
          )
          res.end(readFileSync('docs' + path))
        })
      },
      generateBundle() {
        for (const ext of [
          'population.html',
          'population.csv',
          'population35.html',
          'population35.csv',
          'population36.html',
          'population36.csv',
          'health37.html',
          'health37.csv',
          'labor38.html',
          'labor38.csv',
          'growth39.csv',
          'economy41.html',
          'economy41.csv',
          'economy42.html',
          'economy42.csv',
          'growth39.html',
          'growth40.csv',
          'growth40.html',
        ]) {
          const fileName = 'reports/' + ext
          this.emitFile({
            type: 'asset',
            fileName,
            source: readFileSync('docs/' + fileName),
          })
        }
      },
    },
  ],
})
