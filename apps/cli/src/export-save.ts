// `npm run save:export` → private/save.json, ready to load in the dashboard.
// Reads the save from your local Edge/Chrome storage, read-only. Set POKECATCH_PROFILE (e.g. "Default") to pick a profile.
// The file stays in private/, which git ignores. It contains your account's game data: don't share it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLatestSave } from './save.ts';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { latest, all } = loadLatestSave();
const out = path.join(root, 'private', 'save.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(latest.save));
console.log(`Profiles: ${all.map((p) => `${p.browser}/${p.profile} (${new Date(p.updatedAt).toISOString()})`).join(', ')}`);
console.log(`Exported ${latest.browser}/${latest.profile}, saved ${new Date(latest.updatedAt).toLocaleString()} → private/save.json`);
