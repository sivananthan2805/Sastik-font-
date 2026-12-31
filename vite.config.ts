import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    define: {
      'import.meta.env.VITE_APP_URL': JSON.stringify(
        process.env.VITE_APP_URL || process.env.APP_URL || ''
      ),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'pwa-dev-manifest-link',
        enforce: 'pre',
        apply: 'serve',
        resolveId(id: string) {
          if (
            id === '/@vite-plugin-pwa/pwa-entry-point-loaded' ||
            id === 'virtual:pwa-entry-point-loaded'
          ) {
            return '\0pwa-dev-noop';
          }
          return null;
        },
        load(id: string) {
          if (id === '\0pwa-dev-noop') {
            return 'export default function registerDevSW() {}\n';
          }
          return null;
        },
        configureServer(server) {
          server.middlewares.use('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end('export default function registerDevSW() {}\n');
          });
          const sendUnregisterSw = (_req: unknown, res: {setHeader: (k: string, v: string) => void; end: (body: string) => void}) => {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(
              "self.addEventListener('install', () => self.skipWaiting());\n" +
              "self.addEventListener('activate', (event) => {\n" +
              "  event.waitUntil(self.registration.unregister());\n" +
              "});\n"
            );
          };
          server.middlewares.use('/dev-sw.js', sendUnregisterSw);
          server.middlewares.use('/sw.js', sendUnregisterSw);
          server.middlewares.use('/manifest.webmanifest', (_req, res) => {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.end(
              JSON.stringify({
                id: '/',
                name: 'சஷ்டிக் font',
                short_name: 'சஷ்டிக் font',
                description:
                  'Tamil Unicode, English, Sakal Bharati, MCL Mangai, MCL Vaidehi & Bamini Converter with Google Sheet Sync',
                theme_color: '#3730a3',
                background_color: '#f8fafc',
                display: 'standalone',
                orientation: 'portrait-primary',
                start_url: '/',
                scope: '/',
                icons: [
                  {
                    src: '/pwa-192x192.png',
                    sizes: '192x192',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'any',
                  },
                  {
                    src: '/pwa-maskable-512x512.png',
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ],
              })
            );
          });
        },
        transformIndexHtml(html: string): string {
          if (!html.includes('rel="manifest"')) {
            return html.replace('</head>', '  <link rel="manifest" href="/manifest.webmanifest" />\n  </head>');
          }
          return html;
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'சஷ்டிக் font',
          short_name: 'சஷ்டிக் font',
          description:
            'Tamil Unicode, English, Sakal Bharati, MCL Mangai, MCL Vaidehi & Bamini Converter with Google Sheet Sync',
          theme_color: '#3730a3',
          background_color: '#f8fafc',
          display: 'standalone',
          orientation: 'portrait-primary',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/*.apk', '**/*.idsig'],
          navigateFallbackDenylist: [/^\/api\//, /\.apk$/i, /\.idsig$/i],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      {
        name: 'serve-android-apk',
        configureServer(server) {
          const serveApk = (_req: unknown, res: {setHeader: (k: string, v: string) => void; end?: () => void}, next: () => void) => {
            const apkPath = path.resolve(__dirname, 'public/sashtik-font.apk');
            if (!fs.existsSync(apkPath)) {
              next();
              return;
            }
            const stat = fs.statSync(apkPath);
            res.setHeader('Content-Type', 'application/vnd.android.package-archive');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('Content-Length', String(stat.size));
            res.setHeader(
              'Content-Disposition',
              'attachment; filename="sastik font.apk"; filename*=UTF-8\'\'sastik%20font.apk'
            );
            fs.createReadStream(apkPath).pipe(res as unknown as NodeJS.WritableStream);
          };
          server.middlewares.use('/sashtik-font.apk', serveApk);
          server.middlewares.use('/tamil-multifont-studio.apk', serveApk);
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: [
        'firebase',
        '@firebase/app',
        '@firebase/component',
        '@firebase/util',
        '@firebase/auth',
        '@firebase/firestore',
      ],
    },
    optimizeDeps: {
      include: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
