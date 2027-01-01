// AFK Farming candy XP: the Candy Factory's daily pay, the Day Care's family candy, and Poké Mart Big candies.
// - Candy Factory (the game's `CandyRun` pay, checked against two real runs): each candy stop (every STEP floors) pays
//   candies worth K × the XP to the next level at the stop's level (Lv80 → 99 along CURVE), ×(1 + OVER_PAY) per STEP
//   floors past the curve's end; XL below Lv90, Big from it. SB_N Rare Candies at floor SB_AT and every SB_EVERY after
//   up to SB_SLOW, then every SB_SLOW_EVERY (v0.6.242: 10, 20, 30, 50, 70…), with no daily cap since then (SB_DAY
//   absent; with one, a stop past it pays its candies twice). Counts don't depend on your region.
// - Day Care (docs/GAME-RULES.md): each boarder gives its family 1 candy every 5 min, ×5 if shiny (×10 until v0.6.40);
//   supports and Ditto give none, and EXP supports' bonuses aren't counted. Candies are split evenly between the family members below Lv100 you own (team, PC, Day Care); one is worth
//   3 × ⌊0.8·L^2.4 + 10⌋ XP to a member at level L.
import { allSpecies } from './forms.ts';
import { allMons, type RawSave, type SaveMon } from './save.ts';
import { xpForNext } from './xp.ts';
import type { GameData } from './types.ts';

export interface CandyFactoryPay {
  floor: number;
  rare: number;
  xl: number;
  big: number;
  /** The XL and Big candies in Big candies. */
  bigEq: number;
}

/** What a Candy Factory run that reaches `floor` pays (stops up to and including it). */
export function candyFactoryPay(game: GameData, floor: number): CandyFactoryPay {
  const C = game.rules.candy,
    X = game.rules.xp;
  const out = { floor, rare: 0, xl: 0, big: 0, bigEq: 0 };
  if (!C || !X) return out;
  const curve = C.CURVE;
  const end = Math.ceil(curve[curve.length - 1][0]);
  const levelAt = (t: number) => {
    for (let i = 1; i < curve.length; i++) {
      const [f0, l0] = curve[i - 1],
        [f1, l1] = curve[i];
      if (t <= f1) return l0 + ((l1 - l0) * (t - f0)) / (f1 - f0);
    }
    return 100;
  };
  const sizes = C.SIZES ?? [
    [90, 'exp-candy-xl'],
    [999, 'exp-candy-big'],
  ];
  const candyXp = (k: string) => (X.candies[k] ?? 1e6) * X.candyMult;
  // The game's `we`: every SB_EVERY floors up to SB_SLOW, then every SB_SLOW_EVERY from it.
  const isSb = (t: number) =>
    C.SB_AT != null &&
    C.SB_EVERY != null &&
    t >= C.SB_AT &&
    (C.SB_SLOW == null || t <= C.SB_SLOW ? (t - C.SB_AT) % C.SB_EVERY === 0 : (t - C.SB_SLOW) % (C.SB_SLOW_EVERY ?? C.SB_EVERY) === 0);
  for (let t = C.STEP; t <= floor; t += C.STEP) {
    const lv = Math.min(99, Math.round(levelAt(t)));
    const kind = sizes.find(([l]) => lv < l)?.[1] ?? 'exp-candy-big';
    const k = t > curve[curve.length - 1][0] ? (C.K2 ?? 1) : (C.K ?? 1);
    const over = t > end ? (1 + (C.OVER_PAY ?? 0)) ** ((t - end) / C.STEP) : 1;
    // xpForNext and candy XP both scale with the region: region factor 1 here.
    const n = Math.max(1, Math.round((k * xpForNext(game, lv) * over) / candyXp(kind)));
    let times = 1;
    if (isSb(t)) {
      const r = Math.min(C.SB_N ?? 0, (C.SB_DAY ?? Infinity) - out.rare);
      out.rare += r;
      if (r < (C.SB_N ?? 0)) times = 2;
    }
    if (kind === 'exp-candy-xl') out.xl += n * times;
    else out.big += n * times;
  }
  out.bigEq = (out.xl * candyXp('exp-candy-xl') + out.big * candyXp('exp-candy-big')) / candyXp('exp-candy-big');
  return out;
}

export interface DayCareMember {
  uid: string;
  id: number;
  level: number;
  rank: number;
  shiny: boolean;
  where: 'team' | 'pc' | 'daycare';
  /** Candies a day it gets now, levels in the next 24 h, and hours to Lv100 (null: over 30 days). The split is
   * re-done as members reach Lv100. */
  candiesPerDay: number;
  levelsPerDay: number;
  hoursTo100: number | null;
}

export interface DayCareFamily {
  /** The family's species (root first). */
  ids: number[];
  boarders: { uid: string; id: number; shiny: boolean }[];
  candiesPerHour: number;
  /** Members still levelling (below Lv100); empty: the candies go nowhere. */
  members: DayCareMember[];
}

export interface DayCareHint {
  /** A shiny you own (not boarding) whose family still has members below Lv100. */
  uid: string;
  id: number;
  members: number;
  /** Its family's lowest level below 100. */
  lowest: number;
  /** The highest rank among those members, and that member's level (its lowest, on a tie). */
  rank: number;
  rankLevel: number;
}

/** Family of a species: everything reachable from its root through evolutions; a form counts as its base species. */
export function familyIndex(game: GameData): (id: number) => number[] {
  const all = allSpecies(game);
  const base = new Map(all.map((s) => [s.id, s.base ?? s.id]));
  const pre = new Map<number, number>();
  for (const s of game.species) for (const e of s.evo ?? []) if (!pre.has(e.to)) pre.set(e.to, s.id);
  const kids = new Map<number, number[]>();
  for (const [c, p] of pre) kids.set(p, [...(kids.get(p) ?? []), c]);
  const memo = new Map<number, number[]>();
  return (id: number) => {
    let r = base.get(id) ?? id;
    for (let p = pre.get(r); p != null && p !== r; p = pre.get(r)) r = p;
    let fam = memo.get(r);
    if (!fam) {
      fam = [];
      const walk = (n: number) => {
        if (fam!.includes(n)) return;
        fam!.push(n);
        for (const c of kids.get(n) ?? []) walk(c);
      };
      walk(r);
      memo.set(r, fam);
    }
    return fam;
  };
}

const DITTO = 132;

export function dayCareCandy(game: GameData, save: RawSave): { families: DayCareFamily[]; hints: DayCareHint[]; regionXp: number } {
  const fam = familyIndex(game);
  const X = game.rules.xp;
  const { candyMin = 5, shinyMult = 5 } = game.rules.dayCare ?? {};
  const order = [...new Set((game.hunt?.chapters ?? []).map((c) => c.region))];
  const unlocked = (save.adv as { unlocked?: number } | undefined)?.unlocked ?? 0;
  const region = game.hunt?.chapters[Math.min(Math.max(unlocked, 0), (game.hunt?.chapters.length ?? 1) - 1)]?.region ?? order[0];
  const regionXp = X?.regionXp?.[region ?? 'kanto'] ?? 1;
  const team = new Set(save.team ?? []);
  const owned = allMons(save).filter((x) => x.where === 'pc' || x.where === 'daycare');
  const famKey = (id: number) => fam(id)[0];
  const byFam = new Map<number, { mon: SaveMon; where: 'team' | 'pc' | 'daycare' }[]>();
  for (const x of owned) {
    const k = famKey(x.mon.id);
    const w = x.where === 'daycare' ? 'daycare' : team.has(x.mon.uid) ? 'team' : 'pc';
    byFam.set(k, [...(byFam.get(k) ?? []), { mon: x.mon, where: w }]);
  }
  const boarders = (save.pension?.mons ?? [])
    .filter((x) => !x.sup && !x.lay)
    .map((x) => x.mon)
    .filter((m) => m && m.id !== DITTO);
  const families: DayCareFamily[] = [];
  for (const k of [...new Set(boarders.map((m) => famKey(m.id)))]) {
    const bs = boarders.filter((m) => famKey(m.id) === k);
    const perHour = bs.reduce((a, m) => a + (60 / candyMin) * (m.shiny ? shinyMult : 1), 0);
    const levelling = (byFam.get(k) ?? []).filter((x) => x.mon.level < 100);
    const each = levelling.length ? (perHour * 24) / levelling.length : 0;
    // Hour by hour: the family's candies split between the members still below Lv100.
    const st = levelling.map((x) => ({
      L: x.mon.level,
      xp: x.mon.xp ?? 0,
      rank: x.mon.rank ?? 0,
      day: x.mon.level,
      done: null as number | null,
    }));
    const need = (L: number, rank: number) => xpForNext(game, L, rank) * regionXp;
    for (let h = 1; h <= 24 * 30 && st.some((m) => m.done == null); h++) {
      const left = st.filter((m) => m.done == null);
      for (const m of left) {
        m.xp += (perHour / left.length) * 3 * Math.floor(0.8 * m.L ** 2.4 + 10);
        while (m.L < 100 && m.xp >= need(m.L, m.rank)) {
          m.xp -= need(m.L, m.rank);
          m.L++;
        }
        if (m.L >= 100) m.done = h;
        if (h === 24) m.day = m.L + m.xp / need(Math.min(99, m.L), m.rank);
      }
      if (h === 24) for (const m of st) if (m.done != null && m.done <= 24) m.day = 100;
    }
    families.push({
      ids: fam(k),
      boarders: bs.map((m) => ({ uid: m.uid, id: m.id, shiny: !!m.shiny })),
      candiesPerHour: perHour,
      members: levelling
        .map((x, i) => {
          const L = x.mon.level;
          return {
            uid: x.mon.uid,
            id: x.mon.id,
            level: L,
            rank: x.mon.rank ?? 0,
            shiny: !!x.mon.shiny,
            where: x.where,
            candiesPerDay: each,
            levelsPerDay: Math.max(0, (st[i].done != null && st[i].done! <= 24 ? 100 : st[i].day) - L),
            hoursTo100: st[i].done,
          };
        })
        .sort((a, b) => a.level - b.level),
    });
  }
  // Shinies you could board instead: their family has the most members still levelling.
  const boarding = new Set(boarders.map((m) => famKey(m.id)));
  const hints: DayCareHint[] = [];
  const seen = new Set<number>();
  for (const x of owned) {
    if (!x.mon.shiny || x.where === 'daycare' || x.mon.id === DITTO || team.has(x.mon.uid)) continue;
    const k = famKey(x.mon.id);
    if (seen.has(k) || boarding.has(k)) continue;
    const below = (byFam.get(k) ?? []).filter((m) => m.mon.level < 100);
    if (!below.length) continue;
    seen.add(k);
    const top = [...below].sort((a, b) => (b.mon.rank ?? 0) - (a.mon.rank ?? 0) || a.mon.level - b.mon.level)[0].mon;
    hints.push({
      uid: x.mon.uid,
      id: x.mon.id,
      members: below.length,
      lowest: Math.min(...below.map((m) => m.mon.level)),
      rank: top.rank ?? 0,
      rankLevel: top.level,
    });
  }
  // Ranked members first: their levels cost ×1.5 per rank, so they need the free candies most.
  hints.sort((a, b) => b.rank - a.rank || b.members - a.members || a.lowest - b.lowest);
  return { families, hints: hints.slice(0, 12), regionXp };
}
