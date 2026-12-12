<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  huntTargets,
  moonIndex,
  MOON_DAYS,
  nightsUntilMoon,
  raidWindows,
  seasonAt,
  skyContext,
  slotOf,
  type HuntSource,
  type HuntTarget,
  type MegaRaid,
} from '@pokecatch/core';
import PageTabs from '../components/PageTabs.vue';
import { itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const tab = ref<'hunt' | 'mega'>('hunt');
useQueryState({ tab: qEnum(tab, 'hunt', ['hunt', 'mega'] as const) });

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
      { key: 'hunt', label: 'Dex hunt' },
      { key: 'mega', label: 'Mega raids' },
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
          <b>{{ targets.length }}</b><span class="muted">missing from your dex (Megas aside)</span>
          <span class="grow" />
          <label class="muted small"
            >Region
            <select v-model="region">
              <option value="all">All</option>
              <option v-for="r in regions" :key="r" :value="r">{{ r[0].toUpperCase() + r.slice(1) }}</option>
            </select>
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
                <span v-if="x.raid.shiny" class="cond gold">✨ always shiny · {{ pct(x.raid.gem ?? 0) }}</span>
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
.slots {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
}
</style>
