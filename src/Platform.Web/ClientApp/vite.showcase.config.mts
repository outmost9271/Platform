import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules'

// Separate entry and output: no application routes, API proxy, contributor fetch or remote fonts.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  server: { host: '127.0.0.1', port: 63010, strictPort: true },
  preview: { host: '127.0.0.1', port: 64010, strictPort: true },
  build: { outDir: 'build-ui', assetsDir: 'showcase-assets', rolldownOptions: { input: 'ui-showcase.html' } },
  plugins: [
    react(),
    optimizeCssModules(),
    {
      name: 'showcase-font-license',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'licenses/Lexend-OFL.txt',
          source: readFileSync(new URL('./src/design-system/fonts/OFL.txt', import.meta.url), 'utf8'),
        })
      },
    },
  ],
})
