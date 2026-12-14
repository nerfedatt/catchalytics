<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { allSpecies, letter, ownedSpecies, REGIONS, type RegionKey } from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import PageTabs from '../components/PageTabs.vue';
import PokemonDetail from '../components/PokemonDetail.vue';
import RaidTeam from '../components/RaidTeam.vue';
import TypeChip from '../components/TypeChip.vue';
import { extensionPresent } from '../composables/extension.ts';
import { artUrl, spriteUrl, useGameData } from '../composables/gameData.ts';
import { qEnum, qNum, useQueryState } from '../composables/queryState.ts';
import { parseLane, useRaidPlan, type BossValue } from '../composables/raidPlan.ts';
import { useShinyBonus } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates } from '../composables/sim.ts';
import { badgeBg, gradeColor, type PixelOption } from '../ui.ts';
import PixelSelect from '../components/PixelSelect.vue';
import RankingsPage from './RankingsPage.vue';

const { data } = useGameData();
const { save } = useSave();
const { free } = useCandidates(data, 50);
const { valueOf, easeOf, todayBoss, advice, lane, paste, laneValues, familyOf, ownedCut } = useRaidPlan(data, save, free);

const tab = ref<'ranking' | 'team'>('team');
const boss = ref(0);
useQueryState({ tab: qEnum(tab, 'team', ['ranking', 'team'] as const), boss: qNum(boss, 0) });

// Today's boss wins when known; once the game ties you to it (fight, catch, redraw), it can't be changed here.
watch(
  todayBoss,
  (t) => {
    if (t?.id && (t.locked || !boss.value)) boss.value = t.id;
  },
  { immediate: true },
);
// With no boss yet, plan for the lane's best one you can draw.
watch(
  laneValues,
  (l) => {
    const best = l.find((x) => x.raidable && x.v);
    if (!boss.value && best?.v) boss.value = best.v.id;
  },
  { immediate: true },
);
const locked = computed(() => !!todayBoss.value?.id && todayBoss.value.locked);
const picked = computed(() => (boss.value ? valueOf(boss.value) : undefined));
const pick = (b: BossValue) => {
  if (!locked.value) boss.value = b.id;
  openSpecies(b.id);
};

// ---- Detail card: the boss as a shiny, with your best one of it (forms and Megas by their own id). ----
const bonus = useShinyBonus(data);
const opened = ref<number | null>(null);
const owned = computed(() => (save.value ? ownedSpecies(save.value, (id) => id) : null));
const openedSpecies = computed(() => (data.value && opened.value ? allSpecies(data.value).find((s) => s.id === opened.value) : undefined));
const openedMon = computed(() =>
  opened.value ? (owned.value?.shiny.get(opened.value) ?? owned.value?.normal.get(opened.value) ?? null) : null,
);
const isOwnedShiny = (id: number) => !!owned.value?.shiny.has(id);
function openSpecies(id: number) {
  opened.value = id;
}

// Filling in the lane: paste the Discord post, or pick each region's boss from its pool.
const editing = ref(false);
const pasted = ref('');
const pasteNote = ref('');
const applyPaste = () => {
  if (!data.value) return;
  const got = parseLane(pasted.value, data.value);
  const n = Object.keys(got).length;
  pasteNote.value = n ? `${n} region${n > 1 ? 's' : ''} read.` : 'No "Region · Pokémon" line matched a raid pool.';
  if (!n) return;
  // The post wins over the extension's read: a read that contradicts it is a stale tile, and todayBoss drops it.
  paste.value = { ...paste.value, ...got };
  lane.value = { ...lane.value, ...got };
  pasted.value = '';
};
const setSlot = (r: RegionKey, id: number) => {
  lane.value = { ...lane.value, [r]: id || undefined };
};
const poolOptions = (r: RegionKey): PixelOption<number>[] =>
  (data.value?.rules.raid?.pools[r] ?? [])
    .map((id) => ({ value: id, label: valueOf(id)?.sp.name ?? `#${id}`, img: spriteUrl(id, true) }))
    .sort((a, b) => a.label.localeCompare(b.label));
const filled = computed(() => laneValues.value.filter((x) => x.v).length);
const topValue = computed(() => Math.max(1, ...laneValues.value.map((x) => x.v?.value ?? 0)));
/** Rank among the bosses you can draw. */
const rankOf = computed(() => new Map(laneValues.value.filter((x) => x.raidable && x.v).map((x, i) => [x.v!.id, i + 1])));
const famTitle = (f: { id: number; normal: boolean; shiny: boolean }) =>
  `${valueOf(f.id)?.sp.name ?? data.value?.species.find((s) => s.id === f.id)?.name ?? `#${f.id}`}: ${
    f.shiny ? 'shiny caught' : f.normal ? 'caught, no shiny' : 'not caught'
  }`;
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
              >Value {{ Math.round(advice.current) }} vs about {{ Math.round(advice.redraw) }} on average after a redraw:
              {{ advice.better }} of the {{ advice.others.length }} other regions you can draw have a better boss.<template
                v-if="advice.known < advice.others.length"
              >
                ({{ advice.others.length - advice.known }} not filled in below, counted at their pool's average.)</template
              ></small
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
        <span class="lbl">Today's lane</span>
        <small class="muted grow"
          >One boss per region, the same for everyone. Ranked by value: best shiny grade in its line (it can evolve once caught)<template
            v-if="ownedCut && save"
            >; shinies you don't have yet come first, owned ones count about a third, plus its line's Mega when you don't have that one as a
            shiny</template
          ><template v-else>, plus its line's Mega</template>. Grades as on the Rankings page in shiny mode.</small
        >
        <CheckBox
          v-if="save"
          v-model="ownedCut"
          class="chip cut"
          title="On: a shiny you own counts about a third, and a shiny Mega you own adds nothing. Off: every boss is valued as if you owned nothing."
          >Count what I own</CheckBox
        >
        <button class="btn sm" @click="editing = !editing">{{ editing ? 'Done' : '✎ Edit lane' }}</button>
      </div>
      <div v-if="editing || filled < 2" class="paste">
        <textarea
          v-model="pasted"
          rows="3"
          placeholder="Paste the game's Discord post here: “Kanto · Graveler”, “Johto · Piloswine”, …"
          @keydown.ctrl.enter="applyPaste"
        />
        <div class="paste-side">
          <button class="btn sm" :disabled="!pasted.trim()" @click="applyPaste">Read</button>
          <small class="muted">{{ pasteNote || 'Or pick each region below.' }}</small>
        </div>
      </div>
      <div class="pool" :class="{ locked }">
        <div
          v-for="slot in laneValues"
          :key="slot.region"
          class="bcard"
          :class="{
            on: slot.v?.id === boss,
            today: slot.v && slot.v.id === todayBoss?.id,
            off: !slot.raidable,
            empty: !slot.v,
            disabled: locked && slot.v?.id !== boss,
          }"
          :title="slot.raidable ? '' : 'Not in your draw: its League isn’t won yet'"
          @click="slot.v && pick(slot.v)"
        >
          <span class="chip solid on reg" :style="{ '--c': regionColor(slot.region) }">{{ regionName(slot.region) }}</span>
          <template v-if="slot.v">
            <span v-if="rankOf.get(slot.v.id)" class="rank">#{{ rankOf.get(slot.v.id) }}</span>
            <span v-if="slot.v.newShiny" class="new">New ✦</span>
            <span v-else-if="slot.v.newMega" class="new" title="Its line has a Mega you don't have as a shiny yet">Mega ✦</span>
            <img :src="spriteUrl(slot.v.id, true)" alt="" loading="lazy" />
            <b>{{ slot.v.sp.name }}</b>
            <span class="types"><TypeChip v-for="t in slot.v.sp.types" :key="t" :type="t" /></span>
            <small :style="{ color: gradeColor(letter(slot.v.potential)) }"
              >{{ grade(slot.v.potential) }}<template v-if="slot.v.best.id !== slot.v.id"> as {{ slot.v.best.name }}</template></small
            >
            <small
              v-if="slot.v.mega"
              :style="{ color: gradeColor(letter(slot.v.mega.grade)) }"
              :class="{ faded: ownedCut && slot.v.mega.owned }"
              :title="
                slot.v.mega.owned ? 'You already have this shiny Mega' : 'A shiny Mega you don\'t have yet: adds its grade to the value'
              "
              >+ {{ grade(slot.v.mega.grade) }} {{ slot.v.mega.sp.name }}</small
            >
            <i class="bar"><i :style="{ width: `${(slot.v.value / topValue) * 100}%` }" /></i>
            <span v-if="save" class="fam">
              <span
                v-for="f in familyOf(slot.v.id)"
                :key="f.id"
                class="fm"
                :class="{ caught: f.normal || f.shiny, shiny: f.shiny }"
                :title="famTitle(f)"
                ><img :src="spriteUrl(f.id, f.shiny)" alt="" loading="lazy"
              /></span>
            </span>
          </template>
          <span v-else class="q">?</span>
          <PixelSelect
            v-if="editing || !slot.v"
            class="slot-pick"
            :model-value="lane[slot.region] ?? 0"
            :options="poolOptions(slot.region)"
            placeholder="Pick boss"
            searchable
            big
            :disabled="!!(todayBoss?.id && todayBoss.region === slot.region)"
            @update:model-value="setSlot(slot.region, $event)"
            @click.stop
          />
        </div>
      </div>
      <p v-if="save" class="muted note">Family row: colored = caught, gold ring = shiny caught, faded = not caught yet.</p>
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
  <PokemonDetail
    v-if="openedSpecies && data"
    :species="openedSpecies"
    :shiny="true"
    :mine="openedMon"
    :bonus="bonus"
    :matchup-key="valueOf(openedSpecies.id) ? `raid:${openedSpecies.id}` : 'overall'"
    :is-owned="save ? isOwnedShiny : undefined"
    @open="openSpecies"
    @close="opened = null"
  />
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
.bcard:hover:not(.disabled):not(.empty) {
  border-color: var(--yellow);
}
.bcard.off {
  opacity: 0.45;
}
.bcard.empty {
  cursor: default;
  border-style: dashed;
}
.bcard .reg {
  font-size: var(--fs-micro);
  margin-top: 14px;
}
.q {
  font-size: 48px;
  line-height: 96px;
  color: var(--muted);
}
.fam {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 2px;
  margin-top: 4px;
}
.fm {
  display: inline-flex;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  border: 2px solid transparent;
  background: var(--panel);
}
.bcard .fm img {
  width: 30px;
  height: 30px;
  margin: -2px;
  object-fit: contain;
  image-rendering: pixelated;
  filter: grayscale(1) brightness(0.5);
  opacity: 0.5;
}
.bcard .fm.caught img {
  filter: none;
  opacity: 1;
}
.fm.shiny {
  border-color: var(--yellow);
}
.slot-pick {
  width: 100%;
  margin-top: 6px;
}
.paste {
  display: flex;
  gap: 8px;
  margin-bottom: 10px;
}
.paste textarea {
  flex: 1;
  resize: vertical;
  padding: 6px 8px;
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  background: var(--panel-2);
  color: inherit;
  font: inherit;
  font-size: var(--fs-sm);
}
.paste-side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 180px;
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
.bcard.disabled {
  opacity: 0.35;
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
.bcard small {
  text-align: center;
}
.bcard small.faded {
  opacity: 0.5;
}
.cut {
  white-space: nowrap;
  cursor: pointer;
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
@media (max-width: 640px) {
  .pool-head .grow {
    order: 9;
    flex-basis: 100%;
    text-align: left;
  }
  .paste {
    flex-direction: column;
  }
  .paste textarea {
    font-size: 16px;
  }
  .paste-side {
    width: auto;
    flex-direction: row;
    align-items: center;
  }
}
</style>
