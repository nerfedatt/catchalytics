<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  REGIONS,
  allMons,
  baseSpeciesId,
  legendMegaRows,
  megaStoneRows,
  moonIndex,
  MOON_DAYS,
  nightsUntilMoon,
  raidWindows,
  seasonAt,
  skyContext,
  slotOf,
  type MegaRaid,
  type StoneKind,
  type StoneRow,
  type StoneSource,
  type StoneState,
} from '@pokecatch/core';
import MonPic from '../components/MonPic.vue';
import PageTabs from '../components/PageTabs.vue';
import TypeChip from '../components/TypeChip.vue';
import { artUrl, itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { alertsOn, toggleAlerts } from '../composables/alerts.ts';
import { qEnum, qStr, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const TABS = ['raids', 'stones'] as const;
const tab = ref<(typeof TABS)[number]>('raids');
/** The selected stone (Mega Stones tab). */
const stone = ref('');
useQueryState({ tab: qEnum(tab, 'raids', TABS), stone: qStr(stone, '') });

// The clock ticks each minute: timings and alerts follow it.
const now = ref(Date.now());
let timer = 0;
onMounted(() => (timer = window.setInterval(() => (now.value = Date.now()), 60_000)));
onBeforeUnmount(() => clearInterval(timer));
const hour = computed(() => slotOf(now.value));

const byId = computed(() => (data.value ? speciesById(data.value) : new Map()));
const nameOf = (id: number) => byId.value.get(id)?.name ?? `#${id}`;
const sky = computed(() => (data.value && save.value ? skyContext(data.value, save.value) : null));

// ---- Clock strip ----
const timeOf = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayTimeOf = (t: number) => {
  const d = new Date(t);
  const same = d.toDateString() === new Date(now.value).toDateString();
  return same ? timeOf(t) : `${d.toLocaleDateString([], { weekday: 'short' })} ${timeOf(t)}`;
};
const inHours = (t: number) => {
  const m = Math.max(0, Math.round((t - now.value) / 60_000));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60}` : ''}`;
};
const night = computed(() => {
  const h = new Date(now.value).getHours();
  return h >= 20 || h < 8;
});
const season = computed(() => data.value?.hunt?.seasons.find((s) => s.key === seasonAt(now.value)));
const moon = computed(() => {
  const i = moonIndex(now.value);
  if (MOON_DAYS.full.includes(i)) return '🌕 Full moon tonight';
  if (MOON_DAYS.new.includes(i)) return '🌑 New moon tonight';
  const f = nightsUntilMoon('full', now.value);
  const n = nightsUntilMoon('new', now.value);
  return f < n ? `🌕 Full moon in ${f} night${f > 1 ? 's' : ''}` : `🌑 New moon in ${n} night${n > 1 ? 's' : ''}`;
});

const condLabel = (k: string) => {
  const w = data.value?.hunt?.weathers[k];
  if (w) return `${w.icon} ${w.name}`;
  const s = data.value?.hunt?.seasons.find((x) => x.key === k);
  if (s) return `${s.icon} ${s.name}`;
  return { night: '🌙 Night', day: '☀️ Day', morning: '🌅 Morning', full: '🌕 Full moon', new: '🌑 New moon' }[k] ?? k;
};

// ---- Mega raids ----
const mega = computed(() => save.value?.mega ?? {});
const hasStone = (key: string, shiny: boolean) => {
  const v = (shiny ? mega.value.s : mega.value.g)?.[key];
  return !!v && v[0] + v[1] > 0;
};
const raids = computed(() => {
  void hour.value;
  const hunt = data.value?.hunt;
  if (!hunt) return [];
  const wins = raidWindows(hunt, now.value);
  return (
    hunt.megaRaids
      .map((r) => ({
        raid: r,
        chapterName: hunt.chapters[r.chapter]?.name ?? '',
        reached: r.chapter <= (save.value?.adv?.unlocked ?? -1),
        normal: hasStone(r.key, false),
        shiny: hasStone(r.key, true),
        windows: wins.filter((w) => w.raid.key === r.key),
      }))
      // Raids on now first.
      .sort((a, b) => Number(b.windows.some((w) => w.now)) - Number(a.windows.some((w) => w.now)))
  );
});
const stoneName = (key: string) => data.value?.itemNames[key] ?? key;
const weatherOf = (r: MegaRaid) => (r.when ? condLabel(r.when) : 'Any weather');
/** Still worth fighting: a stone you don't have yet (the shiny one only from a shiny raid, ~0.3% a win). */
const wanted = (x: (typeof raids.value)[number]) => !x.shiny || (!x.raid.shiny && !x.normal);
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;

// ---- Mega Stones ----
const stones = computed(() => {
  void hour.value;
  return data.value?.hunt && save.value ? megaStoneRows(data.value, save.value, now.value) : [];
});
const TIMED = new Set<StoneKind>(['raid', 'drop', 'spot']);
/** A raid, drop or team spot is on now for a stone you still lack a variant of. */
const liveNow = (s: StoneRow) => !(s.owned.normal && s.owned.shiny) && s.sources.some((x) => TIMED.has(x.kind) && x.live);
const nowCount = computed(() => stones.value.filter(liveNow).length);
const shinyStone = ref(false);
const legends = computed(() => (data.value && save.value ? legendMegaRows(data.value, save.value) : []));
/** Legendary Megas are selected as "L:<form id>". */
const selLeg = computed(() => (stone.value.startsWith('L:') ? (legends.value.find((l) => `L:${l.id}` === stone.value) ?? null) : null));
const selected = computed(() => (selLeg.value ? null : (stones.value.find((s) => s.key === stone.value) ?? stones.value[0] ?? null)));
/** The item's name: the stone list's, else its key title-cased (the orbs and legendary stones have no English name in the data). */
const itemLabel = (k: string) =>
  data.value?.itemNames[k] ??
  k
    .split('-')
    .map((w) => (w.length > 1 ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase()))
    .join(' ');
/** What the detail panel shows: a stone's Mega, or a legendary Mega. */
const card = computed(() => {
  const l = selLeg.value;
  if (l) return { key: `L:${l.id}`, form: l.id, base: l.base, item: l.stone, itemName: l.stone ? itemLabel(l.stone) : '', legend: true };
  const st = selected.value;
  return st ? { key: st.key, form: st.mega ?? st.base, base: st.base, item: st.key, itemName: st.name, legend: false } : null;
});
const megaSp = computed(() => (card.value ? byId.value.get(card.value.form) : undefined));
const artFailed = ref(false);
watch([card, shinyStone], () => (artFailed.value = false));
const variantState = computed<StoneState | null>(() => {
  const l = selLeg.value;
  if (l) {
    const got = shinyStone.value ? l.shiny : l.caught;
    return { state: got ? 'used' : 'find', ready: 0 };
  }
  return selected.value?.state[shinyStone.value ? 'shiny' : 'normal'] ?? null;
});
const legendCaught = computed(() => legends.value.filter((l) => l.caught).length);
const stateText = (st: StoneState) =>
  st.state === 'ready' ? (st.ready > 1 ? `Ready ×${st.ready}` : 'Ready') : st.state === 'used' ? '✓ Used' : 'To find';
/** Your Pokémon that can use it (the base species, any form): normal and shiny. */
const baseOwned = computed(() => {
  const b = card.value?.base;
  const mons = save.value && b != null ? allMons(save.value).filter((x) => baseSpeciesId(x.mon.id) === b) : [];
  return { normal: mons.filter((x) => !x.mon.shiny).length, shiny: mons.filter((x) => x.mon.shiny).length };
});
/** Sources for the variant shown: on-now first; ones that can't give it are dimmed. */
const variantSources = computed(() =>
  (selected.value?.sources ?? [])
    .map((x) => ({ x, fits: !x.gives || x.gives === 'both' || x.gives === (shinyStone.value ? 'shiny' : 'normal') }))
    .sort((a, b) => Number(b.fits) - Number(a.fits) || Number(b.x.live && TIMED.has(b.x.kind)) - Number(a.x.live && TIMED.has(a.x.kind))),
);
const STONE_KIND: Record<StoneKind, string> = {
  raid: '⚔️',
  drop: '🎯',
  spot: '👥',
  rank: '⭐',
  tower: '🗼',
  egg: '🥚',
  nurse: '🍼',
  geode: '💎',
  gift: '🎁',
  casino: '🎰',
};
const GIVES = { both: 'normal or ✨', shiny: '✨ only', normal: 'normal only' } as const;
const stoneTiming = (x: StoneSource) => {
  if (!sky.value?.raidsOpen && x.kind !== 'gift') return 'After the Kalos League';
  if (!TIMED.has(x.kind)) return '';
  if (x.live) return x.until ? `Now · until ${dayTimeOf(x.until)}` : 'Now';
  return x.next ? `${dayTimeOf(x.next)} · in ${inHours(x.next)}` : 'Not in the next 24 h';
};
const regionName = (k: string) => REGIONS.find((r) => r.key === k)?.name ?? k;
const regionColor = (k: string) => REGIONS.find((r) => r.key === k)?.color ?? 'var(--line)';
/** Places grouped by region: each region's tag, then its places with the chapters (badges) they're on. */
const placeGroups = (x: StoneSource) => {
  // region → place → chapter → live now there
  const by = new Map<string, Map<string, Map<string, boolean>>>();
  for (const p of x.places) {
    const reg = p.region ?? (p.chapter != null ? data.value?.hunt?.chapters[p.chapter]?.region : undefined) ?? '';
    const names = by.get(reg) ?? by.set(reg, new Map()).get(reg)!;
    const chs = names.get(p.name) ?? names.set(p.name, new Map()).get(p.name)!;
    if (p.chapterName) chs.set(p.chapterName, !!p.live || !!chs.get(p.chapterName));
    else if (p.live) chs.set('', true);
  }
  return [...by].map(([reg, names]) => {
    const R = REGIONS.find((r) => r.key === reg);
    return {
      region: R?.name ?? reg,
      color: R?.color ?? 'var(--line)',
      places: [...names].map(([name, chs]) => ({
        name,
        live: [...chs.values()].some(Boolean),
        chs: [...chs].filter(([c]) => c).map(([c, live]) => ({ name: c, live })),
      })),
    };
  });
};

// Alerts run on every page (composables/alerts.ts); this page only has the switch.
const alerts = alertsOn;
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Mega Evolution"
    icon="💠"
    color="blue"
    :tabs="[
      { key: 'raids', label: 'Mega raids' },
      { key: 'stones', label: 'Mega Stones' },
    ]"
  >
    <p v-if="!data?.hunt" class="muted">Game data has no spawn tables: run <code>npm run extract</code>.</p>
    <p v-else-if="!save" class="muted">Load your save to see your stones and the raid schedule.</p>
    <template v-else>
      <div class="strip">
        <span class="chip">{{ night ? '🌙 Night' : '☀️ Day' }} · {{ timeOf(now) }}</span>
        <span v-if="season" class="chip">{{ season.icon }} {{ season.name }}</span>
        <span class="chip">{{ moon }}</span>
        <span class="muted small">Weather is the game's own hourly roll, worked out for the next 24 h (what its forecast pill shows).</span>
      </div>

      <template v-if="tab === 'raids'">
        <p v-if="!sky?.raidsOpen" class="warn">
          Mega raids start once you've won the Kalos League. The times below are the schedule they'll follow.
        </p>
        <div class="strip">
          <span class="muted small"
            >Each raid takes over its route for an hour now and then and brings its weather. Each win:
            {{ pct(data.hunt.megaChapter.gem) }} stone drop; {{ pct(data.hunt.megaChapter.shiny) }} of the fights are against a shiny Mega,
            whose drop is the shiny stone (≈{{ pct(data.hunt.megaChapter.gem * data.hunt.megaChapter.shiny) }} a win). A stone you already
            have drops nothing.</span
          >
          <span class="grow" />
          <button class="btn" @click="toggleAlerts">{{ alerts ? '🔔 Alerts on' : '🔕 Alert me' }}</button>
        </div>
        <p v-if="alerts" class="muted small">
          You'll get a notification when a raid for a stone you're missing starts, or a stone drop that needs a weather or time of day
          opens, as long as a tab of this dashboard stays open, on any page (a background tab is fine). The 🔔 bell keeps them all.
        </p>
        <div class="rows">
          <div
            v-for="x in raids"
            :key="x.raid.key"
            class="row raid"
            :class="{ dim: !x.reached || !wanted(x), 'raid-live': x.windows.some((w) => w.now) }"
          >
            <MonPic :id="x.raid.mega" :shiny="!!x.raid.shiny" :item="x.raid.key" :size="56" />
            <div class="who">
              <b>{{ stoneName(x.raid.key) }}</b>
              <small class="muted">{{ nameOf(x.raid.mega) }}</small>
            </div>
            <div class="where">
              <div>
                <b>{{ x.raid.places.join(' / ') }}</b>
                ·
                <span class="region-chip tight" :style="{ '--c': regionColor(x.raid.region) }">{{ regionName(x.raid.region) }}</span>
                <span class="muted"> {{ x.chapterName }}</span>
                <span class="cond">{{ weatherOf(x.raid) }}</span>
                <span v-if="x.raid.trainer" class="cond">vs {{ x.raid.trainer }}</span>
                <span v-if="x.raid.shiny" class="cond gold">✨ always shiny: shiny stone only · {{ pct(x.raid.gem ?? 0) }}</span>
              </div>
              <div class="have">
                <span :class="x.normal ? 'ok' : 'muted'">{{ x.normal ? '✔' : '✘' }} normal</span>
                <span :class="x.shiny ? 'ok' : 'muted'">{{ x.shiny ? '✔' : '✘' }} shiny</span>
                <span v-if="!x.reached" class="muted">· chapter not reached</span>
              </div>
            </div>
            <div class="slots">
              <span v-for="w in x.windows" :key="w.start" class="when" :class="{ live: w.now }">{{
                w.now ? `Now · until ${timeOf(w.end)}` : `${dayTimeOf(w.start)}–${timeOf(w.end)}`
              }}</span>
              <span v-if="!x.windows.length" class="muted small">None in the next 24 h</span>
            </div>
          </div>
        </div>
      </template>
      <template v-else>
        <p v-if="!sky?.raidsOpen" class="warn">Stone drops, team spots and raids start once you've won the Kalos League.</p>
        <div class="strip">
          <b>{{ stones.filter((s) => s.owned.normal).length }}</b><span class="muted">/ {{ stones.length }} normal</span>
          <b class="gold">✨ {{ stones.filter((s) => s.owned.shiny).length }}</b
          ><span class="muted">/ {{ stones.length }} shiny</span>
          <span v-if="nowCount" class="chip live-chip">{{ nowCount }} on now</span>
          <span class="grow" />
          <button class="btn" title="Raids, and stone drops that need a weather or time of day" @click="toggleAlerts">
            {{ alerts ? '🔔 Alerts on' : '🔕 Alert me' }}
          </button>
        </div>
        <div class="gm">
          <div class="gm-grid">
            <button
              v-for="s in stones"
              :key="s.key"
              class="cell"
              :class="{ owned: s.owned.normal || s.owned.shiny, live: liveNow(s), sel: card?.key === s.key }"
              :title="liveNow(s) ? `${s.name}: a source is on now` : s.name"
              @click="stone = s.key"
            >
              <img :src="itemUrl(s.key)" alt="" />
              <small>{{ s.name }}</small>
              <span
                v-if="s.owned.normal"
                class="mark ok"
                :class="{ ready: s.state.normal.state === 'ready' }"
                :title="s.state.normal.state === 'ready' ? 'Ready' : 'Used'"
                >✔</span
              >
              <span v-if="s.owned.shiny" class="mark sh">✨</span>
            </button>
            <h4 v-if="legends.length" class="leg-head">
              Legendary Megas <small class="muted">{{ legendCaught }} / {{ legends.length }}</small>
            </h4>
            <button
              v-for="l in legends"
              :key="l.id"
              class="cell"
              :class="{ owned: l.caught, sel: card?.key === `L:${l.id}`, pokemon: !l.stone }"
              :title="l.name"
              @click="stone = `L:${l.id}`"
            >
              <img :src="l.stone ? itemUrl(l.stone) : spriteUrl(l.id)" alt="" />
              <small>{{ l.name }}</small>
              <span v-if="l.caught" class="mark ok">✔</span>
              <span v-if="l.shiny" class="mark sh">✨</span>
            </button>
          </div>
          <aside v-if="card" class="gm-detail">
            <button
              class="btn shiny-toggle"
              :class="{ on: shinyStone }"
              :aria-pressed="shinyStone"
              :title="shinyStone ? 'Showing the shiny stone: click for normal' : 'Showing the normal stone: click for shiny'"
              @click="shinyStone = !shinyStone"
            >
              ✦
            </button>
            <div class="hero">
              <div class="art" :class="{ missing: variantState?.state === 'find' }">
                <img
                  :key="`${card.key}-${shinyStone}`"
                  :src="artFailed ? spriteUrl(card.form, shinyStone) : artUrl(card.form, shinyStone)"
                  :alt="megaSp?.name"
                  @error="artFailed = true"
                />
                <img v-if="card.item" class="gem" :src="itemUrl(card.item)" alt="" />
              </div>
              <div class="info">
                <small class="muted eyebrow">{{
                  card.legend
                    ? shinyStone
                      ? '✨ Shiny legendary Mega'
                      : 'Legendary Mega'
                    : shinyStone
                      ? '✨ Shiny Mega'
                      : 'Mega Evolution'
                }}</small>
                <h3><span v-if="shinyStone" class="gold">✦</span> {{ megaSp?.name ?? `Mega ${nameOf(card.base)}` }}</h3>
                <div class="tags"><TypeChip v-for="t in megaSp?.types ?? []" :key="t" :type="t" /></div>
              </div>
            </div>
            <div class="facts">
              <div v-if="card.item" class="fact">
                <small class="muted">{{ card.legend ? 'Item' : 'Mega Stone' }}</small><span
                  ><img class="item" :src="itemUrl(card.item)" alt="" />{{ card.itemName }}</span
                >
              </div>
              <div class="fact">
                <small class="muted">State</small
                ><span :class="{ ok: variantState?.state === 'used', gold: variantState?.state === 'ready' }">{{
                  variantState ? (card.legend ? (variantState.state === 'used' ? '✓ Caught' : 'To catch') : stateText(variantState)) : ''
                }}</span>
              </div>
              <div class="fact">
                <small class="muted">Pokémon</small
                ><span
                  ><img class="item" :src="spriteUrl(card.base, shinyStone)" alt="" />{{ nameOf(card.base) }}
                  <small :class="(shinyStone ? baseOwned.shiny : baseOwned.normal) ? 'ok' : 'muted'"
                    >{{ shinyStone ? `${baseOwned.shiny} ✨` : baseOwned.normal }} owned</small
                  ></span
                >
              </div>
            </div>
            <div v-if="selected?.hint" class="hint"><b class="pin">Hint</b> {{ selected.hint }}</div>
            <h4>How to get</h4>
            <div v-if="card.legend" class="srcs">
              <div class="src"><span class="kind">⚔️</span> The Legendary Mega raid (Tuesdays, see the Dashboard's Weekly): once</div>
            </div>
            <div v-else class="srcs">
              <div
                v-for="({ x, fits }, i) in variantSources"
                :key="i"
                class="src"
                :class="{ now: fits && x.live && TIMED.has(x.kind), dim: !fits }"
              >
                <div>
                  <span class="kind">{{ STONE_KIND[x.kind] }}</span> {{ x.text }}
                  <span v-if="x.rate" class="pct">{{ pct(x.rate) }}</span>
                  <span v-if="x.gives" class="cond">{{ GIVES[x.gives] }}</span>
                </div>
                <div v-if="x.places.length || x.when || x.progress?.length || stoneTiming(x)" class="meta">
                  <template v-for="g in placeGroups(x)" :key="g.region"
                    ><span class="region-chip tight" :style="{ '--c': g.color }">{{ g.region }}</span
                    ><span class="muted places"
                      ><template v-for="(p, j) in g.places" :key="j"
                        ><template v-if="j">&nbsp;/ </template><span :class="{ 'live-place': p.live }">{{ p.name }}</span
                        ><template v-if="p.chs.length"
                          >&nbsp;(<template v-for="(c, k) in p.chs" :key="k"
                            ><template v-if="k">, </template
                            ><span :class="{ 'live-place': c.live }" :title="c.live ? 'On now here' : undefined">{{
                              c.name
                            }}</span></template
                          >)</template
                        ></template
                      ></span
                    ></template
                  >
                  <span v-if="x.when" class="cond">{{ condLabel(x.when) }}</span>
                  <span v-for="p in x.progress ?? []" :key="String(p.shiny)" class="cond" :class="{ ok: p.n >= p.need }"
                    >{{ p.shiny ? '✨' : '' }}{{ p.n }}/{{ p.need }}</span
                  >
                  <span v-if="stoneTiming(x)" class="when" :class="{ live: x.live && TIMED.has(x.kind) }">{{ stoneTiming(x) }}</span>
                </div>
              </div>
              <p v-if="!variantSources.length" class="muted small">No known source.</p>
            </div>
            <p v-if="!card.legend" class="muted small">
              With neither variant owned, a drop, spot, raid or geode is shiny {{ pct(data.hunt.mega?.shinyFirst ?? 0) }} of the time; once
              you own one, it gives the other. Team spots: one roll when a lap enters the place, at most once per
              {{ data.hunt.mega?.spotGap }} battles. Rolls are never predicted.
            </p>
          </aside>
        </div>
      </template>
    </template>
  </PageTabs>
</template>

<style scoped>
.gm {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 440px;
  gap: 16px;
  align-items: start;
  margin-top: 12px;
}
@media (max-width: 1100px) {
  .gm {
    grid-template-columns: 1fr;
  }
}
.gm-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: 8px;
}
.cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 4px 6px;
  border: 2px solid var(--line);
  border-radius: 8px;
  background: var(--panel-2);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.cell img {
  width: 64px;
  height: 64px;
  margin: -12px 0 -14px;
  image-rendering: pixelated;
  filter: grayscale(1) brightness(0.6);
  opacity: 0.55;
}
.cell small {
  font-size: var(--fs-micro);
  line-height: 1.2;
  text-align: center;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.cell.owned img {
  filter: none;
  opacity: 1;
}
.cell.owned small {
  color: inherit;
}
.cell:hover {
  border-color: var(--muted);
}
.row.raid-live {
  border-color: var(--green);
  background: color-mix(in srgb, var(--green) 8%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--green) 35%, transparent);
}
.cell.live {
  border-color: var(--green);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--green) 35%, transparent);
}
.cell.sel {
  border-color: var(--yellow);
  background: var(--panel-3);
}
.mark {
  position: absolute;
  top: 2px;
  font-size: 11px;
  line-height: 1;
}
.mark.ok {
  right: 4px;
  color: var(--green);
}
.mark.ok.ready {
  color: var(--yellow);
}
.mark.sh {
  left: 4px;
}
.live-place {
  color: var(--green);
}
.leg-head {
  grid-column: 1 / -1;
  margin: 10px 0 0;
}
.cell.pokemon img {
  margin: -8px 0 -6px;
}
.live-chip {
  border-color: var(--green);
  color: var(--green);
}
.gold {
  color: var(--yellow);
}
.gm-detail {
  position: sticky;
  top: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border: 2px solid var(--line);
  border-radius: 10px;
  background: var(--panel-2);
}
.gm-detail .shiny-toggle {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 1;
  width: 32px;
  height: 32px;
  padding: 0;
  color: var(--muted);
}
.gm-detail .shiny-toggle.on {
  background: var(--panel-3);
  color: var(--yellow);
  border-color: var(--yellow);
}
.hero {
  display: flex;
  gap: 12px;
  align-items: center;
}
.art {
  position: relative;
  flex: none;
  width: 140px;
  height: 140px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--panel);
}
.art > img:first-child {
  max-width: 128px;
  max-height: 128px;
  image-rendering: pixelated;
}
.art.missing > img:first-child {
  filter: grayscale(1) brightness(0.5);
  opacity: 0.6;
}
.art .gem {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 56px;
  height: 56px;
  image-rendering: pixelated;
}
.info h3 {
  margin: 2px 0 6px;
}
.eyebrow {
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.tags {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}
.facts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.fact {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--panel);
}
.fact:last-child {
  grid-column: 1 / -1;
}
.fact span {
  display: flex;
  align-items: center;
  gap: 4px;
}
.fact .item {
  width: 32px;
  height: 32px;
  margin: -6px -4px;
}
.hint {
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--panel);
  font-size: var(--fs-sm);
}
.pin {
  margin-right: 6px;
  font-size: var(--fs-micro);
  color: var(--muted);
  text-transform: uppercase;
}
.gm-detail h4 {
  margin: 4px 0 0;
}
.srcs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.srcs .src {
  padding: 6px 8px;
  border: 2px solid var(--line);
  border-radius: 8px;
  font-size: var(--fs-sm);
}
.srcs .src.now {
  border-color: var(--green);
}
.srcs .pct,
.srcs .cond {
  margin-left: 6px;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  margin-top: 4px;
}
.meta .cond {
  margin-left: 0;
}
.strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}
.grow {
  flex: 1;
}
.small {
  font-size: var(--fs-caption);
}
.chip {
  padding: 2px 10px;
  border: 2px solid var(--line);
  border-radius: 999px;
}
.warn {
  margin-top: 12px;
  padding: 8px 12px;
  border: 2px solid var(--orange);
  border-radius: 8px;
}
.group h3 {
  margin: 18px 0 0;
}
.group > p {
  margin: 2px 0 8px;
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
}
.group .rows {
  margin-top: 0;
}
.row {
  display: grid;
  grid-template-columns: 56px 200px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 2px solid var(--line);
  border-radius: 8px;
}
.row.dim,
.src.dim {
  opacity: 0.55;
}
.sprite {
  width: 48px;
  height: 48px;
  image-rendering: pixelated;
}
.who {
  display: flex;
  flex-direction: column;
}
.item {
  width: 22px;
  height: 22px;
  vertical-align: -4px;
  margin-right: 4px;
  image-rendering: pixelated;
}
.where {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.src {
  line-height: 1.5;
}
.kind {
  margin-right: 4px;
}
.pct {
  color: var(--green);
}
.cond {
  display: inline-block;
  margin-left: 6px;
  padding: 0 8px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.07);
  font-size: var(--fs-caption);
}
.cond.off {
  text-decoration: line-through;
  opacity: 0.7;
}
.when {
  display: inline-block;
  margin-left: 8px;
  font-size: var(--fs-caption);
  color: var(--muted);
}
.when.live {
  color: var(--green);
  font-weight: bold;
}
.notes {
  font-size: var(--fs-caption);
}
.more {
  background: none;
  border: 2px solid var(--line);
  border-radius: 6px;
  color: inherit;
  padding: 2px 8px;
  cursor: pointer;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.mini {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding-right: 8px;
  border: 2px solid var(--line);
  border-radius: 999px;
  font-size: var(--fs-caption);
}
.mini img {
  width: 28px;
  height: 28px;
  image-rendering: pixelated;
}
.raid {
  grid-template-columns: 48px 240px 1fr minmax(180px, auto);
}
.have {
  display: flex;
  gap: 10px;
  font-size: var(--fs-caption);
}
.ok {
  color: var(--green);
}
.gold {
  color: #f5c542;
}
.variant {
  grid-template-columns: 48px 160px 1fr auto;
}
.mini.dim {
  opacity: 0.55;
}
.group .chips {
  margin-bottom: 6px;
}
.stone {
  grid-template-columns: 48px 220px 1fr;
}
.src.now {
  padding: 4px 10px;
  border: 2px solid var(--green);
  border-radius: 8px;
}
.farm {
  grid-template-columns: 40px 220px 1fr 90px;
}
.rank {
  font-weight: bold;
  color: var(--muted);
}
.score {
  text-align: right;
  font-weight: bold;
}
.slots {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
.fam-note {
  margin: 4px 0 8px;
  padding: 6px 10px;
  border-left: 3px solid var(--line);
  font-size: var(--fs-caption);
}
.fam-note b,
.src.rule .key {
  color: #f5c542;
}
/* Phone: picture, name and score on one line; the details below at full width. */
@media (max-width: 640px) {
  .rows .row {
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 6px 10px;
    padding: 6px 8px;
  }
  .row > * {
    grid-column: 1 / -1;
  }
  .row > :first-child:not(.who) {
    grid-column: 1;
    grid-row: 1;
  }
  .row > .who {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
  }
  .row > .who:first-child {
    grid-column: 1 / 3;
  }
  .row > .score {
    grid-column: 3;
    grid-row: 1;
  }
  .slots {
    flex-flow: row wrap;
    align-items: flex-start;
    gap: 2px 10px;
  }
  .slots .when {
    margin-left: 0;
  }
}
</style>
