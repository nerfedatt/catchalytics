// Builds the extension into dist/: TypeScript sources become plain scripts (types stripped by Node, no bundler),
// and the manifest takes its version from package.json. Load dist/ unpacked in chrome://extensions.
import fs from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import path from 'node:path';

const here = import.meta.dirname;
const src = path.join(here, 'src');
const out = path.join(here, 'dist');
const { version } = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')) as { version: string };

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const f of fs.readdirSync(src)) {
  const from = path.join(src, f);
  if (f.endsWith('.ts')) {
    fs.writeFileSync(path.join(out, f.replace(/\.ts$/, '.js')), stripTypeScriptTypes(fs.readFileSync(from, 'utf8')));
  } else if (f === 'manifest.json') {
    const manifest = JSON.parse(fs.readFileSync(from, 'utf8')) as Record<string, unknown>;
    fs.writeFileSync(path.join(out, f), JSON.stringify({ ...manifest, version }, null, 2) + '\n');
  } else {
    fs.copyFileSync(from, path.join(out, f));
  }
}
fs.cpSync(path.join(here, 'icons'), path.join(out, 'icons'), { recursive: true });
console.log(`Catchalytics extension ${version} → ${path.relative(process.cwd(), out)}`);
