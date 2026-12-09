import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';

const root = path.resolve(__dirname, '..', '..');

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
  plugins: [vue(), localSave(), spaFallback()],
  // data/web/game.json comes from `npm run extract` and is served as /game.json.
  publicDir: path.join(root, 'data', 'web'),
});
