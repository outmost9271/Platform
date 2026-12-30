import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules'

// Separate entry and output: no application routes, API proxy or remote fonts.
export default defineConfig({
  // Only this standalone, loopback-only tool runs without the site's session endpoint.
  mode: 'standalone-showcase',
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
