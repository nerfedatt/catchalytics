// Helpers that read data out of the game's public bundle.

/** The game's literals are only loosely shaped; callers type what they read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = Record<string, any>;

/**
 * The game namespace's minified names: modules are assigned on `write` (`a.CONFIG=`) and read from `read`
 * (`a.CHANGELOG?.[0]`). One name (`a`) until v0.6.32, two since v0.6.35 (`Es.CONFIG=`, `t.CHANGELOG`).
 */
export interface Namespace {
  write: string;
  read: string;
}

export function namespaceOf(src: string): Namespace {
  const write = /([\w$]+)\.CHANGELOG=\[/.exec(src)?.[1];
  const read = /get VERSION\(\)\{return[^{}]*?\(([\w$]+)\.CHANGELOG\?\./.exec(src)?.[1];
  if (!write || !read) throw new Error('Game namespace not found (the bundle changed).');
  return { write, read };
}

/** Runs `body` with `a` as the game namespace, under both of its names. */
function runWith(ns: Namespace, a: Loose, extra: Loose, body: string): unknown {
  const scope: Loose = { [ns.write]: a, [ns.read]: a, ...extra };
  return Function(...Object.keys(scope), `"use strict"; ${body}`)(...Object.values(scope));
}

const escapeRe = (s: string) => s.replace(/\$/g, '\\$');

/** Text of the balanced {...}, [...] or (...) that starts right after `marker` (searching from `from`). */
export function literalAfter(src: string, marker: string, from = 0): string {
  let i = src.indexOf(marker, from);
  if (i < 0) throw new Error(`Marker not found: ${marker}`);
  i += marker.length;
  let depth = 0,
    quote: string | null = null;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') quote = c;
    else if ('{[('.includes(c)) depth++;
    else if ('}])'.includes(c) && --depth === 0) return src.slice(i, j + 1);
  }
  throw new Error(`Unbalanced literal after ${marker}`);
}

/**
 * Evaluates a data literal. `a` stands in for the game namespace that a few getters read
 * (e.g. CONFIG.VERSION reads a.CHANGELOG).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const evalLiteral = (text: string, ns: Namespace, a: Loose = {}): any => runWith(ns, a, {}, `return (${text});`);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stub: any = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : stub),
  apply: () => stub,
});
const GLOBALS = new Set(['JSON', 'Math', 'Object', 'Array', 'Number', 'String', 'Date', 'undefined', 'NaN', 'Infinity']);
/**
 * Evaluates a data literal that also names the module's own locals (helpers, shared conditions): those come back as
 * inert stubs, so only the plain data in it is meaningful, unless `locals` gives the real one. Sloppy-mode `with` on
 * purpose.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const evalLoose = (text: string, locals: Loose = {}): any =>
  Function(
    's',
    `with (s) { return (${text}
); }`,
  )(
    new Proxy(locals, {
      has: (_t, k) => !GLOBALS.has(String(k)),
      get: (t, k) => (k === Symbol.unscopables ? undefined : Object.hasOwn(t, k) ? t[k as string] : stub),
    }),
  );

/**
 * The game's STORY table. Since v0.6.35 its level methods go through a cache helper declared just before it
 * (`let c=null;const f=a=>c?.of===a.CHAPTERS&&…;`), which has to be the real one: a stub turns every level into 0.
 */
export function evalStory(src: string, ns: Namespace): Loose {
  const marker = `${ns.write}.STORY=`;
  const at = src.indexOf(marker);
  const m = /let (\w+)=null;const (\w+)=(\w+)=>\1\?\.of===\3\.CHAPTERS[^;]*;$/.exec(src.slice(Math.max(0, at - 1000), at));
  const story = evalLoose(literalAfter(src, marker), m ? { [m[2]]: Function(`${m[0]}return ${m[2]};`)() } : {}) as Loose;
  if (!(story.aceOf(0) > 0)) throw new Error('STORY levels read as 0: a new local helper is probably stubbed');
  return story;
}

/** Evaluates `a.NAME=function(){...}()`-style tables (STATUS, FORMS). `e` is the game's i18n helper: identity here. */
export function evalTable(src: string, ns: Namespace, name: string, a: Loose): Loose | undefined {
  try {
    const body = literalAfter(src, `${ns.write}.${name}=function()`);
    return runWith(ns, a, { e: (s: string) => s }, `return (function()${body})();`) as Loose;
  } catch (err) {
    console.warn(`Could not evaluate ${name}: ${(err as Error).message}`);
    return undefined;
  }
}

/** Applies the game's own stat and move patches (`CONFIG.BASE_STATS`, `CONFIG.MOVE_DATA`, since v0.6.40) in place, as it does at startup. */
export function applyPatches(config: Loose, pokedex: Loose[], moves: Loose): void {
  for (const p of pokedex) if (config.BASE_STATS?.[p.id]) p.stats = { ...p.stats, ...config.BASE_STATS[p.id] };
  for (const [k, v] of Object.entries(config.MOVE_DATA ?? {})) if (moves[k]) Object.assign(moves[k], v);
}

/** The game's move power: signature powers, power overrides, multi-hit averages. */
export function movePowerOf(config: Loose, moves: Loose) {
  return (key: string, opts?: { learn?: boolean }): number => {
    if (config.SIGNATURE_POWER?.[key] != null && !opts?.learn) return config.SIGNATURE_POWER[key];
    if (config.MOVE_POWER_OVERRIDES?.[key] != null) return config.MOVE_POWER_OVERRIDES[key];
    const base = moves[key]?.power || 0;
    const hits = config.MULTI_HIT?.[key];
    if (hits == null) return base;
    if (Array.isArray(hits)) return hits.reduce((s: number, h: number) => s + h, 0);
    if (hits === '2-5') return base * (config.MULTI_HIT_ODDS as number[]).reduce((s, p, i) => s + p * (i + 2), 0);
    return base * hits;
  };
}

/** The game's accuracy: it comes from the move's power, not the move's own accuracy (CONFIG.ACC_CURVE). */
export function accuracyOf(config: Loose, moves: Loose, power: number, key: string): number {
  const [lo, hi, min] = config.ACC_CURVE as [number, number, number];
  if (power <= 0) return moves[key]?.acc || 100;
  return 100 - (100 - min) * Math.min(1, Math.max(0, power - lo) / (hi - lo));
}

/**
 * Runs the game's own learnset builder: it merges pre-evolution moves, re-spreads move levels,
 * applies the game's learnset patches and sets `learnAll` ([level, move, fromId][]) on each species.
 * Returns id → learnAll. We run the builder itself rather than a port so the result is exact.
 */
export function buildLearnsets(src: string, ns: Namespace, a: Loose): Map<number, [number, string, number][]> {
  const start =
    // The dex loop may also patch stats (v0.6.40: CONFIG.BASE_STATS), and a few short statements may sit between it and
    // the power helper (v0.6.22: PENSION.ONE_ONLY flags; v0.6.40: CONFIG.MOVE_DATA).
    new RegExp(
      String.raw`const ([\w$]+)=${escapeRe(ns.read)}\.CONFIG,([\w$]+)=\{\};for\(const ([\w$]+) of ${escapeRe(ns.read)}\.POKEDEX\)\2\[\3\.id\]=\3(?:,[^;]{0,200})?;(?:(?!const )[^;]{0,200};){0,4}const [\w$]+=\(?([\w$]+)\)?=>\1\.MOVE_POWER_OVERRIDES\[\4\]\?\?([\w$]+)\(`,
    ).exec(src);
  if (!start) throw new Error('Learnset builder not found (the bundle changed).');
  const [, , dex, , , powerFn] = start;
  // Set in the dex loop until v0.6.32, a lazy getter (`Object.defineProperty(p,"learnAll",…)`) since v0.6.35.
  const tail = /\.learnAll=[\w$]+\.sort\([^)]*\)=>[^)]*\)\}|"learnAll",\{get:\(\)=>[^{}]*\}\)\}/g;
  tail.lastIndex = start.index;
  const end = tail.exec(src);
  if (!end) throw new Error('End of learnset builder not found.');
  const body = src.slice(start.index, end.index + end[0].length);
  const power = movePowerOf(a.CONFIG, a.MOVES);
  const out: Loose = runWith(ns, a, { e: (s: string) => s, [powerFn]: power }, `${body}; return ${dex};`) as Loose;
  return new Map(Object.values(out).map((p: Loose) => [p.id as number, p.learnAll as [number, string, number][]]));
}
