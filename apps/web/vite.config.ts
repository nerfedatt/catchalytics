import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { VitePWA } from 'vite-plugin-pwa';
import { pwaIcons } from './pwa-icons.ts';

const root = path.resolve(__dirname, '..', '..');
/** Shown in the footer, so you can tell which release a device has loaded. */
const appVersion = (JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string }).version;
/** The app's dark background (--bg in styles.css): title bar, splash screen and the maskable icon's fill. */
const themeColor = '#141826';

/** Dev only: serves private/save.json (written by `npm run save:export`) at /local-save.json. Never part of a build. */
function localSave(): Plugin {
  return {
    name: 'local-save',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/local-save.json', (_req, res) => {
        const file = path.join(root, 'private', 'save.json');
        if (!fs.existsSync(file)) {
          res.statusCode = 404;
          res.end('Run `npm run save:export` first.');
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

/** Build only: a copy of index.html as 404.html, so static hosts like GitHub Pages serve the app on deep links. */
function spaFallback(): Plugin {
  return {
    name: 'spa-fallback',
    apply: 'build',
    writeBundle(opts) {
      if (opts.dir) fs.copyFileSync(path.join(opts.dir, 'index.html'), path.join(opts.dir, '404.html'));
    },
  };
}

export default defineConfig({
  // BASE=/catchalytics/ for GitHub Pages (served under the repository name).
  base: process.env.BASE ?? '/',
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(appVersion) },
  plugins: [
    vue(),
    localSave(),
    spaFallback(),
    // Installable app (Chrome/Edge "Install"): icons rendered from the favicon, plus the manifest and service worker.
    pwaIcons(
      path.join(__dirname, 'src', 'assets', 'pokeball.svg'),
      [
        { file: 'icons/icon-192.png', size: 192, pad: 8 },
        { file: 'icons/icon-512.png', size: 512, pad: 16 },
        // Maskable: the ball stays inside the centre 80% safe zone that launchers crop to.
        { file: 'icons/maskable-512.png', size: 512, pad: 64, background: themeColor },
        { file: 'icons/apple-touch-icon.png', size: 180, pad: 10, background: themeColor },
      ],
      'icons/apple-touch-icon.png',
    ),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Catchalytics',
        short_name: 'Catchalytics',
        description: "Unofficial, read-only planner and Pokémon rankings for Poke'Catch.",
        display: 'standalone',
        theme_color: themeColor,
        background_color: themeColor,
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The app shell only. 404.html is the static host's copy of index.html.
        globPatterns: ['**/*.{js,css,html,svg,png}'],
        globIgnores: ['404.html'],
        runtimeCaching: [
          {
            // Game data and reference grades: the latest deploy when online, the last copy offline.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/(game|scorer)\.json$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: { cacheName: 'data' },
          },
          {
            urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'fonts', expiration: { maxEntries: 20 } },
          },
        ],
      },
    }),
  ],
  // data/web/game.json comes from `npm run extract` and is served as /game.json.
  publicDir: path.join(root, 'data', 'web'),
});
