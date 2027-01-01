<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  baseSpeciesId,
  dayCarePlanner,
  supportEffect,
  supportValue,
  type DayCareGoal,
  type DayCareOutput,
  type SaveMon,
  type SupportEffect,
} from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import MonPic from '../components/MonPic.vue';
import PageTabs from '../components/PageTabs.vue';
import { itemUrl, speciesById, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, qNum, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';
import { roman } from '../ui.ts';

const { data } = useGameData();
const { save } = useSave();

const TABS = ['xp', 'eggs', 'money', 'geodes', 'candies', 'all'] as const;
const tab = ref<(typeof TABS)[number]>('xp');
const shinyEggs = ref(false);
const oran = ref(0);
const pecha = ref(0);
const sitrus = ref(0);
useQueryState({
  tab: qEnum(tab, 'xp', TABS),
  shiny: qBool(shinyEggs),
  oran: qNum(oran, 0),
  pecha: qNum(pecha, 0),
  sitrus: qNum(sitrus, 0),
});
const FED = [
  { key: 'berry-oran', name: 'Oran', ref: oran },
  { key: 'berry-pecha', name: 'Pecha', ref: pecha },
  { key: 'berry-sitrus', name: 'Sitrus', ref: sitrus },
];
const setFed = (f: (typeof FED)[number], e: Event) => {
  const n = Math.floor(Number((e.target as HTMLInputElement).value));
  f.ref.value = Number.isFinite(n) ? Math.min(999, Math.max(0, n)) : 0;
};

// The clock ticks each minute, for the hold times.
const now = ref(Date.now());
let timer = 0;
onMounted(() => (timer = window.setInterval(() => (now.value = Date.now()), 60_000)));
onBeforeUnmount(() => clearInterval(timer));

const planner = computed(() =>
  data.value && save.value
    ? dayCarePlanner(data.value, save.value, {
        fed: Object.fromEntries(FED.map((f) => [f.key, f.ref.value])),
        mega: !!save.value.mega,
      })
    : null,
);
const status = computed(() => planner.value?.status ?? null);
const goal = computed<DayCareGoal>(() => (tab.value === 'eggs' && shinyEggs.value ? 'shiny' : tab.value === 'all' ? 'xp' : tab.value));
const plans = computed(() => (tab.value === 'all' ? [] : (planner.value?.plans(goal.value) ?? [])));
const nowValue = computed(() => (planner.value ? planner.value.valueOf(goal.value, planner.value.now) : 0));
/** The best plan is no better than what's in place. */
const alreadyBest = computed(() => !!plans.value.length && plans.value[0].value <= nowValue.value * 1.001);

const byId = computed(() => (data.value ? speciesById(data.value) : new Map()));
const nameOf = (id: number): string => byId.value.get(id)?.name ?? byId.value.get(baseSpeciesId(id))?.name ?? `#${id}`;
const label = (m: SaveMon) => `${nameOf(m.id)}${m.shiny ? ' ✨' : ''}${m.rank ? ` ${roman(m.rank)}` : ''}`;
const boarding = computed(() => new Set(status.value?.boarders.map((m) => m.uid)));

const num = (n: number) => Math.round(n).toLocaleString('en');
const yen = (n: number) => `₽${num(n)}`;
const few = (n: number) => (n >= 100 ? num(n) : n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2));
/** A rare thing: how many a day, or the days between two. */
const pace = (perDay: number) => (perDay >= 1 ? `${few(perDay)} a day` : `1 every ${few(1 / perDay)} days`);
const mins = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`);
const left = (t: number) => mins(Math.max(1, Math.ceil((t - now.value) / 60_000)));

const ITEM_NAMES: Record<string, string> = { 'berry-oran': 'Oran Berry', 'berry-pecha': 'Pecha Berry', 'berry-sitrus': 'Sitrus Berry' };
const itemName = (k: string) =>
  ITEM_NAMES[k] ??
  k
    .split('-')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
const berryUrl = (k: string) => (k.startsWith('berry-') ? `https://pokecatch-online.app/assets/ui/${k}.png` : itemUrl(k));

const bigPrice = computed(() => data.value?.rules.xp?.prices?.['exp-candy-big'] ?? 96000);
const TIERS = ['Normal', 'Rare', 'Epic', 'Legendary', 'Supreme'];

/** A plan's figure for the open tab. */
const headline = (o: DayCareOutput): { value: string; unit: string } =>
  ({
    xp: { value: num(o.usefulPerHour), unit: 'useful candies/h' },
    eggs: { value: few(o.eggs), unit: 'eggs a day' },
    shiny: { value: o.shinyEggs ? pace(o.shinyEggs) : '0', unit: 'shiny eggs' },
    money: { value: yen(o.money), unit: 'a day' },
    geodes: { value: num(o.gems), unit: 'shards of gems a day' },
    candies: { value: few(o.bigEq), unit: 'Big candies a day' },
  })[goal.value];

/** What's behind the figure. */
function details(o: DayCareOutput): string[] {
  const berries = Object.entries(o.berries).map(([k, n]) => `${few(n)} ${itemName(k).replace(' Berry', '')}`);
  switch (goal.value) {
    case 'xp':
      return o.candiesPerHour > o.usefulPerHour
        ? [`${num(o.candiesPerHour)} candies/h in all: the rest go to families already at Lv100`]
        : [];
    case 'eggs':
    case 'shiny':
      return [
        goal.value === 'shiny' ? `${few(o.eggs)} eggs a day` : o.shinyEggs ? `shiny: ${pace(o.shinyEggs)}` : '',
        berries.length ? `finds ${berries.join(', ')} a day` : '',
        o.eggs >= o.eggCap - 1e-9 && o.eggs ? 'your incubators are full: more berries add nothing' : '',
      ].filter(Boolean);
    case 'geodes':
      return o.geodes.flatMap((n, t) => (n > 0.0005 ? [`${TIERS[t]}: ${pace(n)}`] : []));
    case 'candies':
      return [
        [o.rare && `${few(o.rare)} Rare`, o.big && `${few(o.big)} Big`, o.xl && `${few(o.xl)} XL`].filter(Boolean).join(' + ') + ' a day',
        `worth ${yen(o.bigEq * bigPrice.value)} a day at the Poké Mart`,
      ];
    default:
      return [];
  }
}

/** A support's effect at a rank, in words. */
function effectText(e: SupportEffect, rank: number): string {
  const v = supportValue(e, rank);
  const pct = (x: number) => `+${Math.round(x * 100)}%`;
  switch (e.key) {
    case 'eggs':
      return `shiny egg odds ×${v}; also lets boarders lay`;
    case 'hatch':
      return `eggs hatch in ${mins(v)}, ${e.rule.two?.[rank] ?? 0}% come as two`;
    case 'level':
      return `eggs hatch at Lv${v}`;
    case 'juice':
      return `laying berries save ${Math.round(v * 100)}% more time (1 berry every ${e.rule.every} min)`;
    case 'find':
      return `a laying berry every ${mins(v)}${e.rule.shiny?.[rank] ? `, ${e.rule.shiny[rank]}% a Belue` : ''}`;
    case 'seek':
      return `1 every ${mins(v)}`;
    case 'xp':
    case 'typexp':
      return `${pct(v)} family candy`;
    case 'money':
      return `${yen(v)} an hour`;
    case 'sweet':
      return `a Rare Candy every ${v < 1 ? mins(v * 60) : `${v} h`}`;
    case 'candy':
      return `${e.rule.size?.[rank] === 'big' ? 'a Big' : 'an XL'} candy every ${mins(v)}`;
    case 'geode':
      return `a geode every ${v} h, ${Math.round((e.rule.up?.[rank] ?? 0) * 100)}% to go up a tier`;
    case 'copy':
      return 'same effect as the other support (EXP, money, candy, geode or berries)';
    case 'away':
      return `stores up to ${v} h more offline time, full after ${e.rule.fill} h here`;
    case 'spare':
      return `feeds a laying berry from your bag every ${mins(v)}`;
    case 'lift':
      return 'the other support works one rank higher';
    case 'polish':
      return 'with a geode support: no Normal or Rare geodes, one tier up instead';
    default:
      return '';
  }
}
const KIND: Record<string, string> = {
  eggs: 'Shiny eggs',
  hatch: 'Hatching',
  level: 'Hatch level',
  juice: 'Berry boost',
  find: 'Laying berries',
  xp: 'EXP, all types',
  money: 'Money',
  sweet: 'Rare Candies',
  candy: 'Exp. Candies',
  geode: 'Geodes',
  copy: 'Copy',
  away: 'Offline time',
  spare: 'Auto-feeding',
  lift: 'Rank boost',
  polish: 'Better geodes',
};
const kind = (e: SupportEffect) =>
  e.key === 'seek'
    ? itemName(String(e.aim))
    : e.key === 'typexp'
      ? `EXP: ${(e.aim as string[]).map((t) => t[0].toUpperCase() + t.slice(1)).join(', ')}`
      : (KIND[e.key] ?? e.key);
/** Rank matters for this effect. */
const ranked = (e: SupportEffect) => typeof e.rule.v === 'object';
const effectOf = (m: SaveMon) => {
  const e = data.value ? supportEffect(data.value, m) : null;
  return e ? `${kind(e)}: ${effectText(e, Math.min(5, m.rank ?? 0))}` : '';
};

const OPENS = { slots: 'a boarder place', eggs: 'an incubator', support: 'a second support place' };
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Day Care"
    icon="🥚"
    color="green"
    :tabs="[
      { key: 'xp', label: 'EXP' },
      { key: 'eggs', label: 'Eggs' },
      { key: 'money', label: 'Money' },
      { key: 'geodes', label: 'Geodes' },
      { key: 'candies', label: 'Candies' },
      { key: 'all', label: 'All supports' },
    ]"
  >
    <p v-if="!save" class="muted">Load your save on the <RouterLink class="link" to="/">Dashboard</RouterLink> to see your Day Care.</p>
    <p v-else-if="!planner || !status" class="muted">This game data has no Day Care supports. Reload the page to get the latest.</p>
    <template v-else>
      <div class="facts">
        <div class="fact">
          <small class="muted">Level</small>
          <b>{{ status.level }} / {{ status.maxLevel }}</b>
          <small v-if="status.next != null && status.opens" class="muted"
            >{{ num(status.next - status.points) }} points to {{ OPENS[status.opens] }}</small
          >
          <small v-else class="muted">everything is open</small>
        </div>
        <div class="fact">
          <small class="muted">Boarders {{ status.boarders.length }} / {{ status.places.slots }}</small>
          <span class="mons">
            <span v-for="m in status.boarders" :key="m.uid"
              ><MonPic :id="m.id" class="pic" :shiny="m.shiny" :size="28" />{{ label(m) }}</span
            >
            <span v-if="!status.boarders.length" class="muted">none</span>
          </span>
        </div>
        <div class="fact">
          <small class="muted">Supports {{ status.supports.length }} / {{ status.places.support }}</small>
          <span class="mons">
            <span v-for="s in status.supports" :key="s.mon.uid" :title="effectOf(s.mon)"
              ><MonPic :id="s.mon.id" class="pic" :shiny="s.mon.shiny" :size="28" />{{ label(s.mon)
              }}<small v-if="s.heldUntil && s.heldUntil > now" class="muted"> · stays {{ left(s.heldUntil) }} more</small></span
            >
            <span v-if="!status.supports.length" class="muted">none</span>
          </span>
        </div>
        <div class="fact">
          <small class="muted">Ditto's spot</small>
          <span v-if="status.ditto" class="mons"
            ><span><MonPic :id="status.ditto.id" class="pic" :shiny="status.ditto.shiny" :size="28" />{{ label(status.ditto) }}</span></span
          >
          <span v-else class="muted">{{ status.hasDitto ? 'empty' : 'no Ditto yet' }}</span>
        </div>
      </div>

      <p v-if="status.hasDitto && !status.ditto" class="hint small">
        Ditto's own spot is empty. Put a Ditto there and your boarders keep laying without using a support place: the plans below count on
        it.
      </p>

      <template v-if="tab !== 'all'">
        <p v-if="tab === 'xp'" class="muted small">
          Each boarder gives its family a candy every 5 min, ×5 if shiny. "Useful" counts only families with a member below Lv100. See
          <RouterLink class="link" to="/afk?tab=xp">AFK Farming</RouterLink> for who gets them and which shiny to board next.
        </p>
        <template v-else-if="tab === 'eggs'">
          <div class="strip">
            <span class="muted small">Berries you give a day:</span>
            <label v-for="f in FED" :key="f.key" class="fed"
              ><img class="item" :src="berryUrl(f.key)" alt="" />{{ f.name }}
              <input class="input" type="number" min="0" max="999" inputmode="numeric" :value="f.ref.value" @change="setFed(f, $event)" />
            </label>
            <CheckBox v-model="shinyEggs" class="chip">Rank by shiny eggs</CheckBox>
          </div>
          <p class="muted small">
            One egg every 4 h however many boarders you have; berries save 5, 15 or 30 min. A support's berries are counted as if you give
            them all, and eggs as if you open each one when it's ready. An egg is shiny 1 in 512, or 1 in 16 from a shiny parent.
            <span v-if="!status.hasDitto" class="warn-text">You need a Ditto to get eggs.</span>
            <span v-else-if="!planner.none.eggs" class="warn-text">None of your boarders can lay.</span>
          </p>
        </template>
        <p v-else-if="tab === 'money'" class="muted small">
          A candy support earns more than a money one of the same rank if you would buy the candies at the Poké Mart: see Candies.
        </p>
        <p v-else-if="tab === 'geodes'" class="muted small">
          Ranked by the gems' price in shards. Supreme geodes need Mega Evolution, and a geode support is a slow way to get them: deep
          <RouterLink class="link" to="/underground">Underground</RouterLink> runs and the Tuesday Mega raid give far more.
        </p>
        <p v-else class="muted small">
          Counted in Big candies (₽{{ num(bigPrice) }} at the Poké Mart), with a Rare Candy worth a level at Lv99, rank 0. Saves that money
          if you'd buy them anyway.
        </p>

        <div class="rows">
          <div class="row now">
            <div class="who">
              <b>In place now</b>
              <span v-for="s in status.supports" :key="s.mon.uid" class="small">{{ label(s.mon) }}</span>
              <span v-if="!status.supports.length" class="muted small">no support</span>
            </div>
            <div class="where small">
              <span v-for="d in nowValue ? details(planner.now) : []" :key="d">{{ d }}</span>
            </div>
            <div class="score">
              {{ headline(planner.now).value }}<small class="muted">{{ headline(planner.now).unit }}</small>
            </div>
          </div>
          <p v-if="!plans.length" class="muted">None of the supports you own helps with this.</p>
          <p v-else-if="alreadyBest" class="pct">You already have the best supports you own for this.</p>
          <div v-for="(p, i) in plans" :key="p.mons.map((m) => m.uid).join()" class="row">
            <div class="who">
              <small class="muted">#{{ i + 1 }}</small>
              <span v-for="m in p.mons" :key="m.uid"
                ><MonPic :id="m.id" class="pic" :shiny="m.shiny" :size="28" />{{ label(m)
                }}<small v-if="boarding.has(m.uid)" class="warn-text"> · boarding now</small></span
              >
            </div>
            <div class="where small">
              <span v-for="m in p.mons" :key="m.uid" class="muted">{{ effectOf(m) }}</span>
              <span v-for="d in details(p.out)" :key="d">{{ d }}</span>
              <span v-if="p.mons.length < status.places.support" class="muted">The second place stays free for anything else.</span>
            </div>
            <div class="score">
              {{ headline(p.out).value }}<small class="muted">{{ headline(p.out).unit }}</small>
              <small v-if="p.ratio" class="pct">×{{ p.ratio.toFixed(2) }} vs none</small>
            </div>
          </div>
        </div>
        <p class="muted small">
          Averages over a full day, from supports in your PC and Day Care (not on an expedition). While you're away, only the first 8 h
          count.
        </p>
      </template>

      <template v-else>
        <p class="muted small">
          A support's rank sets its strength. Only the exact species counts: an evolved one loses the effect, and Megas can't be supports.
          EXP, money, candy, geode and berry supports can be used twice. Those for eggs, Victini and Diancie must stay 4 h.
        </p>
        <div class="rows">
          <div v-for="s in planner.supports" :key="`${s.key}:${s.aim}`" class="row sup" :class="{ dim: !s.best, now: s.placed }">
            <div class="who">
              <b>{{ kind(s) }}</b>
              <small v-if="s.locked" class="warn-text">needs a badge you don't have</small>
            </div>
            <div class="where small">
              <span v-if="s.best"
                ><MonPic :id="s.best.id" class="pic" :shiny="s.best.shiny" :size="28" /><b>{{ label(s.best) }}</b
                >{{ s.placed ? ' (in place)' : '' }}: {{ effectText(s, Math.min(5, s.best.rank ?? 0)) }}</span
              >
              <span v-if="ranked(s) && (s.best?.rank ?? 0) < 5" class="muted">At rank V: {{ effectText(s, 5) }}</span>
              <span v-else-if="!s.best" class="muted">{{ effectText(s, 0) }}</span>
              <span class="muted">{{
                s.key === 'eggs'
                  ? 'Shiny Ditto'
                  : s.ids
                      .filter((id) => byId.has(id))
                      .map(nameOf)
                      .join(', ')
              }}</span>
            </div>
          </div>
        </div>
      </template>
    </template>
  </PageTabs>
</template>

<style scoped>
.small {
  font-size: var(--fs-caption);
}
.link {
  text-decoration: underline;
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(150px, 100%), 1fr));
  gap: 8px;
  margin-top: 12px;
}
.fact {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 12px;
  border: 2px solid var(--line);
  border-radius: 8px;
  background: var(--panel-2);
}
.mons {
  display: flex;
  flex-direction: column;
}
.strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
  margin-top: 12px;
}
.fed {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.fed .input {
  width: 76px;
}
.item {
  width: 22px;
  height: 22px;
}
.rows {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 12px;
}
.row {
  display: grid;
  grid-template-columns: 220px 1fr auto;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 2px solid var(--line);
  border-radius: 8px;
}
.row.sup {
  grid-template-columns: 220px 1fr;
}
.row.now {
  border-color: var(--green);
}
.row.dim {
  opacity: 0.55;
}
.who,
.where {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.pic {
  display: inline-block;
  margin-right: 6px;
  vertical-align: middle;
}
.score {
  display: flex;
  flex-direction: column;
  text-align: right;
  font-weight: bold;
}
.score small {
  font-weight: normal;
}
.hint {
  margin-top: 12px;
  padding: 6px 12px;
  border-left: 3px solid var(--yellow);
}
.pct {
  color: var(--green);
}
.warn-text {
  color: var(--red);
}
@media (max-width: 640px) {
  .row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .row.sup {
    grid-template-columns: 1fr;
  }
  .row:not(.sup) .where {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
</style>
