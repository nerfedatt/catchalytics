<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  CAPTURE_BERRIES,
  moneyFarm,
  huntTargets,
  megaStoneRows,
  moonIndex,
  MOON_DAYS,
  nightsUntilMoon,
  raidWindows,
  REGIONS,
  seasonAt,
  shinyFarm,
  skyContext,
  slotOf,
  variantFamilies,
  type HuntSource,
  type HuntTarget,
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
const TABS = ['money', 'hunt', 'variants', 'mega', 'stones', 'shiny'] as const;
const tab = ref<(typeof TABS)[number]>('money');
useQueryState({ tab: qEnum(tab, 'money', TABS) });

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

// ---- Hunt ----
const targets = computed<HuntTarget[]>(() => {
  void hour.value; // recompute on the hour
  return data.value?.hunt && save.value ? huntTargets(data.value, save.value, now.value) : [];
});
type Group = 'now' | 'soon' | 'check' | 'later' | 'none';
const groupOf = (t: HuntTarget): Group => {
  const b = t.best;
  if (!b) return 'none';
  if (b.locked) return 'later';
  if (b.unsure) return 'check';
  if (b.live) return 'now';
  return b.next ? 'soon' : 'later';
};
const GROUPS: { key: Group; title: string; hint: string }[] = [
  { key: 'now', title: 'Catch now', hint: 'Their conditions hold right now.' },
  { key: 'soon', title: 'Coming up (next 24 h)', hint: 'Weather, time of day or moon opens within a day.' },
  { key: 'check', title: 'Check in the game', hint: 'Daily spots and the Friend Safari change each day: the game shows where.' },
  { key: 'later', title: 'Later', hint: 'Locked (chapter, quest, pre-evolution or unlock), or nothing opens within 24 h.' },
  {
    key: 'none',
    title: 'No known source',
    hint: 'Not found in the chapter data: Megas aside, check the in-game dex (event, item or form change).',
  },
];
const region = ref<string>('all');
const grouped = computed(() => {
  const list = targets.value.filter((t) => region.value === 'all' || t.species.region === region.value);
  return GROUPS.map((g) => ({ ...g, items: list.filter((t) => groupOf(t) === g.key) })).filter((g) => g.items.length);
});
const regions = computed(() => [...new Set(targets.value.map((t) => t.species.region))]);
const regionOptions = computed<PixelOption<string>[]>(() => [
  { value: 'all', label: 'All regions' },
  ...REGIONS.filter((r) => regions.value.includes(r.key)).map((r) => ({
    value: r.key as string,
    label: `${r.name} (${targets.value.filter((t) => t.species.region === r.key).length})`,
  })),
]);
/** `**x**` → bold segments (rule texts mark their key detail). */
const marked = (t: string) => t.split(/\*\*(.+?)\*\*/).map((x, i) => ({ t: x, b: i % 2 === 1 }));
const VIEW_FORMS: PixelOption<'missing' | 'all'>[] = [
  { value: 'missing', label: 'Families with a form missing' },
  { value: 'all', label: 'All families' },
];
const VIEW_STONES: PixelOption<'missing' | 'all'>[] = [
  { value: 'missing', label: 'Missing a variant' },
  { value: 'all', label: 'All stones' },
];
const RAZZ: PixelOption<string>[] = [
  { value: 'none', label: 'No berry' },
  { value: 'razz-berry', label: 'Razz (×1.25)', img: itemUrl('razz-berry') },
  { value: 'golden-razz-berry', label: 'Golden Razz (×1.5)', img: itemUrl('golden-razz-berry') },
];
const open = ref<Set<number>>(new Set());
const toggle = (id: number) => {
  const s = new Set(open.value);
  if (!s.delete(id)) s.add(id);
  open.value = s;
};

const KIND: Record<HuntSource['kind'], string> = {
  wild: '🌿',
  static: '❗',
  gift: '🎁',
  egg: '🥚',
  trade: '🔁',
  legend: '🐉',
  evolve: '⤴️',
};
const condLabel = (k: string) => {
  const w = data.value?.hunt?.weathers[k];
  if (w) return `${w.icon} ${w.name}`;
  const s = data.value?.hunt?.seasons.find((x) => x.key === k);
  if (s) return `${s.icon} ${s.name}`;
  return { night: '🌙 Night', day: '☀️ Day', morning: '🌅 Morning', full: '🌕 Full moon', new: '🌑 New moon' }[k] ?? k;
};
const timingOf = (s: HuntSource) => {
  if (s.locked) return 'Locked';
  if (s.unsure) return 'See the game';
  if (s.live) return s.until ? `Now · until ${dayTimeOf(s.until)}` : 'Now';
  return s.next ? `${dayTimeOf(s.next)} · in ${inHours(s.next)}` : 'Not in the next 24 h';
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

// ---- Variants ----
const families = computed(() => {
  void hour.value;
  return data.value?.hunt && save.value ? variantFamilies(data.value, save.value, now.value) : [];
});
const variantView = ref<'missing' | 'all'>('missing');
const familyList = computed(() => families.value.filter((f) => variantView.value === 'all' || f.owned < f.forms.length));
const variantCount = computed(() => ({
  owned: families.value.reduce((a, f) => a + f.owned, 0),
  all: families.value.reduce((a, f) => a + f.forms.length, 0),
}));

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
const placeText = (x: StoneSource) =>
  [...new Set(x.places.map((p) => (p.chapterName ? `${p.name} (${p.chapterName})` : p.name)))].join(' / ');

// ---- Shiny farm ----
const buffs = computed(() => save.value?.buffs ?? {});
const starfOn = computed(() => (buffs.value.shiny?.until ?? 0) > now.value);
const starf = ref(true);
const razz = ref<string>('golden-razz-berry');
watch(
  save,
  () => {
    const cap = buffs.value.capture;
    if (cap && cap.until > Date.now()) razz.value = cap.key;
  },
  { immediate: true },
);
const showLocked = ref(false);
const farm = computed(() => {
  void hour.value;
  if (!data.value?.hunt || !save.value || !sky.value) return [];
  return shinyFarm(data.value, save.value, sky.value, {
    starf: starf.value,
    capture: CAPTURE_BERRIES[razz.value] ?? 1,
    now: now.value,
  }).filter((r) => showLocked.value || !r.locked);
});
const starfStock = computed(() => save.value?.items?.['starf-berry'] ?? 0);
const lapsFor = (p: number) => (p > 0 ? Math.round(1 / p) : Infinity);

// ---- Money ----
const lansat = ref(true);
const lansatOn = computed(() => (buffs.value.money?.until ?? 0) > now.value);
const lansatStock = computed(() => save.value?.items?.['lansat-berry'] ?? 0);
const MONEY_SORT: PixelOption<'fight' | 'lap' | 'hour'>[] = [
  { value: 'fight', label: '₽ per fight' },
  { value: 'lap', label: '₽ per lap' },
  { value: 'hour', label: '₽ per hour (your laps)' },
];
const moneySort = ref<'fight' | 'lap' | 'hour'>('fight');
const money = computed(() => {
  if (!data.value?.hunt || !save.value) return [];
  const rows = moneyFarm(data.value, save.value, { lansat: lansat.value }).filter((r) => showLocked.value || !r.locked);
  const key = {
    fight: (r: (typeof rows)[number]) => r.perFight,
    lap: (r: (typeof rows)[number]) => r.perLap,
    hour: (r: (typeof rows)[number]) => r.perHour ?? -1,
  }[moneySort.value];
  return rows.sort((a, b) => key(b) - key(a));
});
const yen = (n: number) => `₽${Math.round(n).toLocaleString('en')}`;
const mins = (ms: number) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} h` : `${(ms / 60_000).toFixed(1)} min`);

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
</script>

<template>
  <PageTabs
    v-model="tab"
    title="AFK Guide"
    icon="🧭"
    color="green"
    :tabs="[
      { key: 'money', label: 'Money' },
      { key: 'hunt', label: 'Dex hunt' },
      { key: 'variants', label: 'Variants' },
      { key: 'mega', label: 'Mega raids' },
      { key: 'stones', label: 'Mega Stones' },
      { key: 'shiny', label: 'Shiny farm' },
    ]"
  >
    <p v-if="!data?.hunt" class="muted">Game data has no spawn tables: run <code>npm run extract</code>.</p>
    <p v-else-if="!save" class="muted">Load your save to see what's missing and when to get it.</p>
    <template v-else>
      <div class="strip">
        <span class="chip">{{ night ? '🌙 Night' : '☀️ Day' }} · {{ timeOf(now) }}</span>
        <span v-if="season" class="chip">{{ season.icon }} {{ season.name }}</span>
        <span class="chip">{{ moon }}</span>
        <span class="muted small">Weather is the game's own hourly roll, worked out for the next 24 h (what its forecast pill shows).</span>
      </div>

      <template v-if="tab === 'hunt'">
        <div class="strip">
          <b>{{ targets.length }}</b><span class="muted">species missing from your dex (forms are under Variants)</span>
          <span class="grow" />
          <label class="muted small"
            >Region
            <PixelSelect v-model="region" :options="regionOptions" />
          </label>
        </div>
        <section v-for="g in grouped" :key="g.key" class="group">
          <h3>
            {{ g.title }} <span class="muted">({{ g.items.length }})</span>
          </h3>
          <p class="muted small">{{ g.hint }}</p>
          <div v-if="g.key === 'none'" class="chips">
            <span v-for="t in g.items" :key="t.species.id" class="mini"
              ><img :src="spriteUrl(t.species.id)" alt="" loading="lazy" />{{ t.species.name }}</span
            >
          </div>
          <div v-else class="rows">
            <div v-for="t in g.items" :key="t.species.id" class="row" :class="{ open: open.has(t.species.id) }">
              <img class="sprite" :src="spriteUrl(t.species.id)" alt="" loading="lazy" />
              <div class="who">
                <b>{{ t.species.name }}</b>
                <small class="muted">{{ t.species.region }}</small>
              </div>
              <div class="where">
                <template v-for="(s, i) in open.has(t.species.id) ? t.sources : [t.best!]" :key="i">
                  <div class="src" :class="{ dim: s.locked }">
                    <span class="kind">{{ KIND[s.kind] }}</span>
                    <b>{{ s.place }}</b>
                    <span v-if="s.chapterName" class="muted"> · {{ s.chapterName }}</span>
                    <span v-if="s.pct" class="pct"> {{ s.pct }}%</span>
                    <span v-for="k in s.needs" :key="k" class="cond">{{ condLabel(k) }}</span>
                    <span v-for="k in s.not" :key="'n' + k" class="cond off">not {{ condLabel(k) }}</span>
                    <span class="when" :class="{ live: s.live && !s.locked && !s.unsure }">{{ timingOf(s) }}</span>
                    <div v-if="s.notes.length" class="notes muted">{{ s.notes.join(' · ') }}</div>
                  </div>
                </template>
              </div>
              <button v-if="t.sources.length > 1" class="more" @click="toggle(t.species.id)">
                {{ open.has(t.species.id) ? 'Less' : `+${t.sources.length - 1}` }}
              </button>
            </div>
          </div>
        </section>
      </template>

      <template v-else-if="tab === 'variants'">
        <div class="strip">
          <b>{{ variantCount.owned }}</b><span class="muted">/ {{ variantCount.all }} forms caught</span>
          <span class="grow" />
          <label class="muted small"
            >Show
            <PixelSelect v-model="variantView" :options="VIEW_FORMS" />
          </label>
        </div>
        <p class="muted small">
          Forms don't count toward dex completion: one form caught counts the species. This list is for collecting them all. Random picks
          (pattern, gender, tastes) are shown as odds or rules, never predicted.
        </p>
        <section v-for="f in familyList" :key="f.base.id" class="group">
          <h3>
            {{ f.base.name }} <span class="muted">({{ f.owned }}/{{ f.forms.length }})</span>
          </h3>
          <p v-if="f.note" class="fam-note">
            <template v-for="(p, i) in marked(f.note)" :key="i"
              ><b v-if="p.b">{{ p.t }}</b
              ><template v-else>{{ p.t }}</template></template
            >
          </p>
          <div class="chips">
            <span v-for="x in f.forms" :key="x.species.id" class="mini" :class="{ dim: !x.owned }" :title="x.species.name"
              ><img :src="spriteUrl(x.species.id)" alt="" loading="lazy" />{{ x.species.form ?? 'Base' }}
              <span :class="x.owned ? 'ok' : 'muted'">{{ x.owned ? '✔' : '✘' }}</span><span v-if="x.shiny" class="gold">✨</span></span
            >
          </div>
          <div class="rows">
            <div v-for="x in f.forms.filter((y) => !y.owned)" :key="x.species.id" class="row variant">
              <img class="sprite" :src="spriteUrl(x.species.id)" alt="" loading="lazy" />
              <div class="who">
                <b>{{ x.species.form ?? x.species.name }}</b>
                <small v-if="x.tradeOnly" class="muted">trade</small>
              </div>
              <div class="where">
                <div v-for="(r, i) in x.rules" :key="'r' + i" class="src rule">
                  <template v-for="(p, j) in marked(r)" :key="j"
                    ><b v-if="p.b" class="key">{{ p.t }}</b
                    ><template v-else>{{ p.t }}</template></template
                  >
                </div>
                <template v-for="(s, i) in open.has(x.species.id) ? x.sources : x.best ? [x.best] : []" :key="i">
                  <div class="src" :class="{ dim: s.locked }">
                    <span class="kind">{{ KIND[s.kind] }}</span>
                    <b>{{ s.place }}</b>
                    <span v-if="s.chapterName" class="muted"> · {{ s.chapterName }}</span>
                    <span v-if="s.pct" class="pct"> {{ s.pct }}%</span>
                    <span v-for="k in s.needs" :key="k" class="cond">{{ condLabel(k) }}</span>
                    <span v-for="k in s.not" :key="'n' + k" class="cond off">not {{ condLabel(k) }}</span>
                    <span class="when" :class="{ live: s.live && !s.locked && !s.unsure }">{{ timingOf(s) }}</span>
                    <div v-if="s.notes.length" class="notes muted">{{ s.notes.join(' · ') }}</div>
                  </div>
                </template>
                <div v-if="!x.rules.length && !x.sources.length" class="muted small">No known source: check the in-game dex.</div>
              </div>
              <button v-if="x.sources.length > 1" class="more" @click="toggle(x.species.id)">
                {{ open.has(x.species.id) ? 'Less' : `+${x.sources.length - 1}` }}
              </button>
            </div>
          </div>
        </section>
      </template>

      <template v-else-if="tab === 'stones'">
        <p v-if="!sky?.raidsOpen" class="warn">Stone drops, team spots and raids start once you've won the Kalos League.</p>
        <div class="strip">
          <b>{{ stones.filter((s) => s.owned.normal).length }}</b><span class="muted">/ {{ stones.length }} normal</span>
          <b>{{ stones.filter((s) => s.owned.shiny).length }}</b><span class="muted">/ {{ stones.length }} shiny</span>
          <span class="grow" />
          <label class="muted small"
            >Show
            <PixelSelect v-model="stoneView" :options="VIEW_STONES" />
          </label>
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
              <span v-if="x.src.places.length" class="muted"> · {{ placeText(x.src) }}</span>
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
                <span v-if="x.places.length" class="muted"> · {{ placeText(x) }}</span>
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

      <template v-else-if="tab === 'money'">
        <div class="strip">
          <label class="chip"><input v-model="lansat" type="checkbox" /> Lansat berry (money ×{{ data.hunt.money?.lansat }})</label>
          <label class="muted small"
            >Rank by
            <PixelSelect v-model="moneySort" :options="MONEY_SORT" />
          </label>
          <label class="muted small"><input v-model="showLocked" type="checkbox" /> Chapters not reached</label>
          <span class="grow" />
          <span class="muted small"
            >Lansat in bag: <b>{{ lansatStock }}</b>{{ lansatOn ? ' · active now' : '' }}</span
          >
        </div>
        <p class="muted small">
          Wild fights pay nothing: money comes from trainers ({{ yen(30) }} × the foe's top level) and leaders, ×
          {{ data.hunt.money?.gain }}. A leader you've beaten pays {{ pct(data.hunt.money?.replay ?? 0) }} on replay. League trainers pay
          ×{{ data.hunt.money?.league }} and Elite replays {{ pct(data.hunt.money?.leagueReplay ?? 0) }} until you win that region's League;
          after it, ×{{ data.hunt.money?.leagueWon }} and {{ pct(data.hunt.money?.replay ?? 0) }}. Regions behind your current one pay ×{{
            data.hunt.money?.behind.join(' / ×')
          }}. Trainer levels are averaged, so a lap is ≈. ₽ per fight ranks loops of different lengths; ₽ per hour uses your own time in a
          chapter over your laps there (from your save), where you have at least 3.
        </p>
        <div class="rows">
          <div v-for="(r, i) in money.slice(0, 30)" :key="r.chapter" class="row farm" :class="{ dim: r.locked }">
            <div class="rank">#{{ i + 1 }}</div>
            <div class="who">
              <b>{{ r.name }}</b>
              <small class="muted">{{ r.region }}{{ r.league ? ' · League' : '' }}</small>
            </div>
            <div class="where">
              <div class="small">
                <b class="pct">≈ {{ yen(r.perLap) }}</b> a lap ({{ yen(r.fromTrainers) }} trainers + {{ yen(r.fromLeaders) }} leaders) ·
                <b>{{ r.trainers }}</b> trainer + {{ r.wild }} wild fights
                <template v-if="r.lapMs">
                  · your lap ≈ {{ mins(r.lapMs) }} ({{ r.laps }} laps) → <b class="pct">{{ yen(r.perHour ?? 0) }}/h</b></template
                >
              </div>
              <div v-if="r.notes.length" class="notes muted small">{{ r.notes.join(' · ') }}</div>
            </div>
            <div class="score">
              {{ moneySort === 'lap' ? yen(r.perLap) : moneySort === 'hour' ? (r.perHour ? yen(r.perHour) : '–') : yen(r.perFight)
              }}<small class="muted"> {{ moneySort === 'lap' ? '/lap' : moneySort === 'hour' ? '/h' : '/fight' }}</small>
            </div>
          </div>
        </div>
      </template>

      <template v-else-if="tab === 'shiny'">
        <div class="strip">
          <label class="chip"><input v-model="starf" type="checkbox" /> Starf berry (shiny ×2)</label>
          <label class="muted small"
            >Capture
            <PixelSelect v-model="razz" :options="RAZZ" />
          </label>
          <label class="muted small"><input v-model="showLocked" type="checkbox" /> Chapters not reached</label>
          <span class="grow" />
          <span class="muted small"
            >Starf in bag: <b>{{ starfStock }}</b>{{ starfOn ? ' · active now' : '' }}</span
          >
        </div>
        <p class="muted small">
          Every wild fight rolls once for a shiny: 1 in {{ Math.round(1 / (data.hunt.shiny?.rate ?? 1)) }}, doubled once that region's dex
          is complete and again with Starf. A shiny is caught with the species' usual odds (one Ball per KO). Loops are ranked by new
          shinies (species without a shiny in your dex) per fight, wild and trainer, since laps differ in length. Spawns follow the current
          hour (time, season, weather); wild Pokémon also show up evolved at the chapter's levels.
        </p>
        <div class="rows">
          <div v-for="r in farm.slice(0, 30)" :key="r.chapter" class="row farm" :class="{ dim: r.locked }">
            <div class="rank">#{{ farm.indexOf(r) + 1 }}</div>
            <div class="who">
              <b>{{ r.name }}</b>
              <small class="muted"
                >{{ r.region }}{{ r.dexBonus ? ' · dex ×2' : '' }} · 1 in {{ Math.round(1 / r.rate) }} a wild fight</small
              >
            </div>
            <div class="where">
              <div class="small">
                <b>{{ r.wild }}</b> wild + {{ r.trainers }} trainer fights a lap ·
                <b class="pct">{{ (r.newPerLap * 100).toFixed(2) }}%</b> new shiny a lap (≈ 1 per {{ lapsFor(r.newPerLap) }} laps) ·
                {{ r.newSpecies }} new species here
              </div>
              <div class="chips">
                <span v-for="sp in r.species.filter((x) => x.isNew).slice(0, 10)" :key="sp.id" class="mini"
                  ><img :src="spriteUrl(sp.id)" alt="" loading="lazy" />{{ nameOf(sp.id) }}
                  <span class="muted">{{ (sp.share * 100).toFixed(1) }}%</span></span
                >
              </div>
            </div>
            <div class="score">{{ (r.newPerFight * 1000).toFixed(2) }}<small class="muted"> ‰/fight</small></div>
          </div>
        </div>
      </template>

      <template v-else>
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
          You'll get a notification when a raid for a stone you're missing starts, as long as this page stays open (a background tab is
          fine).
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
                <span class="muted"> · {{ x.chapterName }} ({{ x.raid.region }})</span>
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
