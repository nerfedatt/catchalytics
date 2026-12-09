<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { letter, REGIONS, type RegionKey } from '@pokecatch/core';
import PageTabs from '../components/PageTabs.vue';
import RaidTeam from '../components/RaidTeam.vue';
import TypeChip from '../components/TypeChip.vue';
import { extensionPresent } from '../composables/extension.ts';
import { artUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qEnum, qNum, useQueryState } from '../composables/queryState.ts';
import { useRaidPlan, type BossValue } from '../composables/raidPlan.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates } from '../composables/sim.ts';
import { badgeBg, gradeColor } from '../ui.ts';
import RankingsPage from './RankingsPage.vue';

const { data } = useGameData();
const { save } = useSave();
const { free } = useCandidates(data, 50);
const { values, valueOf, easeOf, todayBoss, advice } = useRaidPlan(data, save, free);

const tab = ref<'ranking' | 'team'>('team');
const boss = ref(0);
const region = ref<RegionKey>('kanto');
useQueryState({ tab: qEnum(tab, 'team', ['ranking', 'team'] as const), boss: qNum(boss, 0) });

// Today's boss wins when known; once the game ties you to it (fight, catch, redraw), it can't be changed here.
watch(
  todayBoss,
  (t) => {
    if (t?.id && (t.locked || !boss.value)) boss.value = t.id;
    if (t?.region) region.value = t.region;
  },
  { immediate: true },
);
watch(
  values,
  (v) => {
    if (!boss.value && v.length) boss.value = [...v].sort((a, b) => b.value - a.value)[0].id;
  },
  { immediate: true },
);
const locked = computed(() => !!todayBoss.value?.id && todayBoss.value.locked);
const picked = computed(() => (boss.value ? valueOf(boss.value) : undefined));
watch(picked, (p) => {
  if (p) region.value = p.region;
});
const pick = (b: BossValue) => {
  if (!locked.value) boss.value = b.id;
};

const pool = computed(() => values.value.filter((v) => v.region === region.value).sort((a, b) => b.value - a.value));
const topValue = computed(() => pool.value[0]?.value ?? 1);
const ease = computed(() => (boss.value ? easeOf(boss.value) : null));
const regionName = (k: string | null | undefined) => REGIONS.find((r) => r.key === k)?.name ?? '';
const regionColor = (k: string | null | undefined) => badgeBg(REGIONS.find((r) => r.key === k)?.color);
const grade = (g: number) => `${letter(g)} ${Math.round(g)}`;
const today = computed(() => (todayBoss.value?.id ? valueOf(todayBoss.value.id) : undefined));
</script>

<template>
  <section class="panel">
    <div class="panel-head green">✨ Shiny Raid <span class="aside">one boss a day, drawn for you; one redraw</span></div>
    <div class="panel-body">
      <div class="today">
        <div v-if="today" class="hero" :style="{ '--c': regionColor(today.region) }">
          <img
            :src="artUrl(today.id, true)"
            alt=""
            class="art"
            @error="($event.target as HTMLImageElement).src = spriteUrl(today.id, true)"
          />
          <div class="info">
            <small class="muted">Today's boss · from the game</small>
            <b class="nm"><span class="gold">✦</span>{{ today.sp.name }}</b>
            <span class="chips"
              ><span class="chip solid on" :style="{ '--c': regionColor(today.region) }">{{ regionName(today.region) }}</span
              ><TypeChip v-for="t in today.sp.types" :key="t" :type="t"
            /></span>
            <span v-if="todayBoss?.locked" class="lock">🔒 Tied to this boss ({{ todayBoss.why }})</span>
            <span v-else class="ok">⟳ Redraw still possible (once, final)</span>
          </div>
          <div v-if="advice" class="advice" :class="advice.keep ? 'keep' : 'redraw'">
            <b>{{ advice.keep ? 'Keep it' : 'Redraw' }}</b>
            <small
              >Value {{ Math.round(advice.current) }} vs about {{ Math.round(advice.redraw) }} on average after a redraw ({{
                Math.round(advice.betterShare * 100)
              }}% of the other regions' bosses are worth more).</small
            >
          </div>
        </div>
        <p v-else-if="todayBoss?.region" class="muted">
          Today's region: <b>{{ regionName(todayBoss.region) }}</b>. Open the game's home screen with the extension on to read the boss.
        </p>
        <p v-else class="muted">
          {{
            extensionPresent
              ? 'No boss read yet today: draw your raid in the game (home screen), then come back.'
              : 'Install the Catchalytics extension to read today’s boss from the game, or pick one below to plan.'
          }}
        </p>
      </div>

      <div class="pool-head">
        <span class="lbl">Pool</span>
        <button
          v-for="r in REGIONS.filter((x) => data?.rules.raid?.pools[x.key]?.length)"
          :key="r.key"
          class="chip solid"
          :class="{ on: region === r.key, dim: region !== r.key }"
          :style="{ '--c': badgeBg(r.color) }"
          @click="region = r.key"
        >
          {{ r.name }}
        </button>
        <small class="muted grow"
          >Best to get first: highest potential (best grade in its line, it can evolve once caught), a new shiny for your dex counts
          ×3.</small
        >
      </div>
      <div class="pool" :class="{ locked }">
        <button
          v-for="(b, i) in pool"
          :key="b.id"
          class="bcard"
          :class="{ on: b.id === boss, today: b.id === todayBoss?.id }"
          :disabled="locked && b.id !== boss"
          :title="`${b.sp.name}: value ${Math.round(b.value)}`"
          @click="pick(b)"
        >
          <span v-if="i < 3" class="rank">#{{ i + 1 }}</span>
          <span v-if="b.newShiny" class="new">New ✦</span>
          <img :src="spriteUrl(b.id, true)" alt="" loading="lazy" />
          <b>{{ b.sp.name }}</b>
          <span class="types"><TypeChip v-for="t in b.sp.types" :key="t" :type="t" /></span>
          <small :style="{ color: gradeColor(letter(b.potential)) }"
            >{{ grade(b.potential) }}<template v-if="b.best.id !== b.id"> as {{ b.best.name }}</template></small
          >
          <i class="bar"><i :style="{ width: `${(b.value / topValue) * 100}%` }" /></i>
        </button>
      </div>
      <p v-if="picked && ease" class="muted note">
        Against {{ picked.sp.name }}: your best pair is
        <b v-for="(e, i) in ease.pair" :key="e.x.mon.uid"
          >{{ i ? ' + ' : '' }}{{ e.x.mon.shiny ? '✦' : '' }}{{ e.x.sp.name }} ({{ grade(e.grade) }})</b
        >; the faster one needs about {{ ease.kill >= 1000 ? '∞' : ease.kill.toFixed(0) }} hits alone (allies help in the real raid).
      </p>
    </div>
  </section>

  <PageTabs
    v-model="tab"
    :title="picked ? `vs ${picked.sp.name}` : 'Shiny Raid'"
    icon="⚔️"
    color="green"
    :tabs="[
      { key: 'team', label: 'Team' },
      { key: 'ranking', label: 'Ranking' },
    ]"
  >
    <RaidTeam v-if="tab === 'team'" :boss-id="boss || null" />
  </PageTabs>
  <RankingsPage v-if="tab === 'ranking' && boss" scope="raid" title="Ranking" icon="📊" :fixed-key="`raid:${boss}`" />
</template>

<style scoped>
.today {
  margin-bottom: 14px;
}
.hero {
  display: flex;
  gap: 18px;
  align-items: center;
  padding: 12px 16px;
  border: 2px solid var(--c);
  border-radius: var(--r-md);
  background: linear-gradient(90deg, color-mix(in srgb, var(--c) 22%, transparent), transparent 70%);
}
.hero .art {
  width: 120px;
  height: 120px;
  object-fit: contain;
  image-rendering: pixelated;
}
.info {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.nm {
  font-size: 26px;
}
.chips {
  display: flex;
  gap: 4px;
  align-items: center;
}
.lock {
  color: var(--muted);
}
.ok {
  color: var(--green, #4cd37a);
}
.advice {
  margin-left: auto;
  max-width: 340px;
  padding: 10px 14px;
  border-radius: var(--r-md);
  background: var(--panel-2);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.advice b {
  font-size: 20px;
}
.advice.keep b {
  color: #4cd37a;
}
.advice.redraw b {
  color: var(--yellow);
}
.pool-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 8px;
}
.lbl {
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
  margin-right: 4px;
}
.grow {
  flex: 1;
  text-align: right;
}
.pool {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
  gap: 8px;
  max-height: 520px;
  overflow-y: auto;
  padding: 2px;
}
.bcard {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 8px 6px 10px;
  border: 2px solid var(--line);
  border-radius: var(--r-md);
  background: var(--panel-2);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.bcard:hover:not(:disabled) {
  border-color: var(--yellow);
}
.bcard.on {
  border-color: var(--yellow);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--yellow) 40%, transparent);
}
.bcard.today::after {
  content: 'Today';
  position: absolute;
  bottom: -2px;
  left: 50%;
  transform: translate(-50%, 50%);
  padding: 0 6px;
  border-radius: 99px;
  background: var(--yellow);
  color: #1b1b22;
  font-size: var(--fs-micro);
}
.bcard:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.bcard img {
  width: 96px;
  height: 96px;
  margin: -18px 0 -16px;
  object-fit: contain;
  image-rendering: pixelated;
}
.bcard b {
  font-size: var(--fs-sm);
}
.types {
  display: flex;
  gap: 2px;
}
.rank {
  position: absolute;
  top: 4px;
  left: 6px;
  color: var(--yellow);
  font-size: var(--fs-caption);
}
.new {
  position: absolute;
  top: 4px;
  right: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: #1f9e55;
  font-size: var(--fs-micro);
}
.bar {
  display: block;
  width: 80%;
  height: 4px;
  border-radius: 2px;
  background: var(--line);
}
.bar i {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--yellow);
}
.note {
  margin-top: 10px;
  font-size: var(--fs-caption);
}
</style>
