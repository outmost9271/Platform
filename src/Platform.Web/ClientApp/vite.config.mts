import react from '@vitejs/plugin-react'
import process from 'process'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import banner from 'vite-plugin-banner'
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules'
import Pages from 'vite-plugin-pages'
import webfontDownload from 'vite-plugin-webfont-dl'
import { fetchContributors } from './plugins/vite-fetch-contributors.ts'
import { i18nVirtualManifest } from './plugins/vite-i18n-virtual-manifest.ts'

function workbenchPlugin(): Plugin {
  const clients = new Set(['127.0.0.1', process.env.PREVIEW_HOST, process.env.PREVIEW_CLIENT])
  return {
    name: 'isolated-workbench',
    configureServer(server) {
      server.httpServer?.prependListener('connection', (socket) => {
        if (!socket.remoteAddress || !clients.has(socket.remoteAddress)) socket.destroy()
      })
    },
    transformIndexHtml(html, { path }) {
      if (path === '/ui-showcase.html') return html.replace('</head>', '<link rel="icon" href="data:,"></head>')
      const font = `@font-face{font-family:Lexend;font-weight:100 900;src:url('/src/design-system/fonts/lexend-latin.woff2')}`
      return html.replace('</head>', `<style>${font}</style></head>`).replace('<title>%title%</title>', '<title>实时设计工作台</title>')
    },
    handleHotUpdate({ file, server }) {
      // App translations are fetched from a generated manifest, not imported by the pages.
      if (file.includes('/src/locales/') && file.endsWith('.json')) {
        server.ws.send({ type: 'full-reload' })
        return []
      }
    },
  }
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd())
  const workbench = command === 'serve' && mode === 'workbench'
  // Do not let the developer's .env redirect a workbench to another deployment.
  const TARGET = workbench ? 'http://app:8080' : (env.VITE_BACKEND_URL ?? 'http://localhost:8080')
  const current = new Date()

  const BANNER =
    `/* The Platform Project @${env.VITE_APP_GIT_NAME ?? 'unknown'}\n * \n` +
    ` * License   : GNU Affero General Public License v3.0 (Core)\n` +
    ` * License   : LicenseRef-GZCTF-Restricted (Restricted components)\n` +
    ` * Commit    : ${env.VITE_APP_GIT_SHA ?? 'Unofficial build version'}\n` +
    ` * Build     : ${env.VITE_APP_BUILD_TIMESTAMP ?? current.toISOString()}\n` +
    ` * Copyright (C) 2022-${current.getFullYear()} GZTimeWalker. All Rights Reserved.\n */`

  console.log(`Using backend URL: ${TARGET}`)

  return {
    // The scanner cannot follow all virtual route imports. Include real page entry points
    // so the first visit to a lazy route does not reload other open workbench tabs.
    ...(workbench && {
      optimizeDeps: {
        entries: ['*.html', 'src/pages/**/*.tsx', 'src/utils/marked/*.ts'],
        include: ['@microsoft/signalr', '@marsidev/react-turnstile'],
      },
    }),
    server: {
      port: 63000,
      ...(workbench && { host: '0.0.0.0', strictPort: true, cors: false }),
      proxy: {
        '/api': TARGET,
        '/swagger': TARGET,
        '/assets': TARGET,
        '/hub': { target: TARGET.replace('http', 'ws'), ws: true },
        '/favicon.webp': TARGET,
      },
    },
    resolve: {
      tsconfigPaths: true,
    },
    preview: { port: 64000 },
    build: {
      outDir: 'build',
      assetsDir: 'static',
      cssMinify: 'esbuild',
      cssCodeSplit: false,
      chunkSizeWarningLimit: 2400,
      reportCompressedSize: true,
      rolldownOptions: {
        output: {
          hashCharacters: 'base36',
          chunkFileNames: 'static/[hash].js',
          assetFileNames: 'static/[hash].[ext]',
          entryFileNames: 'static/[name].[hash].js',
        },
      },
    },
    html: { cspNonce: '%nonce%' },
    plugins: [
      react(),
      banner(BANNER),
      workbench ? workbenchPlugin() : webfontDownload(
        [
          'https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,100..800;1,100..800&family=Lexend:wght@100..900&display=swap',
        ],
        {
          injectAsStyleTag: false,
          async: false,
        }
      ),
      Pages({ dirs: [{ dir: './src/pages', baseRoute: '', filePattern: '**/*.tsx' }] }),
      i18nVirtualManifest(),
      fetchContributors(!workbench),
      optimizeCssModules(),
    ],
  }
})
