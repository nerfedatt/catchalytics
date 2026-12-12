<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  REGIONS,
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
  type StoneSource,
} from '@pokecatch/core';
import PageTabs from '../components/PageTabs.vue';
import PixelSelect from '../components/PixelSelect.vue';
import type { PixelOption } from '../ui.ts';
import { itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const TABS = ['raids', 'stones'] as const;
const tab = ref<(typeof TABS)[number]>('raids');
useQueryState({ tab: qEnum(tab, 'raids', TABS) });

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

const VIEW_STONES: PixelOption<'missing' | 'all'>[] = [
  { value: 'missing', label: 'Missing a variant' },
  { value: 'all', label: 'All stones' },
];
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
  return hunt.megaRaids.map((r) => ({
    raid: r,
    chapterName: hunt.chapters[r.chapter]?.name ?? '',
    reached: r.chapter <= (save.value?.adv?.unlocked ?? -1),
    normal: hasStone(r.key, false),
    shiny: hasStone(r.key, true),
    windows: wins.filter((w) => w.raid.key === r.key),
  }));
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
const stoneView = ref<'missing' | 'all'>('missing');
const stoneList = computed(() => stones.value.filter((s) => stoneView.value === 'all' || !s.owned.normal || !s.owned.shiny));
const TIMED = new Set<StoneKind>(['raid', 'drop', 'spot']);
/** Timed sources (raids, drops, team spots) that are on now for a stone you still lack. */
const stonesNow = computed(() =>
  stoneList.value.flatMap((s) => s.sources.filter((x) => TIMED.has(x.kind) && x.live).map((x) => ({ stone: s, src: x }))),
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
  const by = new Map<string, Map<string, Set<string>>>();
  for (const p of x.places) {
    const reg = p.region ?? (p.chapter != null ? data.value?.hunt?.chapters[p.chapter]?.region : undefined) ?? '';
    const names = by.get(reg) ?? by.set(reg, new Map()).get(reg)!;
    const chs = names.get(p.name) ?? names.set(p.name, new Set()).get(p.name)!;
    if (p.chapterName) chs.add(p.chapterName);
  }
  return [...by].map(([reg, names]) => {
    const R = REGIONS.find((r) => r.key === reg);
    return {
      region: R?.name ?? reg,
      color: R?.color ?? 'var(--line)',
      text: [...names].map(([n, chs]) => (chs.size ? `${n} (${[...chs].join(', ')})` : n)).join(' / '),
    };
  });
};

// ---- Alerts: a browser notification when a raid you still want starts, while this page is open somewhere. ----
const ALERT_KEY = 'afk.megaAlerts';
const alerts = ref(localStorage.getItem(ALERT_KEY) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted');
async function toggleAlerts() {
  if (alerts.value) {
    alerts.value = false;
  } else if (typeof Notification !== 'undefined') {
    alerts.value = (await Notification.requestPermission()) === 'granted';
  }
  localStorage.setItem(ALERT_KEY, alerts.value ? '1' : '0');
}
const told = new Set<string>();
watch(
  [raids, alerts],
  () => {
    if (!alerts.value || !sky.value?.raidsOpen) return;
    for (const x of raids.value) {
      const w = x.windows.find((w) => w.now);
      if (!w || !x.reached || !wanted(x)) continue;
      const id = `${x.raid.key}@${w.start}`;
      if (told.has(id)) continue;
      told.add(id);
      new Notification(`Mega raid: ${nameOf(x.raid.mega)}`, {
        body: `${x.raid.places.join(' / ')} (${x.chapterName}) until ${timeOf(w.end)}. ${stoneName(x.raid.key)}: ${pct(x.raid.gem ?? data.value!.hunt!.megaChapter.gem)} a win.`,
        icon: spriteUrl(x.raid.mega),
        tag: id,
      });
    }
  },
  { immediate: true },
);
// Stone drops and team spots that only happen under a condition (weather, day, night): tell when one starts, for a
// stone you still lack a variant of.
watch(
  [stones, alerts],
  () => {
    if (!alerts.value || !sky.value?.raidsOpen) return;
    for (const st of stones.value) {
      if (st.owned.normal && st.owned.shiny) continue;
      for (const x of st.sources) {
        if (!x.when || !x.live || (x.kind !== 'drop' && x.kind !== 'spot')) continue;
        const id = `${st.key}:${x.kind}:${x.when}@${x.until ?? hour.value}`;
        if (told.has(id)) continue;
        told.add(id);
        new Notification(`${st.name}: ${condLabel(x.when)} now`, {
          body: `${x.text}${
            x.places.length
              ? ` · ${placeGroups(x)
                  .map((g) => `${g.region}: ${g.text}`)
                  .join(' · ')}`
              : ''
          }${x.until ? ` until ${timeOf(x.until)}` : ''}${x.rate ? ` · ${pct(x.rate)}` : ''}`,
          icon: itemUrl(st.key),
          tag: id,
        });
      }
    }
  },
  { immediate: true },
);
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
          opens, as long as this page stays open (a background tab is fine).
        </p>
        <div class="rows">
          <div v-for="x in raids" :key="x.raid.key" class="row raid" :class="{ dim: !x.reached || !wanted(x) }">
            <img class="sprite" :src="spriteUrl(x.raid.mega)" alt="" loading="lazy" />
            <div class="who">
              <b><img class="item" :src="itemUrl(x.raid.key)" alt="" />{{ stoneName(x.raid.key) }}</b>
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
          <b>{{ stones.filter((s) => s.owned.shiny).length }}</b><span class="muted">/ {{ stones.length }} shiny</span>
          <span class="grow" />
          <label class="muted small"
            >Show
            <PixelSelect v-model="stoneView" :options="VIEW_STONES" />
          </label>
          <button class="btn" title="Raids, and stone drops that need a weather or time of day" @click="toggleAlerts">
            {{ alerts ? '🔔 Alerts on' : '🔕 Alert me' }}
          </button>
        </div>
        <p class="muted small">
          A drop, team spot, raid or geode gives the variant you lack; with neither owned it's shiny
          {{ pct(data.hunt.mega?.shinyFirst ?? 0) }} of the time. Rates are per KO (drops), per roll (team spots, one per
          {{ data.hunt.mega?.spotGap }} battles there) or per win (raids). The rolls themselves are never predicted.
        </p>
        <section v-if="stonesNow.length" class="group">
          <h3>
            On now <span class="muted">({{ stonesNow.length }})</span>
          </h3>
          <div class="rows">
            <div v-for="(x, i) in stonesNow" :key="i" class="src now">
              <img class="item" :src="itemUrl(x.stone.key)" alt="" /><b>{{ x.stone.name }}</b>
              <span class="kind"> {{ STONE_KIND[x.src.kind] }}</span> {{ x.src.text }}
              <template v-for="g in placeGroups(x.src)" :key="g.region">
                · <span class="region-chip tight" :style="{ '--c': g.color }">{{ g.region }}</span><span class="muted">
                  {{ g.text }}</span
                ></template
              >
              <span v-if="x.src.when" class="cond">{{ condLabel(x.src.when) }}</span>
              <span v-if="x.src.rate" class="pct"> {{ pct(x.src.rate) }}</span>
              <span class="when live">{{ stoneTiming(x.src) }}</span>
            </div>
          </div>
        </section>
        <div class="rows">
          <div v-for="s in stoneList" :key="s.key" class="row stone">
            <img class="sprite" :src="spriteUrl(s.base)" alt="" loading="lazy" />
            <div class="who">
              <b><img class="item" :src="itemUrl(s.key)" alt="" />{{ s.name }}</b>
              <small class="have">
                <span :class="s.owned.normal ? 'ok' : 'muted'">{{ s.owned.normal ? '✔' : '✘' }} normal</span>
                <span :class="s.owned.shiny ? 'ok' : 'muted'">{{ s.owned.shiny ? '✔' : '✘' }} shiny</span>
              </small>
            </div>
            <div class="where">
              <div v-for="(x, i) in s.sources" :key="i" class="src">
                <span class="kind">{{ STONE_KIND[x.kind] }}</span>
                {{ x.text }}
                <template v-for="g in placeGroups(x)" :key="g.region">
                  · <span class="region-chip tight" :style="{ '--c': g.color }">{{ g.region }}</span><span class="muted">
                    {{ g.text }}</span
                  ></template
                >
                <span v-if="x.when" class="cond">{{ condLabel(x.when) }}</span>
                <span v-if="x.rate" class="pct"> {{ pct(x.rate) }}</span>
                <span v-if="x.gives" class="cond">{{ GIVES[x.gives] }}</span>
                <span v-for="p in x.progress ?? []" :key="String(p.shiny)" class="cond" :class="{ ok: p.n >= p.need }"
                  >{{ p.shiny ? '✨' : '' }}{{ p.n }}/{{ p.need }}</span
                >
                <span v-if="stoneTiming(x)" class="when" :class="{ live: x.live && TIMED.has(x.kind) }">{{ stoneTiming(x) }}</span>
              </div>
              <div v-if="s.hint" class="notes muted">💬 {{ s.hint }}</div>
            </div>
          </div>
        </div>
      </template>
    </template>
  </PageTabs>
</template>

<style scoped>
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
  grid-template-columns: 48px 200px 1fr auto;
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
</style>
