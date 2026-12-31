import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';

// Brand colours: teal accent (theme-color) and the light app background (splash screen).
const THEME_COLOR = '#0f766e';
const BACKGROUND_COLOR = '#f4f5ed';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 750,
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
      },
      output: {
        // Split large vendor libs into their own chunks so the app shell stays lean.
        // The hash router lazy-loads feature chunks; splitting heavy deps here keeps
        // main.js under the 500 kB warning limit and improves initial load.
        manualChunks: (id) => {
          if (id.includes('node_modules/@xenova/transformers')) return 'vendor-transformers';
          if (id.includes('node_modules/pdfjs-dist')) return 'vendor-pdf';
          if (id.includes('node_modules/sql.js')) return 'vendor-sql';
          if (id.includes('node_modules/chart.js')) return 'vendor-chart';
          if (id.includes('node_modules/tesseract.js')) return 'vendor-tesseract';
          if (id.includes('node_modules/onnxruntime-web')) return 'vendor-onnx';
        },
      },
    },
  },
  plugins: [
    // PWA: workbox generateSW. The precache manifest is generated from the real build output
    // (hashed filenames), so there is no hand-maintained list to go stale. The service worker is
    // registered by src/pwa/register.ts (injectRegister: false) and updates are user-prompted
    // (no skipWaiting), so a new deploy never swaps assets under a running page.
    VitePWA({
      strategies: 'generateSW',
      registerType: 'prompt',
      injectRegister: false,
      manifestFilename: 'manifest.webmanifest',
      includeAssets: [],
      manifest: {
        id: '/',
        name: 'Study Hub',
        short_name: 'Study Hub',
        description: 'AI-powered study companion: flashcards, quizzes, mock tests, analytics and more.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: THEME_COLOR,
        background_color: BACKGROUND_COLOR,
        lang: 'en',
        categories: ['education', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell + every hashed route chunk (the hash router lazy-loads one chunk per feature).
        globPatterns: ['**/*.{html,js,mjs,css,svg,png,ico,webmanifest,woff2}'],
        globIgnores: [
          '**/*.map',
          '**/*.wasm',
          '**/*.{mp3,ogg,m4a,wav}',
          '**/transformers-*.js', // local-AI runtime (~800 KB): runtime-cached on first use
          '**/pdf-*.js', // pdf.js (~500 KB)
          '**/pdf.worker*', // pdf.js worker (~1.2 MB)
          'icons/maskable-*.png',
          'icons/apple-touch-icon.png',
        ],
        maximumFileSizeToCacheInBytes: 1.5 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/oauth2callback/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        runtimeCaching: [
          // Never cache the API (AI proxy, TTS, ...). Listed first so nothing below can match it.
          { urlPattern: ({ url }) => url.pathname.startsWith('/api/'), handler: 'NetworkOnly' },
          // Heavy lazy chunks kept out of the precache (transformers, pdf.js + worker, wasm).
          // Hashed filenames are immutable, so cache-first is safe.
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/assets/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'sh-assets',
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [200] },
            },
          },
          // Other same-origin static files (icons, images, fonts).
          {
            urlPattern: ({ request, sameOrigin }) => sameOrigin && ['image', 'font'].includes(request.destination),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'sh-static', expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 } },
          },
          // Music / audio files, cached only once fully fetched (200), never precached.
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && (url.pathname.startsWith('/music/') || /\.(mp3|ogg|m4a|wav)$/i.test(url.pathname)),
            handler: 'CacheFirst',
            options: {
              cacheName: 'sh-audio',
              expiration: { maxEntries: 6, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [200] },
              rangeRequests: true,
            },
          },
          // Google Fonts (cross-origin; opaque responses are fine for fonts/CSS).
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'sh-gfonts-css', expiration: { maxEntries: 8 } },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.gstatic.com',
            handler: 'CacheFirst',
            options: {
              cacheName: 'sh-gfonts-files',
              expiration: { maxEntries: 20, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@core': path.resolve(__dirname, 'src/core'),
      '@features': path.resolve(__dirname, 'src/features'),
      '@ai': path.resolve(__dirname, 'src/ai'),
      '@ui': path.resolve(__dirname, 'src/ui'),
      '@hooks': path.resolve(__dirname, 'src/hooks'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3210',
        changeOrigin: true,
      },
    },
  },
});
