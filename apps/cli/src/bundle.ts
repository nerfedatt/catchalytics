// Helpers that read data out of the game's public bundle.

/** The game's literals are only loosely shaped; callers type what they read. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = Record<string, any>;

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
export const evalLiteral = (text: string, a: Loose = {}): any => Function('a', `"use strict"; return (${text});`)(a);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stub: any = new Proxy(function () {}, {
  get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : stub),
  apply: () => stub,
});
const GLOBALS = new Set(['JSON', 'Math', 'Object', 'Array', 'Number', 'String', 'Date', 'undefined', 'NaN', 'Infinity']);
/**
 * Evaluates a data literal that also names the module's own locals (helpers, shared conditions): those come back as
 * inert stubs, so only the plain data in it is meaningful. Sloppy-mode `with` on purpose.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const evalLoose = (text: string): any =>
  Function(
    's',
    `with (s) { return (${text}); }`,
  )(new Proxy({}, { has: (_t, k) => !GLOBALS.has(String(k)), get: (_t, k) => (k === Symbol.unscopables ? undefined : stub) }));

/** Evaluates `a.NAME=function(){...}()`-style tables (STATUS, FORMS). `e` is the game's i18n helper: identity here. */
export function evalTable(src: string, name: string, a: Loose): Loose | undefined {
  try {
    const body = literalAfter(src, `a.${name}=function()`);
    return Function('a', 'e', `"use strict"; return (function()${body})();`)(a, (s: string) => s);
  } catch (err) {
    console.warn(`Could not evaluate ${name}: ${(err as Error).message}`);
    return undefined;
  }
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
export function buildLearnsets(src: string, a: Loose): Map<number, [number, string, number][]> {
  const start =
    // A few short statements may sit between the dex loop and the power helper (v0.6.22: PENSION.ONE_ONLY flags).
    /const (\w+)=a\.CONFIG,(\w+)=\{\};for\(const (\w+) of a\.POKEDEX\)\2\[\3\.id\]=\3;(?:[^;{}]{0,200};){0,4}const \w+=(\w+)=>\1\.MOVE_POWER_OVERRIDES\[\4\]\?\?([\w$]+)\(/.exec(
      src,
    );
  if (!start) throw new Error('Learnset builder not found (the bundle changed).');
  const [, , dex, , , powerFn] = start;
  const tail = /\.learnAll=[\w$]+\.sort\([^)]*\)=>[^)]*\)\}/g;
  tail.lastIndex = start.index;
  const end = tail.exec(src);
  if (!end) throw new Error('End of learnset builder not found.');
  const body = src.slice(start.index, end.index + end[0].length);
  const power = movePowerOf(a.CONFIG, a.MOVES);
  const out: Loose = Function('a', 'e', powerFn, `"use strict"; ${body}; return ${dex};`)(a, (s: string) => s, power);
  return new Map(Object.values(out).map((p: Loose) => [p.id as number, p.learnAll as [number, string, number][]]));
}
