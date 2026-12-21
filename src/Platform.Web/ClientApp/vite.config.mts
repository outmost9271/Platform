import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import type { Socket } from 'node:net'
import process from 'process'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import banner from 'vite-plugin-banner'
import { optimizeCssModules } from 'vite-plugin-optimize-css-modules'
import Pages from 'vite-plugin-pages'
import webfontDownload from 'vite-plugin-webfont-dl'
import { i18nVirtualManifest } from './plugins/vite-i18n-virtual-manifest.ts'

function workbenchPlugin(): Plugin {
  const policy = process.env.PLATFORM_TEST_CLIENTS
  if (!policy) throw new Error('工作台缺少访问白名单 PLATFORM_TEST_CLIENTS。')
  const clients = new Set(['127.0.0.1', ...policy.split(','), process.env.PREVIEW_CLIENT])
  return {
    name: 'isolated-workbench',
    configureServer(server) {
      const http = server.httpServer
      if (!http) throw new Error('工作台需要独立的 HTTP 服务。')
      const checkClient = (socket: Socket) => {
        if (!socket.remoteAddress || !clients.has(socket.remoteAddress)) socket.destroy()
      }
      // Share Vite's request and upgrade handlers (including HMR and /hub) across both listeners.
      const https = createServer({
        cert: readFileSync('/run/secrets/tls.crt'),
        key: readFileSync('/run/secrets/tls.key'),
      })
      http.prependListener('connection', checkClient)
      https.prependListener('connection', checkClient)
      https.on('request', (req, res) => http.emit('request', req, res))
      https.on('upgrade', (req, socket, head) => http.emit('upgrade', req, socket, head))
      http.once('listening', () => https.listen(8443, '0.0.0.0'))
      http.once('close', () => https.close())
    },
    transformIndexHtml(html, { path }) {
      if (path === '/ui-showcase.html') return html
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
  const TARGET = workbench ? 'http://app:8080' : (env.VITE_BACKEND_URL ?? 'http://localhost:8080/')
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
        entries: ['*.html', 'src/pages/**/*.tsx'],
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
      optimizeCssModules(),
    ],
  }
})
