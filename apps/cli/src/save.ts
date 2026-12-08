// Finds the PokeCatch save in local Edge/Chrome profiles (read-only) and picks the most recently played one.
import fs from 'node:fs';
import path from 'node:path';
import { readLocalStorage } from './leveldb.ts';
import type { RawSave } from '../../../packages/core/src/save.ts';

export interface ProfileDir {
  browser: 'edge' | 'chrome';
  profile: string;
  dir: string;
}
export interface FoundSave extends ProfileDir {
  save: RawSave;
  storage: Record<string, string>;
  updatedAt: number;
}

const ORIGIN = 'https://pokecatch-online.app';
// Only these keys are ever kept. The login token (sb-*-auth-token) is never read into the result.
const ALLOW = [
  /^gachamon-save-v1$/,
  /^pokecatch-cloud-user$/,
  /^pokecatch-trades-sp-/,
  /^pokecatch-raid-boards$/,
  /^pokecatch-zone-boards$/,
];

function profileDirs(): ProfileDir[] {
  const la = process.env.LOCALAPPDATA || '';
  const roots: [ProfileDir['browser'], string][] = [
    ['edge', path.join(la, 'Microsoft', 'Edge', 'User Data')],
    ['chrome', path.join(la, 'Google', 'Chrome', 'User Data')],
  ];
  const out: ProfileDir[] = [];
  for (const [browser, root] of roots) {
    if (!fs.existsSync(root)) continue;
    for (const p of fs.readdirSync(root)) {
      const dir = path.join(root, p, 'Local Storage', 'leveldb');
      if (fs.existsSync(dir)) out.push({ browser, profile: p, dir });
    }
  }
  return out;
}

// Set POKECATCH_PROFILE (e.g. "Default" or "edge/Default") to always use that profile instead of the newest one.
export function loadLatestSave(profile = process.env.POKECATCH_PROFILE) {
  const found: FoundSave[] = [];
  for (const p of profileDirs()) {
    let ls: Record<string, string>;
    try {
      ls = readLocalStorage(p.dir, ORIGIN);
    } catch {
      continue;
    }
    if (!ls['gachamon-save-v1']) continue;
    const kept = Object.fromEntries(Object.entries(ls).filter(([k]) => ALLOW.some((r) => r.test(k))));
    const save = JSON.parse(kept['gachamon-save-v1']) as RawSave;
    found.push({ ...p, save, storage: kept, updatedAt: save.updatedAt || 0 });
  }
  if (!found.length) throw new Error('No PokeCatch save found in Edge/Chrome profiles.');
  found.sort((a, b) => b.updatedAt - a.updatedAt);
  if (profile) {
    const want = profile.toLowerCase();
    const i = found.findIndex((f) => [f.profile, `${f.browser}/${f.profile}`].some((n) => n.toLowerCase() === want));
    if (i < 0)
      throw new Error(`Profile "${profile}" has no PokeCatch save. Found: ${found.map((f) => `${f.browser}/${f.profile}`).join(', ')}`);
    found.unshift(...found.splice(i, 1));
  }
  return {
    latest: found[0],
    all: found.map((f) => ({ browser: f.browser, profile: f.profile, updatedAt: f.updatedAt, mons: f.save.mons?.length })),
  };
}
