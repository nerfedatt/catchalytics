<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import {
  allSpecies,
  arceusForm,
  arceusTips,
  baseSpeciesId,
  CHROMA_TIER,
  chromaRun,
  eliteForm,
  fixedWeather,
  isLegend,
  letter,
  legendKnobs,
  legendMatchup,
  legendSpecies,
  MEGA_RAID_GROUPS,
  megaRaidPick,
  REGIONS,
  teamApart,
  teamKey,
  towerWeek,
  type LegendEstimate,
  type LegendRole,
  type LegendTier,
  type LegendZone,
  type SaveMon,
  type Species,
} from '@pokecatch/core';
import ArceusForms from '../components/ArceusForms.vue';
import CheckBox from '../components/CheckBox.vue';
import PageTabs from '../components/PageTabs.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import TypeChip from '../components/TypeChip.vue';
import PixelSelect from '../components/PixelSelect.vue';
import PoolOptions from '../components/PoolOptions.vue';
import TeamGrid, { type TeamChip } from '../components/TeamGrid.vue';
import WorldBossPanel from '../components/WorldBossPanel.vue';
import { artUrl, itemUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, qNum, qStr, useQueryState } from '../composables/queryState.ts';
import { speciesGrades, useShinyBonus } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { simulate, useCandidates, usePoolOptions, type OwnedMon } from '../composables/sim.ts';
import { poolOptions, slotOptions, useTeamEdit } from '../composables/teamEdit.ts';
import { useWorldBoss } from '../composables/worldBoss.ts';
import { badgeBg, roman, type PixelOption } from '../ui.ts';
import type { SimResponse, WireCandidate } from '../workers/simTypes.ts';

type SimMargin = Extract<SimResponse, { kind: 'legend' }>['margins'][number];

const { data } = useGameData();
const { save } = useSave();
const { free, byUid, freeByUid } = useCandidates(data, 30);
const pool = usePoolOptions();
const L = computed(() => data.value?.rules.legend ?? null);

// ---- Page state (in the URL) ----
const TABS = ['bosses', 'mega', 'arceus'] as const;
const tab = ref<(typeof TABS)[number]>('bosses');
const zoneId = ref(0);
/** -1: your next tier. */
const tierPick = ref(-1);
/** 0: the zone's own boss, or this week's form. */
const formPick = ref(0);
/** '' = no weather; only used where the arena follows the live weather. */
const weatherPick = ref('');
const timePick = ref<'auto' | 'day' | 'night'>('auto');
/** Our picks: with Megas and legendaries, or only the rest of the team's candidates (a team holds one of each). */
const picksMega = ref(true);
const picksLegend = ref(true);
useQueryState({
  tab: qEnum(tab, 'bosses', TABS),
  zone: qNum(zoneId, 0),
  tier: qNum(tierPick, -1),
  form: qNum(formPick, 0),
  weather: qStr(weatherPick, ''),
  time: qEnum(timePick, 'auto', ['auto', 'day', 'night'] as const),
  mega: qBool(picksMega, true),
  legend: qBool(picksLegend, true),
});

// ---- Arceus: the weekly catch fight, then (once the second shield falls) its Elite with the raid's three types ----
const ARCEUS = 493;
const { state: wb, elite: arceusElite, known: knownTypes, types: trioTypes, setType, typeOptions } = useWorldBoss();
const onArceus = computed(() => tab.value === 'arceus');
/** The three forms of Arceus Elite, once all three types are set. */
const trio = computed(() => {
  const d = data.value;
  return d && onArceus.value && simTier.value && trioTypes.value.every(Boolean) ? trioTypes.value.map((t) => arceusForm(d, t)) : undefined;
});
const hpx = computed(() => (onArceus.value ? wb.value?.second?.hpx : undefined));
/** Arceus Elite can't be worked out before its types are known. */
const needsTypes = computed(() => onArceus.value && !!simTier.value && !trio.value);
function changeTab(t: (typeof TABS)[number]) {
  tab.value = t;
  tierPick.value = -1;
  formPick.value = 0;
}

// ---- Your progress per zone ----
const ownedIds = computed(() => new Set([...byUid.value.values()].map((x) => x.mon.id)));
const elite = computed(() => save.value?.elite ?? {});
const caught = (id: number) => !!save.value?.dex?.[id]?.caught;
/** Best Elite tier beaten since the v0.6 rework (older wins don't count). */
const best = (id: number) => (id === ARCEUS ? arceusElite.value : elite.value[id])?.r?.t ?? 0;
const chromaStage = (z: LegendZone, form: number) => {
  if (z.id === ARCEUS && !arceusElite.value) return null;
  const run = chromaRun(save.value, z, form);
  return run?.caught ? 'caught' : run?.won ? 'won' : null;
};
/** The ✦ state in the boss list: how many forms' shinies you have when each has its own (Deoxys). */
const chromaLabel = (z: LegendZone) =>
  z.forms ? `${z.forms.filter((f) => chromaStage(z, f) === 'caught').length}/${z.forms.length}` : (chromaStage(z, z.id) ?? 'open');
/** A Mega raid boss is caught once its capture step is done (`MegaRaid.capDone`), not when its dex entry is. */
const megaCaught = (id: number) => {
  const e = elite.value[id];
  return !!e?.mc?.caught || e?.got?.[1] === 'capture';
};
const zoneCaught = (z: LegendZone) => (z.id === ARCEUS ? wb.value?.phase === 'caught' : z.mega ? megaCaught(z.id) : caught(z.id));
/** The next step: 0 is the Base fight (a Mega raid's capture), 1–5 Elite, 6 ✦. */
const nextTier = (z: LegendZone): LegendTier => {
  // Arceus: its Elite once the second shield is down, the catch while it's open, else a look at Elite I.
  if (z.id === ARCEUS && wb.value?.second?.phase !== 'fallen') return wb.value?.phase === 'capture' ? 0 : 1;
  if (!zoneCaught(z) && !z.roam) return 0;
  if (z.noElite) return 0;
  const b = best(z.id);
  return (b >= 5 ? CHROMA_TIER : b + 1) as LegendTier;
};

const nameOf = (id: number) => (data.value ? (legendSpecies(data.value, id)?.name ?? `#${id}`) : '');
const zoneLabel = (z: LegendZone) => nameOf(z.id);
/** Old links put the World Boss (Arceus) in the Boss dropdown under this id: it has its own tab now. */
const OLD_WB = -493;
/** The boss list of a tab: legend zones on Legend bosses, the Legendary Mega Raid's bosses on Mega Raid. */
const inTab = (z: LegendZone, t = tab.value) => (t === 'mega') === !!z.mega;
/** Mega raid bosses offered together on a Tuesday: you choose one of them in the game. */
const raidGroup = (z: LegendZone) => MEGA_RAID_GROUPS.findIndex((g) => g.includes(z.base ?? 0));
const raidName = (z: LegendZone) => (MEGA_RAID_GROUPS[raidGroup(z)] ?? [z.base ?? z.id]).map(nameOf).join(' / ') + ' week';
const raidPick = computed(() => megaRaidPick(save.value));
const zoneOptions = computed<PixelOption<number>[]>(() =>
  (L.value?.zones ?? [])
    .filter((z) => inTab(z))
    .sort((a, b) =>
      a.mega ? raidGroup(a) - raidGroup(b) : REGIONS.findIndex((r) => r.key === a.region) - REGIONS.findIndex((r) => r.key === b.region),
    )
    .map((z) => {
      const t = nextTier(z);
      const state = z.noElite
        ? ''
        : !zoneCaught(z) && !z.roam
          ? ' · to catch'
          : t === CHROMA_TIER
            ? ` · ✦ ${chromaLabel(z)}`
            : ` · Elite ${roman(best(z.id)) || '–'}/V`;
      return {
        value: z.id,
        label: `${zoneLabel(z)}${state}${z.id === raidPick.value ? ' · your pick' : ''}`,
        group: z.mega ? raidName(z) : REGIONS.find((r) => r.key === z.region)?.name,
        img: spriteUrl(z.id),
      };
    }),
);
const zone = computed(() => (onArceus.value ? L.value?.arceus?.zone : L.value?.zones.find((z) => z.id === zoneId.value)) ?? null);
// A link to a Mega raid boss opens its tab.
let linked = false;
// Default: the tab's first boss with a step left (for the Mega raid, one whose base species you own), else its first.
watch(
  [L, save, tab],
  () => {
    const zs = L.value?.zones ?? [];
    if (zoneId.value === OLD_WB) tab.value = 'arceus';
    const cur = zs.find((z) => z.id === zoneId.value);
    if (!linked && cur) {
      linked = true;
      if (cur.mega && tab.value === 'bosses') tab.value = 'mega';
    }
    if (tab.value === 'arceus' || (cur && inTab(cur))) return;
    const mine = zs.filter((z) => inTab(z));
    const chosen = tab.value === 'mega' ? mine.find((z) => z.id === raidPick.value) : undefined;
    const left = (z: LegendZone) =>
      z.mega ? !!z.base && ownedIds.value.has(z.base) && nextTier(z) !== CHROMA_TIER : !z.noElite && caught(z.id) && best(z.id) < 5;
    zoneId.value = (chosen ?? mine.find(left) ?? mine[0])?.id ?? 0;
    tierPick.value = -1;
    formPick.value = 0;
  },
  { immediate: true },
);
const changeZone = (id: number) => {
  zoneId.value = id;
  tierPick.value = -1;
  formPick.value = 0;
};

const tier = computed<LegendTier>(() => {
  const z = zone.value;
  if (!z) return 0;
  const t = tierPick.value >= 0 ? tierPick.value : nextTier(z);
  if (z.roam && t === 0) return 1;
  if (z.noElite) return 0;
  return Math.min(CHROMA_TIER, Math.max(0, t)) as LegendTier;
});
/** The tier the fight runs at: a Mega raid's capture step is an Elite I fight (`x === 7 → 1`), then a Ball. */
const simTier = computed<LegendTier>(() => (zone.value?.mega && tier.value === 0 ? 1 : tier.value));
const tiers = computed(() => {
  const z = zone.value;
  if (!z) return [];
  const out: { t: LegendTier; label: string; state: 'done' | 'next' | 'later' | 'off'; title: string }[] = [];
  const b = best(z.id);
  const got = zoneCaught(z);
  if (!z.roam)
    out.push({
      t: 0,
      label: tierName(0),
      state: got ? 'done' : 'next',
      title: got ? 'Caught: the catch fight is over' : z.mega ? 'Win an Elite I fight, then 1% per Ball' : 'Catch fight',
    });
  if (!z.noElite) {
    for (let t = 1; t <= 5; t++)
      out.push({
        t: t as LegendTier,
        label: `Elite ${roman(t)}`,
        state: t <= b ? 'done' : t === b + 1 && got ? 'next' : 'later',
        title:
          t <= b
            ? z.id === ARCEUS
              ? 'Beaten this raid'
              : 'Beaten since the v0.6 rework'
            : t === b + 1
              ? 'Your next tier'
              : 'Beat the tiers before it first',
      });
    const cx = chromaStage(z, foe.value);
    out.push({
      t: CHROMA_TIER,
      label: 'Elite ✦',
      state: cx === 'caught' ? 'done' : b >= 5 ? 'next' : 'later',
      title: z.mega ? 'The shiny boss after Elite V: win, then 1% per Ball' : 'The shiny boss, after Elite V',
    });
  }
  return out;
});
const tierOptions = computed<PixelOption<number>[]>(() =>
  tiers.value.map((t) => ({ value: t.t, label: `${t.label}${t.state === 'done' ? ' ✓' : t.state === 'next' ? ' · next' : ''}` })),
);

// ---- The boss ----
const foe = computed(() => {
  const z = zone.value;
  if (!z) return 0;
  return z.forms?.includes(formPick.value) ? formPick.value : (weekForm.value ?? z.id);
});
/**
 * The form a rotating zone (Deoxys) runs this week: the Elite rotation once every form is caught, else the one the game
 * picked when you opened the zone (undefined until then).
 */
const weekForm = computed(() => {
  const z = zone.value;
  if (!z?.forms) return undefined;
  if (z.forms.every(caught)) return eliteForm(z);
  const pick = (save.value as { aurora?: { id?: number; week?: string } } | null)?.aurora;
  return pick?.week === towerWeek() ? pick.id : undefined;
});
const formOptions = computed<PixelOption<number>[]>(() => {
  const z = zone.value;
  if (!z?.forms) return [];
  const label = (id: number) => `${nameOf(id)}${chromaStage(z, id) === 'caught' ? ' ✦' : ''}`;
  const week = weekForm.value;
  return [
    week ? { value: 0, label: `This week: ${label(week)}`, img: spriteUrl(week) } : { value: 0, label: 'This week’s (pick)' },
    ...z.forms.map((id) => ({ value: id, label: label(id), img: spriteUrl(id) })),
  ];
});
const bossSp = computed(() => (data.value ? legendSpecies(data.value, foe.value) : undefined));
const knobs = computed(() => (data.value && zone.value ? legendKnobs(data.value, zone.value, foe.value, simTier.value, hpx.value) : null));
const fixed = computed(() => (zone.value ? fixedWeather(zone.value) : null));
const weather = computed(() => (fixed.value !== undefined ? fixed.value : weatherPick.value || null));
const weatherOptions = computed<PixelOption<string>[]>(() => [
  { value: '', label: 'No weather' },
  ...Object.keys(data.value?.rules.raid?.weatherDamage ?? {}).map((k) => ({ value: k, label: weatherName(k) })),
]);
const nightFixed = computed(() => (zone.value?.when ? zone.value.when === 'night' : zone.value?.moon ? true : null));
const nowNight = () => {
  const h = new Date().getHours();
  return h >= 20 || h < 8;
};
const night = computed(() => nightFixed.value ?? (timePick.value === 'auto' ? nowNight() : timePick.value === 'night'));
const weatherName = (k: string) => data.value?.hunt?.weathers[k]?.name ?? cap(k);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const moveName = (k?: string) => (k ? (data.value?.moves[k]?.name ?? k) : '');
const regionColor = computed(() => badgeBg(REGIONS.find((r) => r.key === zone.value?.region)?.color));

/**
 * Reward for the tier picked (`eliteReward`, `eliteGem`): legendary gem of the first type, the second type at III, a
 * frame at V. A Mega raid (`MEGA_RAID.REWARDS`) pays Supreme gems, its second type at III and V.
 */
const reward = computed(() => {
  const z = zone.value,
    sp = bossSp.value,
    t = tier.value;
  if (!z || !sp || !L.value) return null;
  const ball =
    pity.value && z.mega && (!t || t === CHROMA_TIER)
      ? `${pct1(pity.value.odds)} per Ball`
      : `${Math.round(L.value.ELITE.CHROMA_CATCH * 100)}% per Ball`;
  if (z.id === ARCEUS) {
    if (!t) return { text: `Catch Arceus: ${ball}`, icon: '' };
    if (t === CHROMA_TIER) return { text: `Catch the shiny: ${ball}, one per raid`, icon: '' };
    return { text: t < 5 ? 'One Supreme gem: you choose among the three types' : 'Opens the shiny Arceus', icon: '' };
  }
  if (!t) return z.mega ? { text: `Catch ${sp.name}: ${ball}, one Ball per win`, icon: '' } : null;
  if (t === CHROMA_TIER)
    return {
      text: `Catch the shiny: ${ball}, one per ${z.forms ? 'form' : 'legend'}${chromaStage(z, foe.value) === 'caught' ? ' (already caught)' : ''}`,
      icon: '',
    };
  const kind = (z.mega ? L.value.MEGA_RAID?.REWARDS : L.value.ELITE.REWARDS)?.[t] ?? '';
  const paid = !!elite.value[z.id]?.got?.[t];
  if (kind === 'gem') {
    const type = ((t === 3 || (t === 5 && z.mega)) && sp.types[1]) || sp.types[0];
    return { text: `${cap(type)} ${z.mega ? 'Supreme' : 'legendary'} gem${paid ? ' (already paid)' : ''}`, icon: itemUrl(`gem-${type}`) };
  }
  return { text: `${cap(kind)}${paid ? ' (already paid)' : ''}`, icon: '' };
});

/**
 * The catch odds after many Balls (`LEGEND_PITY`, `MEGA_RAID.PITY`): from the 250th, +0.1% per Ball. For a legendary's own
 * catch and both catches of a Mega raid; no Elite ✦ of a legend zone, no Arceus.
 */
const pity = computed(() => {
  const z = zone.value,
    l = L.value,
    t = tier.value;
  const rule = z?.mega ? l?.MEGA_RAID?.PITY : l?.LEGEND_PITY;
  if (!z || !l || !rule || z.id === ARCEUS || (t && !(z.mega && t === CHROMA_TIER))) return null;
  const e = elite.value[z.id];
  const tries = (z.mega ? (t ? e?.cx?.tries : e?.mc?.tries) : save.value?.legTries?.[foe.value]) ?? 0;
  const bonus = Math.max(0, tries - rule.FROM + 1) * rule.STEP;
  const done = z.mega ? (t ? chromaStage(z, z.id) === 'caught' : megaCaught(z.id)) : caught(foe.value);
  return { tries, bonus, from: rule.FROM, step: rule.STEP, done, odds: Math.min(1, l.ELITE.CHROMA_CATCH + bonus) };
});
const pct1 = (x: number) => `${+(x * 100).toFixed(1)}%`;

// ---- Teams ----
/** Who can join: everyone free, but never Arceus against itself. */
const joinable = computed(() => (onArceus.value ? free.value.filter((x) => baseSpeciesId(x.mon.id) !== ARCEUS) : free.value));
/** Your zone team as the game fields it: in Elite, one per species, the team rules (`teamKey`, `teamApart`), one legendary. */
const currentRaw = computed(() =>
  (save.value?.eventTeams?.[`zone:${zone.value?.id}`] ?? []).map((u) => byUid.value.get(u)).filter((x): x is OwnedMon => !!x),
);
const current = computed(() => {
  const d = data.value;
  if (!simTier.value || !d) return { team: currentRaw.value, dropped: [] as OwnedMon[] };
  const seen = new Set<string>(),
    team: OwnedMon[] = [],
    dropped: OwnedMon[] = [];
  let legends = 0;
  for (const x of currentRaw.value) {
    const k = teamKey(d, x.sp);
    if (seen.has(k) || team.some((t) => teamApart(d, t.sp, x.sp)) || (isLegend(x.sp) && legends >= (L.value?.ELITE.LEGENDS ?? 1)))
      dropped.push(x);
    else {
      seen.add(k);
      if (isLegend(x.sp)) legends++;
      team.push(x);
    }
  }
  return { team, dropped };
});

const setupNow = (zone: number) => ({
  zone,
  foe: foe.value,
  tier: simTier.value,
  weather: weather.value,
  night: night.value,
  trio: trio.value,
  hpx: hpx.value,
});
const res = shallowRef<Extract<SimResponse, { kind: 'legend' }> | null>(null);
// ---- Hand edits: swap suggested members and re-check the win rate, like the Underground bays ----
// A saved Pokémon now busy still shows (from byUid), as it is.
const wiresOf = (uids: string[]) =>
  uids.map((uid) => freeByUid.value.get(uid)?.wire ?? byUid.value.get(uid)?.wire).filter((w): w is WireCandidate => !!w);
const {
  edit,
  edited,
  offSuggestion,
  saved,
  result: check,
  checking,
  error: checkError,
  optimize,
  save: saveTeam,
  setSlot,
  recheck,
} = useTeamEdit(
  () => res.value?.team,
  async (uids) => {
    const d = data.value,
      z = zone.value;
    if (!d || !z || needsTypes.value) return null;
    const r = await simulate(d, { kind: 'legendCheck', team: wiresOf(uids), setup: setupNow(z.id) });
    return r.kind === 'legendCheck' ? r : null;
  },
  () =>
    zone.value ? `legend:${zone.value.id}:${foe.value}:${simTier.value}${trio.value ? `:${[...trio.value].sort().join('+')}` : ''}` : null,
);
const editWires = computed(() => wiresOf(edit.value));
/** What the team shown scores: the check (an edit or a saved team) once it's back, else the suggestion's own estimate. */
const shown = computed(() => (offSuggestion.value ? (check.value?.estimate ?? null) : (res.value?.estimate ?? null)));
/** With a saved team, the team search is skipped (only the saved team is checked); dropping it runs the search again. */
watch(
  () => !!saved.value,
  (has) => {
    if (!has && !res.value) void run();
  },
);
const busy = ref(false);
const error = ref('');
let runId = 0;
async function run() {
  const d = data.value,
    z = zone.value;
  if (!d || !z || !free.value.length || !d.rules.legend) return;
  const id = ++runId;
  if (needsTypes.value) {
    res.value = null;
    busy.value = false;
    return;
  }
  if (saved.value) {
    res.value = null;
    busy.value = false;
    recheck();
    return;
  }
  busy.value = true;
  error.value = '';
  try {
    const r = await simulate(d, {
      kind: 'legend',
      pool: joinable.value.map((x) => x.wire),
      current: current.value.team.map((x) => x.wire),
      setup: setupNow(z.id),
    });
    if (id === runId && r.kind === 'legend') res.value = r;
  } catch (e) {
    if (id === runId) error.value = (e as Error).message;
  } finally {
    if (id === runId) busy.value = false;
  }
}
watch(
  [
    () => zone.value?.id,
    () => trio.value?.join(),
    () => hpx.value?.join(),
    simTier,
    foe,
    weather,
    night,
    () => free.value.length,
    () => current.value.team.length,
    () => pool.value.busy,
    () => pool.value.levelUp,
    () => pool.value.rankUp,
  ],
  run,
  { immediate: true },
);

const pct = (x: number) => `${Math.round(x * 100)}%`;
const inCurrent = computed(() => new Set(current.value.team.map((x) => x.mon.uid)));
/** What a pick is worth: the win rate lost if its best replacement took the slot. */
function marginChip(m: { alt: string | null; win: number; delta: number } | undefined): TeamChip | null {
  const alt = m?.alt ? byUid.value.get(m.alt) : undefined;
  if (!m || !alt) return null;
  const pts = Math.round(m.delta * 100);
  const name = `${alt.mon.shiny ? '✦' : ''}${alt.sp.name}`;
  if (pts >= 5)
    return { label: `+${pts} pts`, tip: `Its best replacement, ${name}, would win ${pts} pts less (${pct(m.win)})`, tone: 'good' };
  if (pts <= -5) return { label: `${name} +${-pts}`, tip: `${name} may win ${-pts} pts more here (${pct(m.win)})`, tone: 'warn' };
  return { label: 'Swappable', tip: `${name} does about as well (${pct(m.win)} wins)`, tone: 'info' };
}
const cards = (team: WireCandidate[], est: LegendEstimate | null, roles: LegendRole[][] | null, tagNew = false, margins?: SimMargin[]) =>
  team
    .map((w, i) => ({ x: byUid.value.get(w.key), i }))
    .filter((y): y is { x: OwnedMon; i: number } => !!y.x)
    .map(({ x, i }) => {
      const mc = marginChip(margins?.[i]);
      return {
        mon: x.mon,
        sp: x.sp,
        line: est ? `${pct(est.dmgShare[i] ?? 0)} dmg · KO ${pct(est.koRate[i] ?? 0)}` : undefined,
        tag: tagNew && !inCurrent.value.has(x.mon.uid) ? 'New' : undefined,
        potential: tagNew ? freeByUid.value.get(x.mon.uid)?.potential : undefined,
        rankUp: tagNew ? freeByUid.value.get(x.mon.uid)?.rankUp : undefined,
        chips: [...(mc ? [mc] : []), ...(roles?.[i] ?? [])],
      };
    });
/** Every Pokémon you could put in a slot, best for this boss first (species grade, then shiny, rank and level). */
const swapOptions = computed<PixelOption<string>[]>(() => {
  const d = data.value,
    z = zone.value;
  const mu =
    d && z
      ? legendMatchup(d, z, foe.value, simTier.value, { weather: weather.value, night: night.value, trio: trio.value, hpx: hpx.value })
      : null;
  if (!d || !mu) return [];
  const grades = speciesGrades(d, mu, 0);
  const g = (x: OwnedMon) => grades.get(x.sp.id)?.grade ?? 0;
  return poolOptions(joinable.value, g, (x) => (g(x) ? `${letter(g(x))} ${Math.round(g(x))}` : ''));
});
/** Slot i's choices: also greys legendaries past the Elite cap. */
const optionsFor = (i: number) =>
  slotOptions(data.value, swapOptions.value, edit.value, i, freeByUid.value, (x, others) =>
    simTier.value && isLegend(x.sp) && others.filter((o) => isLegend(o.sp)).length >= (L.value?.ELITE.LEGENDS ?? 1)
      ? 'legendary cap'
      : null,
  );
const suggested = computed(() =>
  offSuggestion.value
    ? cards(editWires.value, check.value?.estimate ?? null, check.value?.roles ?? null, true)
    : res.value
      ? cards(res.value.team, res.value.estimate, res.value.roles, true, res.value.margins)
      : [],
);
const teamTitle = computed(() => (edited.value ? 'Your edited team' : saved.value ? 'Your saved team' : 'Suggested team'));
const currentCards = computed(() =>
  cards(
    current.value.team.map((x) => x.wire),
    res.value?.current ?? null,
    res.value?.currentRoles ?? null,
  ),
);
/** Why the same boss gets different teams by tier. */
const tierNote = computed(() => {
  const t = simTier.value,
    R = L.value;
  if (!R) return '';
  if (!t) return "Base: the boss grows with your team's levels and ranks (shinies count 1), so shinies keep it weaker.";
  const t5 = Math.min(t, 5);
  return `${zone.value?.mega && !tier.value ? 'Capture (an Elite I fight)' : tierName(t)}: the boss is rank ${t5}; your ranks above ${t5} count ×${R.ELITE.OVER} (a rank V fights as ${(t5 + (5 - t5) * R.ELITE.OVER).toFixed(1)}), statuses land ×${R.ELITE.RESIST[t5] ?? 1} on it and only ${R.ELITE.LEGENDS} legendary may join. So each tier favours different picks.`;
});
const keysOf = (t: WireCandidate[]) =>
  t
    .map((w) => w.key)
    .sort()
    .join();
/** The search keeps your current team when nothing beats it. */
const sameAsCurrent = computed(() => !!res.value && keysOf(res.value.team) === keysOf(current.value.team.map((x) => x.wire)));
const sameAsPaper = computed(
  () =>
    !!res.value &&
    res.value.team
      .map((w) => w.key)
      .sort()
      .join() ===
      res.value.paper
        .map((w) => w.key)
        .sort()
        .join(),
);

/** The game's "Recommended Pokémon" for this boss, and whether you own one. */
const tips = computed(() => {
  const l = L.value;
  if (!l || !zone.value) return [];
  const ids = trio.value && data.value ? arceusTips(data.value, trio.value) : (l.eliteTips[foe.value] ?? l.eliteTips[zone.value.id] ?? []);
  return ids.map((id) => ({ id, name: nameOf(id), owned: ownedIds.value.has(id) }));
});
/** Our own picks: every species' ranking grade (Lv100, rank 0) in this fight (tier, weather, night). */
const PICKS = 15;
const picksOwned = ref(false);
const picks = computed(() => {
  const d = data.value,
    z = zone.value;
  const mu =
    d && z
      ? legendMatchup(d, z, foe.value, simTier.value, { weather: weather.value, night: night.value, trio: trio.value, hpx: hpx.value })
      : null;
  if (!d || !mu) return [];
  const dex = new Map(allSpecies(d).map((s) => [s.id, s]));
  return [...speciesGrades(d, mu, 0)]
    .filter(([id]) => {
      const sp = dex.get(id);
      if (onArceus.value && baseSpeciesId(id) === ARCEUS) return false;
      if (picksOwned.value && !ownedIds.value.has(id)) return false;
      return (picksMega.value || !sp?.mega) && (picksLegend.value || !sp || !isLegend(sp));
    })
    .sort((a, b) => b[1].grade - a[1].grade)
    .slice(0, PICKS)
    .map(([id, g]) => ({
      id,
      name: dex.get(id)?.name ?? nameOf(id),
      grade: Math.round(g.grade),
      move: moveName(g.bestMove ?? ''),
      owned: ownedIds.value.has(id),
    }));
});
// ---- Detail card ----
const bonus = useShinyBonus(data);
const opened = ref<{ species: Species; mon: SaveMon | null; shiny: boolean } | null>(null);
/** Your best one of a species (shiny, then rank, then level), if any. */
const bestOwned = (id: number) =>
  [...byUid.value.values()]
    .filter((x) => x.mon.id === id)
    .sort((a, b) => +!!b.mon.shiny - +!!a.mon.shiny || (b.mon.rank ?? 0) - (a.mon.rank ?? 0) || b.mon.level - a.mon.level)[0];
function openUid(uid: string) {
  const x = byUid.value.get(uid);
  if (x) opened.value = { species: x.sp, mon: x.mon, shiny: !!x.mon.shiny };
}
/** From the card's family row: same normal/shiny mode (your copy of that variant, when you have one); else your best. */
function openSpecies(id: number, shiny?: boolean) {
  // Megas (from the family row) aren't legend forms: look them up among every form.
  const sp = data.value && (legendSpecies(data.value, id) ?? allSpecies(data.value).find((s) => s.id === id));
  if (!sp) return;
  const mon = shiny == null ? bestOwned(id)?.mon : [...byUid.value.values()].find((x) => x.mon.id === id && !!x.mon.shiny === shiny)?.mon;
  opened.value = { species: sp, mon: mon ?? null, shiny: shiny ?? !!mon?.shiny };
}
const tierName = (t: LegendTier) =>
  t === 0 ? (zone.value?.mega ? 'Capture' : 'Base') : t === CHROMA_TIER ? 'Elite ✦' : `Elite ${roman(t)}`;
/** A Mega raid boss: Tuesdays only, your choice among the week's, and you need its base species. */
const megaNote = computed(() => {
  const z = zone.value;
  if (!z?.mega) return '';
  const base = z.base ? nameOf(z.base) : '';
  const own = z.base ? ownedIds.value.has(z.base) : true;
  const mates = (L.value?.zones ?? []).filter((x) => x.mega && raidGroup(x) === raidGroup(z));
  const choice =
    mates.length > 1
      ? ` On its week you choose between ${mates.map((x) => nameOf(x.id)).join(', ')}: all are open all day, each with its own progress.`
      : ' It has its week alone.';
  return `Legendary Mega Raid: Tuesdays only (Paris time), after the Kalos League.${choice}${base ? ` Needs ${base} in your box${save.value ? (own ? ' ✔' : ' ✘') : ''}.` : ''} Steps: catch it (win an Elite I fight, then 1% per Ball), Elite I–V, then its shiny.`;
});
</script>

<template>
  <PageTabs
    :model-value="tab"
    title="Legendary Bosses"
    icon="🐉"
    aside="legend zones, Elite, the Legendary Mega Raid and the World Boss: the best team from your box"
    :tabs="[
      { key: 'bosses', label: 'Legend bosses' },
      { key: 'mega', label: 'Mega Raid' },
      { key: 'arceus', label: 'Arceus' },
    ]"
    @update:model-value="changeTab"
  >
    <template v-if="tab === 'arceus'">
      <p class="muted note how">
        <b>How to get Arceus:</b> only from the weekly World Boss, once the Sinnoh League is won. Each edition starts Friday 18:00 (Paris
        time): help break its shield (up to {{ data?.rules.worldBoss?.shieldDays ?? 3 }} days), then try to catch it for
        {{ data?.rules.worldBoss?.captureH ?? 24 }} h at {{ Math.round((data?.rules.worldBoss?.catch ?? 0.01) * 100) }}% per Ball. Its other
        forms need a plate from the Underground, given to a Normal Arceus.
      </p>
      <p class="muted note how">
        <b>After the first catch</b>, a second shield appears: 3 bars of different types, 3 attacks a day with different Pokémon, ×1.5
        damage for a type that is super effective on the current bar. You need to have caught Arceus, and Arceus can't attack it. If it
        falls in time, the raid lasts 24 h more and the <b>Arceus Elite</b> opens: five tiers, a Supreme Gem from each of the first four,
        then the shiny Arceus at 1% per Ball after tier V.
      </p>
      <WorldBossPanel @open="openUid" />
      <template v-if="zone">
        <h4>Arceus fights</h4>
        <div class="opts">
          <PixelSelect
            class="tier-pick"
            :model-value="tier"
            :options="tierOptions"
            big
            aria-label="Fight"
            @update:model-value="(t: number) => (tierPick = t)"
          />
          <template v-if="simTier">
            <PixelSelect
              v-for="(t, i) in trioTypes"
              :key="i"
              :model-value="t"
              :options="typeOptions(i)"
              :disabled="i < knownTypes.length"
              searchable
              big
              :aria-label="`Type ${i + 1} of this raid`"
              @update:model-value="(v: string) => setType(i, v)"
            />
          </template>
        </div>
        <p class="muted note">
          <template v-if="simTier"
            >Arceus takes the raid's three types one after the other, in a random order, so the team has to hold against all three. The
            types are the second shield's: {{ knownTypes.length === 3 ? 'read from your game' : 'pick them as they show in the game' }}. An
            estimate: the game can change this fight's HP and damage each week.</template
          >
          <template v-else>The weekly catch fight, open while the raid runs: win, then throw your Ball.</template>
        </p>
        <p v-if="needsTypes" class="muted">Pick this raid's three types to get a team.</p>
      </template>
    </template>
    <template v-if="tab !== 'arceus' || (zone && !needsTypes)">
      <div v-if="tab !== 'arceus'" class="opts pickers" :class="{ three: formOptions.length }">
        <PixelSelect
          class="boss-pick"
          :model-value="zoneId"
          :options="zoneOptions"
          searchable
          big
          aria-label="Boss"
          @update:model-value="changeZone"
        />
        <PixelSelect v-if="formOptions.length" v-model="formPick" class="form-pick" :options="formOptions" big aria-label="Form" />
        <PixelSelect
          v-if="tierOptions.length > 1"
          class="tier-pick"
          :model-value="tier"
          :options="tierOptions"
          align="right"
          big
          aria-label="Tier"
          @update:model-value="(t: number) => (tierPick = t)"
        />
      </div>
      <p v-if="megaNote" class="muted note how">{{ megaNote }}</p>

      <div v-if="zone && bossSp" class="hero" :style="{ '--c': regionColor }">
        <img
          :src="artUrl(foe, tier === CHROMA_TIER)"
          alt=""
          class="art"
          @error="($event.target as HTMLImageElement).src = spriteUrl(foe, tier === CHROMA_TIER)"
        />
        <div class="info">
          <small class="muted">{{ zone.name }} · {{ tierName(tier) }}</small>
          <b class="nm"><span v-if="tier === CHROMA_TIER" class="gold">✦</span>{{ bossSp.name }}</b>
          <span class="chips"><TypeChip v-for="t in trio ? trioTypes : bossSp.types" :key="t" :type="t" /></span>
          <small class="muted"
            >Lv{{ simTier ? 100 : zone.level }}{{ simTier ? ` · rank ${Math.min(simTier, 5)}` : '' }} · HP ×{{ knobs?.hp.toFixed(2) }} ·
            damage ×{{ knobs?.power.toFixed(2) }}<template v-if="!simTier"> (× your team's aura)</template></small
          >
          <small class="muted"
            >Rage move: {{ zone.burst ? moveName(zone.burst) : 'its best move on the whole team'
            }}<template v-if="zone.counter"> · counter {{ moveName(zone.counter) }}</template></small
          >
        </div>
        <div class="env">
          <span v-if="fixed !== undefined" class="muted">Weather: {{ fixed ? weatherName(fixed) : 'none' }} (fixed)</span>
          <span v-else class="opt">Weather <PixelSelect v-model="weatherPick" :options="weatherOptions" /></span>
          <span v-if="nightFixed !== null" class="muted"
            >{{ nightFixed ? 'Night only' : 'Day only' }}{{ zone.moon ? ` (${zone.moon} moon)` : '' }}</span
          >
          <span v-else class="seg"
            ><button
              v-for="o in ['auto', 'day', 'night'] as const"
              :key="o"
              class="btn"
              :class="{ on: timePick === o }"
              @click="timePick = o"
            >
              {{ o === 'auto' ? `Now (${nowNight() ? 'night' : 'day'})` : cap(o) }}
            </button></span
          >
          <span v-if="reward" class="reward"><img v-if="reward.icon" :src="reward.icon" alt="" />{{ reward.text }}</span>
          <small v-if="pity && save && !pity.done" :class="pity.bonus ? 'good' : 'muted'"
            >Balls thrown: {{ pity.tries }} ·
            {{
              pity.bonus
                ? `+${pct1(pity.bonus)} catch odds now, +${pct1(pity.step)} per Ball`
                : `+${pct1(pity.step)} per Ball from the ${pity.from}th`
            }}</small
          >
        </div>
      </div>

      <p class="muted note">
        The game's fight, ported: your 6 on the field at once against the boss, by Speed. Each of your hits fills its rage gauge; it
        counters one Pokémon at ×{{ L?.LEGEND_ZONE.COUNTER }} and, at {{ L?.LEGEND_ZONE.RAGE }}, hits everyone with its rage move. In Elite,
        ranks above the tier count ×{{ L?.ELITE.OVER }} and only {{ L?.ELITE.LEGENDS }} legendary may join. In Base fights the boss grows
        with your team's level and ranks (shinies don't count). Simulated with our own random numbers; the search tries your best Pokémon
        against this boss one by one, builds several teams from them, then swaps one or two members while that wins more often. In Base
        fights, a shiny and a normal of the same species can team up. Pokémon in the Underground, Day Care or a trade can't join (tick
        Include busy to plan with them anyway).
      </p>
      <div class="pool-opts"><PoolOptions /></div>

      <p v-if="!save" class="muted">Load your save to get a team.</p>
      <p v-else-if="busy && !res" class="muted">Simulating…</p>
      <p v-if="error || checkError" class="bad">{{ error || checkError }}</p>

      <template v-if="res || saved">
        <div class="tiles">
          <div class="tile">
            <small class="muted">{{ teamTitle }}</small>
            <template v-if="shown">
              <b :class="shown.win >= 0.5 ? 'good' : shown.win > 0 ? '' : 'bad'">{{ pct(shown.win) }} wins</b>
              <small class="muted">boss left with {{ pct(shown.bossLeft) }} HP on average · {{ shown.rounds.toFixed(0) }} rounds</small>
              <small v-if="offSuggestion && res" class="muted"
                >{{ shown.win - res.estimate.win >= 0 ? '+' : '' }}{{ Math.round((shown.win - res.estimate.win) * 100) }} pts vs the
                suggestion ({{ pct(res.estimate.win) }})</small
              >
            </template>
            <b v-else class="muted">Simulating…</b>
            <small v-if="sameAsCurrent && !edited" class="good">Your current team: nothing we tried beats it</small>
          </div>
          <div v-if="res" class="tile">
            <small class="muted">Your current team</small>
            <b v-if="res.current">{{ pct(res.current.win) }} wins</b>
            <b v-else class="muted">none set</b>
            <small v-if="res.current" class="muted"
              >boss left with {{ pct(res.current.bossLeft) }} HP · {{ res.estimate.win - res.current.win >= 0 ? '+' : ''
              }}{{ Math.round((res.estimate.win - res.current.win) * 100) }} pts with the suggestion</small
            >
          </div>
          <div v-if="res" class="tile">
            <small class="muted">Best on paper (no fights)</small>
            <b>{{ pct(res.paperEstimate.win) }} wins</b>
            <small class="muted">{{
              sameAsPaper ? 'Same team as the suggestion' : `boss left with ${pct(res.paperEstimate.bossLeft)} HP`
            }}</small>
          </div>
        </div>
        <p v-if="res && res.estimate.win === 0 && !offSuggestion" class="muted note">
          No team from your box wins this in our model. Ranks above the tier barely help in Elite: levels, type matchups and status moves
          matter more.
        </p>
        <div class="teamhead">
          <h4>{{ teamTitle }} <span v-if="busy || checking" class="muted">· updating…</span></h4>
          <span class="teambtns">
            <button
              class="btn"
              :disabled="!edit.length || (!!saved && !edited)"
              title="Show this team next time for this boss and tier, instead of searching"
              @click="saveTeam"
            >
              💾 Save team
            </button>
            <button class="btn" :disabled="!edited && !saved" title="Back to the suggested team (drops a saved one)" @click="optimize">
              ⚡ Optimize
            </button>
          </span>
        </div>
        <p class="muted note">
          {{ tierNote }} Chips say why each pick is there (hover for details); <b>+N pts</b> is the win rate lost if its best replacement
          took the slot, <b>Swappable</b> means a rival does about as well. Pick another Pokémon under any card to test it;
          <b>💾 Save team</b> shows it next time for this boss and tier (no search), <b>⚡ Optimize</b> goes back to the suggestion.
        </p>
        <TeamGrid :members="suggested" clickable @open="openUid">
          <template #below="{ index }">
            <PixelSelect
              :model-value="edit[index]"
              :options="optionsFor(index)"
              searchable
              big
              @update:model-value="(v: string) => setSlot(index, v)"
            />
          </template>
        </TeamGrid>
        <template v-if="current.team.length || current.dropped.length">
          <h4>Your current team <small class="muted">(set in the game)</small></h4>
          <TeamGrid :members="currentCards" clickable @open="openUid" />
          <p v-if="current.dropped.length" class="muted note">
            Left out in Elite (one per species, one Mega, one Arceus or Kyurem, {{ L?.ELITE.LEGENDS }} legendary):
            {{ current.dropped.map((x) => x.sp.name).join(', ') }}.
          </p>
        </template>
      </template>

      <div v-if="tips.length || picks.length" class="lists">
        <div v-if="tips.length">
          <h4>The game's recommended Pokémon <small class="muted">(species only)</small></h4>
          <div class="tips">
            <button
              v-for="t in tips"
              :key="t.id"
              type="button"
              class="tipmon"
              :class="{ off: !t.owned }"
              :title="t.owned ? 'You own one: open its details' : 'Not in your box: open its details'"
              @click="openSpecies(t.id)"
            >
              <img :src="spriteUrl(t.id)" alt="" loading="lazy" />{{ t.name }}
            </button>
          </div>
        </div>
        <div>
          <h4>Our picks <small class="muted">(ranking grade vs this boss)</small></h4>
          <div class="pick-opts">
            <span v-if="save" class="seg mini"
              ><button class="btn" :class="{ on: !picksOwned }" @click="picksOwned = false">All</button
              ><button class="btn" :class="{ on: picksOwned }" @click="picksOwned = true">Owned</button></span
            >
            <CheckBox v-model="picksMega" title="Megas and Primals: a team holds one">Include Mega</CheckBox>
            <CheckBox v-model="picksLegend" title="Legendaries and mythicals, their Megas too: an Elite team holds one"
              >Include Legendary</CheckBox
            >
          </div>
          <div class="tips">
            <button
              v-for="p in picks"
              :key="p.id"
              type="button"
              class="tipmon"
              :class="{ off: !p.owned }"
              :title="`${p.move ? `Uses ${p.move}. ` : ''}${p.owned ? 'You own one' : 'Not in your box'}: open its details`"
              @click="openSpecies(p.id)"
            >
              <img :src="spriteUrl(p.id)" alt="" loading="lazy" />{{ p.name }} <small class="grade">{{ p.grade }}</small>
            </button>
          </div>
          <p class="muted note">
            Species grade at Lv100, rank 0 (100 = the median fully evolved Pokémon) in this fight: its expected damage on the boss (the
            boss's real Defense and Sp. Def, the weather and night) × how long it lasts under the boss's hits, counters and rage move, plus
            burn and poison. Ignores the one-legendary rule and your ranks.
          </p>
        </div>
      </div>
    </template>
    <ArceusForms v-if="tab === 'arceus'" />
  </PageTabs>
  <PokemonDetail
    v-if="opened && data"
    :species="opened.species"
    :shiny="opened.shiny"
    :mine="opened.mon"
    :bonus="bonus"
    matchup-key="overall"
    @open="openSpecies"
    @close="opened = null"
  />
</template>

<style scoped>
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
  align-items: center;
  margin: 4px 0 10px;
}
.opt {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
/* Boss and tier on one line, even on a phone: the boss name gives way first. */
.pickers {
  flex-wrap: nowrap;
  gap: 8px;
}
.boss-pick {
  flex: 0 1 340px;
}
.tier-pick {
  flex: 0 1 auto;
  min-width: 120px;
}
.form-pick {
  flex: 0 1 340px;
}
/* With a form picker too, a phone has no room for one line: the boss takes the first. */
@media (max-width: 640px) {
  .pickers.three {
    flex-wrap: wrap;
  }
  .three .boss-pick {
    flex-basis: 100%;
  }
  .three .form-pick {
    flex: 1 1 0;
    min-width: 0;
  }
}
.how {
  margin: 10px 0;
}
.lists {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr));
  gap: 0 24px;
}
.grade {
  color: var(--muted);
}
.pick-opts {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-bottom: 10px;
  color: var(--muted);
  font-size: var(--fs-sm);
}
.seg.mini .btn {
  padding: 2px 8px;
  font-size: var(--fs-caption);
}
.hero {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  padding: 10px 14px;
  border-radius: var(--r-md);
  background: linear-gradient(90deg, color-mix(in srgb, var(--c) 22%, transparent), transparent 70%);
}
.hero .art {
  width: 120px;
  height: 120px;
  object-fit: contain;
  image-rendering: pixelated;
}
.info,
.env {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.env {
  margin-left: auto;
  align-items: flex-start;
}
.nm {
  font-size: 26px;
}
.chips {
  display: flex;
  gap: 4px;
}
.reward {
  display: flex;
  align-items: center;
  gap: 6px;
}
.reward img {
  width: 24px;
  height: 24px;
  image-rendering: pixelated;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.3;
}
.pool-opts {
  margin: 6px 0 10px;
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(220px, 100%), 1fr));
  gap: 10px;
  margin: 10px 0 4px;
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  background: var(--panel-2);
}
.tile b {
  font-weight: 400;
  font-size: var(--fs-title-sm);
}
.teamhead {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 16px 0 8px;
}
.teamhead h4 {
  margin: 0;
}
.teambtns {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
h4 {
  margin: 16px 0 8px;
  font-weight: 400;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
}
.tips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 12px;
}
.tipmon {
  display: flex;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
  align-items: center;
  gap: 4px;
}
.tipmon img {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.tipmon:hover {
  color: var(--yellow);
}
.tipmon.off {
  opacity: 0.45;
}
.good {
  color: var(--green);
}
.bad {
  color: #ff7a7a;
}
</style>
