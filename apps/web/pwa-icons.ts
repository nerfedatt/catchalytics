import fs from 'node:fs';
import zlib from 'node:zlib';
import type { Plugin } from 'vite';

/** One app icon rendered from the pixel-art favicon. */
export interface IconSpec {
  file: string;
  size: number;
  /** Space around the ball, in output pixels. */
  pad: number;
  /** Fill behind the ball (#rrggbb); transparent when left out. */
  background?: string;
}

const RECT = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="#([0-9a-f]{6})"\s*\/>/gi;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Scales the favicon's 16×16 grid of <rect>s up with nearest-neighbour (sharp pixels) into an RGBA PNG. */
export function renderIcon(svg: string, spec: IconSpec): Buffer {
  const grid = Number(/viewBox="0 0 (\d+) \d+"/.exec(svg)?.[1] ?? 16);
  const scale = Math.floor((spec.size - 2 * spec.pad) / grid);
  const offset = Math.floor((spec.size - scale * grid) / 2);
  const stride = spec.size * 4 + 1;
  const raw = Buffer.alloc(stride * spec.size);
  if (spec.background) {
    const [r, g, b] = rgb(spec.background);
    for (let y = 0; y < spec.size; y++)
      for (let x = 0; x < spec.size; x++) raw.set([r, g, b, 255], y * stride + 1 + x * 4);
  }
  let rects = 0;
  for (const [, rx, ry, rw, rh, fill] of svg.matchAll(RECT)) {
    rects++;
    const [r, g, b] = rgb(fill);
    const x0 = offset + Number(rx) * scale;
    const y0 = offset + Number(ry) * scale;
    for (let y = y0; y < y0 + Number(rh) * scale; y++)
      for (let x = x0; x < x0 + Number(rw) * scale; x++) raw.set([r, g, b, 255], y * stride + 1 + x * 4);
  }
  if (!rects) throw new Error('pwa-icons: the favicon has no <rect> pixels to render');
  const header = Buffer.alloc(13);
  header.writeUInt32BE(spec.size, 0);
  header.writeUInt32BE(spec.size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA, no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Build only: renders the app icons from the favicon, so they never drift from it and need no committed PNGs
 * (publicDir is the git-ignored data/web). Also links the Apple touch icon from index.html.
 */
export function pwaIcons(svgPath: string, icons: IconSpec[], appleTouch: string): Plugin {
  let base = '/';
  return {
    name: 'pwa-icons',
    apply: 'build',
    configResolved(config) {
      base = config.base;
    },
    generateBundle() {
      const svg = fs.readFileSync(svgPath, 'utf8');
      for (const spec of icons) this.emitFile({ type: 'asset', fileName: spec.file, source: renderIcon(svg, spec) });
    },
    transformIndexHtml() {
      return [{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: base + appleTouch }, injectTo: 'head' }];
    },
  };
}
