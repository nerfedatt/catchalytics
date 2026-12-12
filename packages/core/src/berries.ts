// AFK Farming berries: which berry to eat for a goal, and where each berry is found. Route item finds (STORY.ITEM_TABLE:
// a weighted pick on ITEM_EVENT_CHANCE of the passes through a route with an item, berries gated by badges in the region)
// and town events (one at most every TOWN_EVENT.pickedMs). Expected values only: no roll is predicted.
import { lapMsOf, type KoPace } from './moneyfarm.ts';
import type { RawSave } from './save.ts';
import type { GameData, RegionKey } from './types.ts';

export interface BerryGoal {
  key: string;
  goal: string;
  /** Berries for it, best first, and what each does. */
  /** `active`: this berry's buff runs until then. */
  berries: { key: string; effect: string; stock: number; active?: number }[];
}

/** What each buff family does, in words. */
function effectOf(b: { family: string; mult: number; only?: string; tier?: string }): string {
  switch (b.family) {
    case 'capture':
      return `Catch chance ×${b.mult}`;
    case 'rare':
      return b.only ? `Only ${b.only} species appear` : `${b.tier ? b.tier[0].toUpperCase() + b.tier.slice(1) : 'Rare'} species ×${b.mult}`;
    case 'dex':
      return `Species you haven't caught in that region ×${b.mult}`;
    case 'xp':
      return `XP ×${b.mult}`;
    case 'money':
      return `Money ×${b.mult}`;
    case 'shiny':
      return `Shiny chance ×${b.mult}`;
    case 'roam':
      return `Roaming legends ×${b.mult}`;
    case 'horde':
      return `Hordes ×${b.mult}`;
    default:
      return `${b.family} ×${b.mult}`;
  }
}

const GOALS: { key: string; goal: string; families: string[]; prefer?: string[] }[] = [
  { key: 'money', goal: 'Money', families: ['money'] },
  { key: 'xp', goal: 'XP', families: ['xp'] },
  { key: 'shiny', goal: 'Shinies', families: ['shiny', 'capture'] },
  {
    key: 'dex',
    goal: 'Dex (species you lack)',
    families: ['dex', 'rare'],
    prefer: ['enigma-berry', 'nanab-berry', 'bluk-berry', 'cheri-berry'],
  },
  { key: 'catch', goal: 'Catching', families: ['capture'], prefer: ['golden-razz-berry', 'razz-berry'] },
  { key: 'roam', goal: 'Roaming legends', families: ['roam'] },
  { key: 'horde', goal: 'Hordes', families: ['horde'] },
];

export function berryGoals(game: GameData, save: RawSave, now: number): BerryGoal[] {
  const B = game.hunt?.berries;
  if (!B) return [];
  const buffs = (save as { buffs?: Record<string, { key: string; until: number }> }).buffs ?? {};
  return GOALS.map((g) => {
    const keys = Object.entries(B.buffs)
      .filter(([, b]) => g.families.includes(b.family))
      .sort(([ka, a], [kb, b]) => {
        const p = (k: string) => (g.prefer?.includes(k) ? g.prefer.indexOf(k) : 99);
        return g.families.indexOf(a.family) - g.families.indexOf(b.family) || p(ka) - p(kb) || b.mult - a.mult;
      });
    return {
      key: g.key,
      goal: g.goal,
      berries: keys.map(([k, b]) => {
        const on = buffs[b.family];
        return {
          key: k,
          effect: effectOf(b),
          stock: save.items?.[k] ?? 0,
          ...(on?.key === k && on.until > now ? { active: on.until } : {}),
        };
      }),
    };
  });
}

/** Badges won in a region before a chapter (the game's `mt`): gyms with a badge in earlier chapters of that region. */
function badgesBefore(game: GameData, chapter: number): number {
  const chs = game.hunt?.chapters ?? [];
  const reg = chs[chapter]?.region;
  return chs.filter((c, i) => i < chapter && c.region === reg && c.money?.gyms.some((g) => g.badge)).length;
}

/** Expected finds of each item per pass through one of the chapter's item routes. */
export function routeFindOdds(game: GameData, chapter: number): Map<string, number> {
  const B = game.hunt?.berries;
  const out = new Map<string, number>();
  if (!B) return out;
  const have = badgesBefore(game, chapter);
  const table = B.table.map(([w, k]) => [have < (B.badges[k] ?? 0) ? 0 : w, k] as const);
  const tot = table.reduce((a, [w]) => a + w, 0) || 1;
  for (const [w, k] of table) if (w > 0) out.set(k, (B.find * w) / tot);
  return out;
}

export interface BerryRow {
  chapter: number;
  name: string;
  region: RegionKey;
  /** Routes with an item find, and fights a lap. */
  itemRoutes: number;
  fights: number;
  perLap: number;
  perFight: number;
  perHour: number | null;
  /** Lap length (ms) at your pace. */
  lapMs: number | null;
  locked: boolean;
  /** Not found here: too few badges in the region for this berry. */
  gated: boolean;
}

/** Chapters ranked by finds of one berry. */
export function berryFarm(game: GameData, save: RawSave, berry: string, msPerKo?: KoPace): BerryRow[] {
  const H = game.hunt;
  if (!H?.berries) return [];
  const unlocked = save.adv?.unlocked ?? -1;
  return H.chapters
    .map((c, i): BerryRow => {
      const items = c.money?.items ?? 0;
      const p = routeFindOdds(game, i).get(berry) ?? 0;
      const fights = (c.wildOther ?? 0) + c.routes.reduce((a, r) => a + (r.wild ?? 0), 0) + (c.trainers ?? 0) + (c.money?.gymTrainers ?? 0);
      const perLap = items * p;
      const lapMs = lapMsOf(game, i, msPerKo);
      return {
        chapter: i,
        name: c.name,
        region: c.region,
        itemRoutes: items,
        fights,
        perLap,
        perFight: perLap / Math.max(1, fights),
        perHour: lapMs ? (perLap * 3_600_000) / lapMs : null,
        lapMs,
        locked: i > unlocked,
        gated: items > 0 && p === 0,
      };
    })
    .filter((r) => r.itemRoutes > 0)
    .sort((a, b) => b.perFight - a.perFight);
}

/** Town events: the chance one gives this berry, and the most per hour (one event every `everyMs` at best). */
export function townBerry(game: GameData, berry: string): { perEvent: number; perHourMax: number } {
  const T = game.hunt?.berries?.town;
  if (!T) return { perEvent: 0, perHourMax: 0 };
  const tot = Object.values(T.weights).reduce((a, b) => a + b, 0) || 1;
  const perEvent = (T.item * (T.weights[berry] ?? 0)) / tot;
  return { perEvent, perHourMax: perEvent * (3_600_000 / T.everyMs) };
}
