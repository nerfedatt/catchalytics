// Where a Pokémon comes from, save-free, like the game's dex card ("Where to find it"): wild routes by region and
// chapter, one-off encounters, legend zones, evolutions, Mega Evolution and Mega raids, and form rules.
import { allSpecies } from './forms.ts';
import type { GameData, RegionKey } from './types.ts';

export interface FindSpot {
  kind: 'wild' | 'static' | 'gift' | 'egg' | 'trade' | 'legend' | 'evolve' | 'mega' | 'raid' | 'form';
  /** Bold line: the chapter, zone or action. */
  title: string;
  /** Second line: the routes, or how. */
  sub?: string;
  /** Best share of encounters (wild), or the chance per visit. */
  pct?: number;
  /** Conditions and limits, in words (night only, in sandstorm, after a quest…). */
  notes: string[];
  /** Chapter index, when it's on the path. */
  chapter?: number;
  /** Level, or the chapter's level band. */
  lv?: number | [number, number];
  /** The species it comes from (evolution, Mega Evolution, form change). */
  from?: number;
}

export interface FindRegion {
  region: RegionKey | null;
  /** Best wild share in this region. */
  max?: number;
  spots: FindSpot[];
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** Every way to get this species or form, grouped by region in the game's order. */
export function whereToFind(game: GameData, id: number): FindRegion[] {
  const byId = new Map(allSpecies(game).map((s) => [s.id, s]));
  const nameOf = (x: number) => byId.get(x)?.name ?? `#${x}`;
  const hunt = game.hunt;
  const cond = (k: string) =>
    k === 'night'
      ? 'night'
      : k === 'day'
        ? 'day'
        : (hunt?.weathers[k]?.name ?? hunt?.seasons.find((s) => s.key === k)?.name ?? k).toLowerCase();
  const item = (k: string) => game.itemNames?.[k] ?? k.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  const spots: (FindSpot & { region: RegionKey | null })[] = [];

  hunt?.chapters.forEach((ch, i) => {
    const routes = ch.routes
      .map((r) => ({ r, sp: r.spawns.find((s) => s.id === id) }))
      .filter(
        (x): x is { r: (typeof ch.routes)[number]; sp: NonNullable<typeof x.sp> } =>
          !!x.sp && (x.sp.pct > 0 || Object.values(x.sp.when ?? {}).some((v) => v > 0)),
      );
    if (routes.length) {
      const best = Math.max(...routes.flatMap(({ sp }) => [sp.pct, ...Object.values(sp.when ?? {})]));
      const notes = new Set<string>();
      // Only under a condition everywhere: say which.
      if (routes.every(({ sp }) => !sp.pct)) {
        const only = new Set(
          routes.flatMap(({ sp }) =>
            Object.entries(sp.when ?? {})
              .filter(([, v]) => v > 0)
              .map(([k]) => cond(k)),
          ),
        );
        notes.add(`${[...only].join(' or ')} only`);
      }
      for (const { r, sp } of routes) {
        if (sp.quest) notes.add(`after the ${item(sp.quest)} quest`);
        if (sp.daily) notes.add('daily spot');
        if (sp.honey) notes.add('honey');
        if (r.safari) notes.add('Friend Safari, its type day');
      }
      spots.push({
        region: ch.region,
        kind: 'wild',
        title: ch.name,
        sub: routes.length > 2 ? `${routes.length} areas` : routes.map(({ r }) => r.name).join(', '),
        pct: r1(best),
        notes: [...notes],
        chapter: i,
        ...(ch.lv ? { lv: ch.lv } : {}),
      });
    }
    for (const st of ch.statics)
      if (st.ids.includes(id))
        spots.push({
          region: ch.region,
          kind: st.kind,
          title: ch.name,
          sub: st.name,
          ...(st.chance ? { pct: r1(st.chance * 100) } : {}),
          notes: [
            ...(st.time ? [`${st.time} only`] : []),
            ...(st.skies?.length ? [`in ${st.skies.map(cond).join(' or ')}`] : []),
            ...(st.need ? [st.need] : st.caught?.length ? [`catch ${st.caught.map(nameOf).join(', ')} first`] : []),
            ...(st.ids.length > 1 ? [`pick one of ${st.ids.length}`] : []),
          ],
          chapter: i,
        });
  });

  for (const z of game.rules.legend?.zones ?? [])
    if (z.id === id || z.forms?.includes(id))
      spots.push(
        z.mega
          ? {
              region: z.region,
              kind: 'legend',
              title: `Legendary Mega Raid · ${z.name}`,
              sub: `Tuesdays after the Kalos League, in its week · own ${nameOf(z.base ?? 0)}`,
              notes: ['1% per Ball, one Ball per win'],
              lv: z.level,
            }
          : {
              region: z.region,
              kind: 'legend',
              title: z.title ?? z.name,
              sub: z.unlock,
              notes: z.forms && z.forms.length > 1 ? ['one form a week'] : [],
              lv: z.level,
            },
      );

  for (const s of allSpecies(game))
    for (const e of s.evo ?? [])
      if (e.to === id)
        spots.push({
          region: null,
          kind: 'evolve',
          title: `Evolve ${s.name}`,
          sub: [
            e.level ? `Lv. ${e.level}` : '',
            e.item ? item(e.item) : '',
            e.party ? `with ${nameOf(e.party)} in the team` : '',
            e.weather?.length ? `in ${e.weather.map(cond).join(' or ')}` : '',
            e.time ? `by ${e.time}` : '',
          ]
            .filter(Boolean)
            .join(' · '),
          notes: [],
          from: s.id,
        });

  const me = byId.get(id);
  if (me?.mega && me.base != null) {
    const stones = Object.entries(game.megaStones ?? {})
      .filter(([, b]) => b === me.base)
      .map(([k]) => k);
    const raids = hunt?.megaRaids.filter((m) => m.mega === id) ?? [];
    spots.push({
      region: null,
      kind: 'mega',
      title: `Mega Evolve ${nameOf(me.base)}`,
      ...(stones.length ? { sub: stones.map(item).join(' or ') } : {}),
      notes: [],
      from: me.base,
    });
    for (const m of raids)
      spots.push({
        region: m.region,
        kind: 'raid',
        title: `Mega raid · ${hunt?.chapters[m.chapter]?.name ?? ''}`,
        sub: m.places.join(', '),
        notes: [...(m.when ? [`brings ${cond(m.when)}`] : []), ...(m.shiny ? ['always shiny'] : [])],
        chapter: m.chapter,
      });
  }
  if (me?.base != null && !me.mega) {
    const r = me.rule;
    if (r?.weather?.length)
      spots.push({
        region: null,
        kind: 'egg',
        title: `Hatch a ${nameOf(me.base)} egg`,
        sub: `Day Care weather: ${r.weather.map(cond).join(' or ')}`,
        notes: [],
        from: me.base,
      });
    if (r?.plate)
      spots.push({
        region: null,
        kind: 'form',
        title: `Give a plate to a Normal ${nameOf(me.base)}`,
        sub: `${item(r.plate)} plate (Underground only) · permanent`,
        notes: [],
        from: me.base,
      });
  }
  // Arceus is the weekly World Boss (GAME-RULES §25): caught in the window after its shield falls.
  const wb = game.rules.worldBoss;
  if (id === 493 && wb)
    spots.push({
      region: wb.unlock,
      kind: 'legend',
      title: 'World Boss',
      sub: `Weekly, after the League · ${wb.captureH} h to catch it once its shield falls, ${r1(wb.catch * 100)}% per Ball`,
      notes: [],
    });
  if (me?.unique) spots.push({ region: null, kind: 'gift', title: 'Event Pokémon', notes: [] });

  // Regions in the game's order (chapters first), then the region-free ways.
  const order: (RegionKey | null)[] = [];
  for (const s of spots) if (!order.includes(s.region)) order.push(s.region);
  order.sort((a, b) => (a == null ? 1 : 0) - (b == null ? 1 : 0));
  return order.map((region) => {
    const list: FindSpot[] = spots.filter((s) => s.region === region);
    const wild = list.filter((s) => s.kind === 'wild').map((s) => s.pct ?? 0);
    return { region, ...(wild.length ? { max: Math.max(...wild) } : {}), spots: list };
  });
}
