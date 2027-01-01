<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  huntTargets,
  REGIONS,
  shinyPlan,
  slotOf,
  TRADE_TIERS,
  variantFamilies,
  type HuntSource,
  type HuntTarget,
  type Species,
} from '@pokecatch/core';
import ClockStrip from '../components/ClockStrip.vue';
import PageTabs from '../components/PageTabs.vue';
import PixelSelect from '../components/PixelSelect.vue';
import RegionChip from '../components/RegionChip.vue';
import type { PixelOption } from '../ui.ts';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { qBool, qEnum, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

// Pokédex: species still missing from your dex (Dex hunt) and the forms you lack (Variants), where and when to get them.
// Dex hunt's shiny mode plans the shiny dex bonus: entries to open, by evolving a shiny up its line, cheapest trades first.
const { data } = useGameData();
const { save } = useSave();
const TABS = ['hunt', 'variants'] as const;
const tab = ref<(typeof TABS)[number]>('hunt');
const shiny = ref(false);
const SHINY_VIEWS = ['plan', 'sources'] as const;
const shinyView = ref<(typeof SHINY_VIEWS)[number]>('plan');
useQueryState({ tab: qEnum(tab, 'hunt', TABS), shiny: qBool(shiny), sv: qEnum(shinyView, 'plan', SHINY_VIEWS) });

// The clock ticks each minute: timings follow it.
const now = ref(Date.now());
let timer = 0;
onMounted(() => (timer = window.setInterval(() => (now.value = Date.now()), 60_000)));
onBeforeUnmount(() => clearInterval(timer));
const hour = computed(() => slotOf(now.value));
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

// ---- Hunt ----
const targets = computed<HuntTarget[]>(() => {
  void hour.value; // recompute on the hour
  return data.value?.hunt && save.value ? huntTargets(data.value, save.value, now.value, 'species', { shiny: shiny.value }) : [];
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
const SHINY_HINTS: Partial<Record<Group, string>> = {
  now: 'A shiny pre-evolution to evolve, an egg from a shiny of the family you own, or a wild spot whose conditions hold right now.',
  later: 'Locked (chapter, Elite V, a shiny pre-evolution or an item missing), or nothing opens within 24 h.',
  none: 'No egg, wild spot or Elite ✦ gives it: an event, the Shiny Raid or a trade, if any.',
};
const region = ref<string>('all');
const grouped = computed(() => {
  const list = targets.value.filter((t) => region.value === 'all' || t.species.region === region.value);
  return GROUPS.map((g) => ({
    ...g,
    hint: (shiny.value && SHINY_HINTS[g.key]) || g.hint,
    items: list.filter((t) => groupOf(t) === g.key),
  })).filter((g) => g.items.length);
});
const regions = computed(() => [...new Set(targets.value.map((t) => t.species.region))]);
const regionOptions = computed<PixelOption<string>[]>(() => [
  { value: 'all', label: 'All regions' },
  ...REGIONS.filter((r) => regions.value.includes(r.key)).map((r) => ({
    value: r.key as string,
    label: `${r.name} (${targets.value.filter((t) => t.species.region === r.key).length})`,
  })),
]);

// ---- Shiny plan ----
const planOn = computed(() => shiny.value && shinyView.value === 'plan');
const plan = computed(() => (planOn.value && data.value && save.value ? shinyPlan(data.value, save.value, now.value) : null));
const SHINY_VIEW_OPTIONS: PixelOption<(typeof SHINY_VIEWS)[number]>[] = [
  { value: 'plan', label: 'What to get first' },
  { value: 'sources', label: 'Every source' },
];
const speciesById = computed(() => new Map<number, Species>((data.value?.species ?? []).map((s) => [s.id, s])));
const nameOf = (id: number) => speciesById.value.get(id)?.name ?? `#${id}`;
const inRegion = (ids: number[]) => region.value === 'all' || ids.some((id) => speciesById.value.get(id)?.region === region.value);
/** Each start's best other way to a shiny (egg, wild, Elite ✦), from the shiny source list. */
const otherWay = computed(() => new Map(targets.value.map((t) => [t.species.id, t.best])));
const TOP = 10;
const more = ref<Set<number>>(new Set());
const showMore = (k: number) => (more.value = new Set([...more.value, k]));
const planTiers = computed(() => {
  const p = plan.value;
  if (!p) return [];
  return TRADE_TIERS.map((label, tier) => {
    const items = p.picks.filter((x) => x.tier === tier && inRegion(x.opens));
    return {
      tier,
      label,
      cap: p.trades.cap[tier],
      left: p.trades.left[tier],
      spares: p.spares.filter((x) => x.tier === tier),
      opens: items.reduce((a, x) => a + x.opens.length, 0),
      items,
    };
  });
});
const planEvolve = computed(() => plan.value?.evolve.filter((x) => inRegion(x.opens)) ?? []);
const untradeable = computed(() => plan.value?.picks.filter((x) => x.tier == null && inRegion(x.opens)) ?? []);
const planOpens = computed(
  () => planTiers.value.reduce((a, t) => a + t.opens, 0) + planEvolve.value.reduce((a, x) => a + x.opens.length, 0),
);
const wishTips = computed(() => {
  const p = plan.value;
  if (!p) return [];
  return p.picks.filter((x) => x.tier != null).slice(0, p.wishMax);
});
const pct = (x: number) => `+${Math.round(x * 100)}%`;
/** `**x**` → bold segments (rule texts mark their key detail). */
const marked = (t: string) => t.split(/\*\*(.+?)\*\*/).map((x, i) => ({ t: x, b: i % 2 === 1 }));
const VIEW_FORMS: PixelOption<'missing' | 'all'>[] = [
  { value: 'missing', label: 'Families with a form missing' },
  { value: 'all', label: 'All families' },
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
</script>

<template>
  <PageTabs
    v-model="tab"
    title="Pokédex"
    icon="📕"
    color="red"
    :tabs="[
      { key: 'hunt', label: 'Dex hunt' },
      { key: 'variants', label: 'Variants' },
    ]"
  >
    <p v-if="!data?.hunt" class="muted">Game data has no spawn tables: run <code>npm run extract</code>.</p>
    <p v-else-if="!save" class="muted">Load your save to see what's missing and when to get it.</p>
    <template v-else>
      <ClockStrip :now="now" />
      <template v-if="tab === 'hunt'">
        <div class="strip">
          <span v-if="plan"
            ><b>{{ planOpens }}</b> <span class="muted">shiny dex entries to open (the ones that count toward the shiny bonus)</span></span
          >
          <span v-else
            ><b>{{ targets.length }}</b>
            <span class="muted">species missing from your {{ shiny ? 'shiny dex' : 'dex' }} (forms are under Variants)</span></span
          >
          <span class="grow" />
          <button
            class="btn"
            :class="{ on: shiny }"
            :aria-pressed="shiny"
            :title="shiny ? 'Showing your shiny dex: click for the normal dex' : 'Show what your shiny dex lacks'"
            @click="shiny = !shiny"
          >
            ✨ Shiny
          </button>
          <label v-if="shiny" class="muted small"
            >Show
            <PixelSelect v-model="shinyView" :options="SHINY_VIEW_OPTIONS" />
          </label>
          <label class="muted small"
            >Region
            <PixelSelect v-model="region" :options="regionOptions" />
          </label>
        </div>
        <template v-if="plan">
          <p class="muted small">
            The shiny bonus counts species you've <b>registered</b> shiny, not the ones you keep. Evolving a shiny registers each stage it
            reaches, so one shiny of a line's lowest missing stage opens the whole line. After that you can trade it away. Shiny trades give
            a shiny of the same rarity as the one you give. Legends and quest Pokémon don't count.
          </p>
          <div class="regs">
            <span v-for="r in plan.regions" :key="r.region" class="reg" :class="{ sel: region === r.region }"
              ><RegionChip :region="r.region" /> <b>{{ r.got }}</b><span class="muted">/{{ r.all }}</span>
              <b class="gold">{{ pct(r.bonus) }}</b>
              <span v-if="r.need" class="muted small">· {{ r.need }} more for {{ pct(r.next) }}</span>
              <span v-else class="muted small">· max</span></span
            >
          </div>

          <section v-if="planEvolve.length" class="group">
            <h3>
              Evolve your shinies first <span class="muted">({{ planEvolve.length }})</span>
            </h3>
            <p class="muted small">Free: shinies you own whose next stages aren't registered yet.</p>
            <div class="rows">
              <div v-for="x in planEvolve" :key="x.mon.uid" class="row">
                <img class="sprite" :src="spriteUrl(x.mon.id, true)" alt="" loading="lazy" />
                <div class="who">
                  <b>{{ nameOf(x.mon.id) }}</b>
                  <small class="muted"
                    >Lv {{ x.mon.level }}<template v-if="x.where !== 'pc'"> · {{ x.where }}</template> · opens
                    <b class="gold">{{ x.opens.length }}</b></small
                  >
                </div>
                <div class="where">
                  <div class="chain">
                    <template v-for="st in x.steps" :key="st.to"
                      ><span class="how" :class="{ bad: st.blocked }">→ {{ st.how }}</span
                      ><img
                        :class="{ dim: !x.opens.includes(st.to) }"
                        :src="spriteUrl(st.to, true)"
                        :title="nameOf(st.to)"
                        alt=""
                        loading="lazy"
                    /></template>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section class="group">
            <h3>Shiny trades today</h3>
            <p class="muted small">
              <template v-for="(t, i) in planTiers" :key="t.tier"
                >{{ i ? ' · ' : '' }}<b>{{ t.label }}</b> {{ t.left }}/{{ t.cap }} left</template
              >
              (resets at midnight Paris time). Fill your shiny wishes with the top picks, and give a spare of the same rarity.
            </p>
            <div class="chips">
              <span class="muted small">Wish for:</span>
              <span v-for="x in wishTips" :key="x.starts[0].id" class="mini" :title="x.wished ? 'Already on your wish list' : ''"
                ><img :src="spriteUrl(x.starts[0].id, true)" alt="" loading="lazy" />{{ x.starts[0].name }}
                <span class="muted">{{ TRADE_TIERS[x.tier!] }} · {{ x.opens.length }}</span
                ><span v-if="x.wished" class="gold"> ★</span></span
              >
            </div>
            <p v-if="plan.wishes.length" class="muted small">
              Your shiny wishes now: {{ plan.wishes.map(nameOf).join(', ') }} ({{ plan.wishes.length }}/{{ plan.wishMax }}).
            </p>
          </section>

          <section v-for="t in planTiers" :key="t.tier" class="group">
            <h3>
              Get first: {{ t.label }} <span class="muted">({{ t.items.length }} lines, {{ t.opens }} entries)</span>
            </h3>
            <p class="muted small">
              {{ t.left }}/{{ t.cap }} {{ t.label }} trades left today ·
              <template v-if="t.spares.length">{{ t.spares.length }} spare {{ t.label }} shinies to give</template
              ><template v-else>no spare {{ t.label }} shiny to give</template>. Most entries first, then the fewest evolutions.
            </p>
            <div class="rows">
              <div v-for="x in more.has(t.tier) ? t.items : t.items.slice(0, TOP)" :key="x.starts[0].id" class="row">
                <img class="sprite" :src="spriteUrl(x.starts[0].id, true)" alt="" loading="lazy" />
                <div class="who">
                  <b>{{ x.starts.map((s) => s.name).join(' / ') }}</b>
                  <small class="muted"
                    >opens <b class="gold">{{ x.opens.length }}</b><span v-if="x.wished" class="gold"> · ★ wished</span></small
                  >
                </div>
                <div class="where">
                  <div class="chain">
                    <RegionChip :region="x.starts[0].region" />
                    <template v-for="st in x.steps" :key="st.to"
                      ><span class="how" :class="{ bad: st.blocked }">→ {{ st.how }}</span
                      ><img
                        :class="{ dim: !x.opens.includes(st.to) }"
                        :src="spriteUrl(st.to, true)"
                        :title="nameOf(st.to)"
                        alt=""
                        loading="lazy"
                    /></template>
                  </div>
                  <div class="notes muted">
                    <span v-for="r in x.reaches" :key="r" class="gold"
                      >Reaches the next {{ REGIONS.find((g) => g.key === r)?.name }} step ·
                    </span>
                    <template v-if="x.family > 1">{{ x.family - 1 }} more shiny for its other branches · </template>
                    <template v-if="x.parent">{{ KIND.egg }} Your shiny {{ nameOf(x.parent.id) }} lays it: 1 egg in 16 is shiny</template>
                    <template v-else-if="otherWay.get(x.starts[0].id) && !otherWay.get(x.starts[0].id)!.locked"
                      >{{ KIND[otherWay.get(x.starts[0].id)!.kind] }} {{ otherWay.get(x.starts[0].id)!.place }}
                      <template v-if="otherWay.get(x.starts[0].id)!.chapterName"
                        >({{ otherWay.get(x.starts[0].id)!.chapterName }})</template
                      >
                    </template>
                  </div>
                </div>
              </div>
            </div>
            <button v-if="t.items.length > TOP && !more.has(t.tier)" class="btn more-btn" @click="showMore(t.tier)">
              Show all {{ t.items.length }}
            </button>
            <details v-if="t.spares.length" class="spares">
              <summary class="muted small">
                Spare {{ t.label }} shinies ({{ t.spares.length }}): not in a team, nothing left to open
              </summary>
              <div class="chips">
                <span v-for="x in t.spares" :key="x.mon.uid" class="mini"
                  ><img :src="spriteUrl(x.mon.id, true)" alt="" loading="lazy" />{{ nameOf(x.mon.id) }}
                  <span class="muted">Lv {{ x.mon.level }}</span
                  ><span v-if="x.dup" class="gold" title="You own another shiny of it"> ×2</span></span
                >
              </div>
            </details>
          </section>

          <section v-if="untradeable.length" class="group">
            <h3>
              Not tradeable <span class="muted">({{ untradeable.length }})</span>
            </h3>
            <p class="muted small">No shiny trade gives these: the wild, or an egg from a shiny of the family.</p>
            <div class="chips">
              <span v-for="x in untradeable" :key="x.starts[0].id" class="mini"
                ><img :src="spriteUrl(x.starts[0].id, true)" alt="" loading="lazy" />{{ x.starts[0].name }}
                <span class="muted">{{ x.opens.length }}</span></span
              >
            </div>
          </section>
          <p v-if="!planOpens" class="muted">Every shiny dex entry that counts is open.</p>
        </template>
        <template v-else>
          <p v-if="shiny" class="muted small">
            Every non-legendary shiny can also come from a shiny trade of the same rarity. Legends are shiny only in Elite ✦, and Arceus in
            tier V of its own Elite. Odds are shown, never predicted.
          </p>
          <p v-if="!targets.length" class="muted">Nothing missing: your {{ shiny ? 'shiny dex' : 'dex' }} is complete.</p>
          <section v-for="g in grouped" :key="g.key" class="group">
            <h3>
              {{ g.title }} <span class="muted">({{ g.items.length }})</span>
            </h3>
            <p class="muted small">{{ g.hint }}</p>
            <div v-if="g.key === 'none'" class="chips">
              <span v-for="t in g.items" :key="t.species.id" class="mini"
                ><img :src="spriteUrl(t.species.id, shiny)" alt="" loading="lazy" />{{ t.species.name }}</span
              >
            </div>
            <div v-else class="rows">
              <div v-for="t in g.items" :key="t.species.id" class="row" :class="{ open: open.has(t.species.id) }">
                <img class="sprite" :src="spriteUrl(t.species.id, shiny)" alt="" loading="lazy" />
                <div class="who">
                  <b>{{ t.species.name }}</b>
                  <small class="muted"><RegionChip :region="t.species.region" /></small>
                </div>
                <div class="where">
                  <template v-for="(s, i) in open.has(t.species.id) ? t.sources : [t.best!]" :key="i">
                    <div class="src" :class="{ dim: s.locked }">
                      <span class="kind">{{ KIND[s.kind] }}</span>
                      <RegionChip :region="s.region" /><b>{{ s.place }}</b>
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
              ><img :src="spriteUrl(x.species.id)" alt="" loading="lazy" />{{
                x.species.form ?? (x.species.id === f.base.id ? 'Base' : x.species.name)
              }}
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
                    <RegionChip :region="s.region" /><b>{{ s.place }}</b>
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
    </template>
  </PageTabs>
</template>

<style scoped>
.regs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.reg {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border: 2px solid var(--line);
  border-radius: 8px;
}
.reg.sel {
  border-color: var(--yellow);
}
.chain {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.chain img {
  width: 40px;
  height: 40px;
  image-rendering: pixelated;
}
.chain img.dim {
  opacity: 0.35;
}
.how {
  font-size: var(--fs-caption);
  color: var(--muted);
}
.how.bad {
  color: var(--orange);
}
.more-btn {
  margin-top: 8px;
}
.spares {
  margin-top: 8px;
}
.spares summary {
  cursor: pointer;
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
.team-xp {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 10px;
}
.mon-chip img {
  width: 32px;
  height: 32px;
  margin: -6px 2px -6px -4px;
  vertical-align: middle;
  image-rendering: pixelated;
}
.mon-chip.dim {
  opacity: 0.55;
}
.row.cf,
.row.cmp {
  grid-template-columns: 220px 1fr auto;
}
.row.cf.now {
  border-color: var(--green);
}
.row.dc {
  grid-template-columns: 240px 1fr;
  align-items: start;
}
.row.dc .where {
  flex-direction: row;
  flex-wrap: wrap;
  gap: 6px;
}
.sprite-sm {
  width: 32px;
  height: 32px;
  vertical-align: middle;
  image-rendering: pixelated;
}
table.rc {
  border-collapse: collapse;
  margin-top: 6px;
}
table.rc th,
table.rc td {
  padding: 4px 12px;
  border: 2px solid var(--line);
  text-align: right;
}
table.rc th:first-child,
table.rc td:first-child {
  text-align: left;
}
.row.goal {
  grid-template-columns: 170px 1fr;
  align-items: start;
  padding: 10px 12px;
}
.row.goal .who {
  padding-top: 8px;
}
.berry-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr));
  gap: 8px;
}
.berry-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 2px solid var(--line);
  border-radius: 8px;
  background: var(--panel-2);
}
.berry-card.on {
  border-color: var(--green);
}
.berry-card.dim {
  opacity: 0.55;
}
.berry-img {
  width: 32px;
  height: 32px;
  flex: none;
  image-rendering: pixelated;
}
.berry-txt {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  line-height: 1.3;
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
.src .pct {
  margin-left: 6px;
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
.warn-text {
  color: var(--red);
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
  .row > .more {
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
