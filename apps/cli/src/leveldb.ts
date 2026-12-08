// Read-only reader for a Chromium "Local Storage/leveldb" folder.
// Copies the folder first (the browser keeps it locked), then decodes .log (WAL) and .ldb (SSTable, snappy)
// and returns the newest value of every localStorage key for one origin. Never writes to the browser profile.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

type Put = (key: string, seq: number, val: Buffer | null) => void;

function varint(buf: Buffer, o: number): [number, number] {
  let r = 0,
    s = 0,
    b: number;
  do {
    b = buf[o++];
    r += (b & 0x7f) * 2 ** s;
    s += 7;
  } while (b & 0x80);
  return [r, o];
}

function snappy(src: Buffer): Buffer {
  const [len, start] = varint(src, 0);
  let i = start;
  const out = Buffer.alloc(len);
  let o = 0;
  while (i < src.length) {
    const tag = src[i++],
      t = tag & 3;
    if (t === 0) {
      let l = tag >> 2;
      if (l >= 60) {
        const n = l - 59;
        l = 0;
        for (let k = 0; k < n; k++) l |= src[i++] << (8 * k);
      }
      l += 1;
      src.copy(out, o, i, i + l);
      i += l;
      o += l;
    } else {
      let l: number, off: number;
      if (t === 1) {
        l = ((tag >> 2) & 7) + 4;
        off = ((tag >> 5) << 8) | src[i++];
      } else if (t === 2) {
        l = (tag >> 2) + 1;
        off = src.readUInt16LE(i);
        i += 2;
      } else {
        l = (tag >> 2) + 1;
        off = src.readUInt32LE(i);
        i += 4;
      }
      for (let k = 0; k < l; k++, o++) out[o] = out[o - off];
    }
  }
  return out;
}

function readLog(buf: Buffer, put: Put): void {
  const recs: Buffer[] = [];
  let cur: Buffer[] = [];
  for (let blk = 0; blk < buf.length; blk += 32768) {
    let o = blk;
    const end = Math.min(blk + 32768, buf.length);
    while (o + 7 <= end) {
      const len = buf.readUInt16LE(o + 4),
        type = buf[o + 6];
      if (type === 0 && len === 0) break;
      const data = buf.subarray(o + 7, o + 7 + len);
      o += 7 + len;
      if (type === 1) recs.push(data);
      else if (type === 2) cur = [data];
      else if (type === 3) cur.push(data);
      else if (type === 4) {
        cur.push(data);
        recs.push(Buffer.concat(cur));
        cur = [];
      }
    }
  }
  for (const r of recs) {
    if (r.length < 12) continue;
    const seq0 = Number(r.readBigUInt64LE(0)),
      cnt = r.readUInt32LE(8);
    let o = 12;
    for (let n = 0; n < cnt && o < r.length; n++) {
      const t = r[o++];
      let kl: number, vl: number;
      [kl, o] = varint(r, o);
      const k = r.subarray(o, o + kl);
      o += kl;
      if (t === 1) {
        [vl, o] = varint(r, o);
        put(k.toString('latin1'), seq0 + n, r.subarray(o, o + vl));
        o += vl;
      } else put(k.toString('latin1'), seq0 + n, null);
    }
  }
}

function readBlock(buf: Buffer, off: number, size: number): Buffer {
  const raw = buf.subarray(off, off + size);
  return buf[off + size] === 1 ? snappy(raw) : Buffer.from(raw);
}

function iterBlock(b: Buffer, cb: (key: Buffer, val: Buffer) => void): void {
  const nRest = b.readUInt32LE(b.length - 4);
  const end = b.length - 4 - nRest * 4;
  let o = 0,
    last = Buffer.alloc(0);
  while (o < end) {
    let sh: number, ns: number, vl: number;
    [sh, o] = varint(b, o);
    [ns, o] = varint(b, o);
    [vl, o] = varint(b, o);
    const key = Buffer.concat([last.subarray(0, sh), b.subarray(o, o + ns)]);
    o += ns;
    const val = b.subarray(o, o + vl);
    o += vl;
    last = key;
    cb(key, val);
  }
}

function readLdb(buf: Buffer, put: Put): void {
  // Footer: metaindex handle (offset, size), then index handle (offset, size).
  let o = buf.length - 48;
  [, o] = varint(buf, o);
  [, o] = varint(buf, o);
  const [io, o2] = varint(buf, o);
  const [is] = varint(buf, o2);
  iterBlock(readBlock(buf, io, is), (_, h) => {
    const [bo, p] = varint(h, 0);
    const [bs] = varint(h, p);
    iterBlock(readBlock(buf, bo, bs), (ik, v) => {
      const tag = ik.readBigUInt64LE(ik.length - 8);
      put(ik.subarray(0, ik.length - 8).toString('latin1'), Number(tag >> 8n), Number(tag & 0xffn) === 1 ? Buffer.from(v) : null);
    });
  });
}

const decodeValue = (v: Buffer): string =>
  v[0] === 0 ? v.subarray(1).toString('utf16le') : Buffer.from(v.subarray(1).toString('latin1'), 'latin1').toString('utf8');

/** Copy a leveldb folder to a temp dir and return {key: value} for the origin (newest values, deletions applied). */
export function readLocalStorage(leveldbDir: string, origin: string): Record<string, string> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-ldb-'));
  try {
    for (const f of fs.readdirSync(leveldbDir)) {
      if (!/\.(ldb|log)$/.test(f)) continue;
      try {
        fs.copyFileSync(path.join(leveldbDir, f), path.join(tmp, f));
      } catch {
        /* file rotated away mid-copy */
      }
    }
    const found = new Map<string, { seq: number; val: Buffer | null }>();
    const put: Put = (k, seq, val) => {
      const p = found.get(k);
      if (!p || seq > p.seq) found.set(k, { seq, val });
    };
    for (const f of fs.readdirSync(tmp)) {
      const buf = fs.readFileSync(path.join(tmp, f));
      try {
        if (f.endsWith('.log')) readLog(buf, put);
        else readLdb(buf, put);
      } catch {
        /* partial file: skip */
      }
    }
    const prefix = '_' + origin + '\x00\x01';
    const out: Record<string, string> = {};
    for (const [k, e] of found) if (k.startsWith(prefix) && e.val) out[k.slice(prefix.length)] = decodeValue(e.val);
    return out;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
