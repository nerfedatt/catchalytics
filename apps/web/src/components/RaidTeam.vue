<script setup lang="ts">
import { computed } from 'vue';
import { fittingTop, matchups, scoreIn, letter, RAID_KO_MARGIN } from '@pokecatch/core';
import { spriteUrl, useGameData } from '../composables/gameData.ts';
import { scaleFor, useUndergroundOptions } from '../composables/rankings.ts';
import { useSave } from '../composables/save.ts';
import { useCandidates } from '../composables/sim.ts';
import { gradeColor } from '../ui.ts';
import PlaceIcon from './PlaceIcon.vue';
import PoolOptions from './PoolOptions.vue';
import TeamGrid from './TeamGrid.vue';

/** The boss picked on the page (today's when the game has tied you to it). */
const props = defineProps<{ bossId: number | null }>();
const { data } = useGameData();
const { save } = useSave();
const { free } = useCandidates(data, 50);
const opts = useUndergroundOptions();

const mu = computed(() =>
  data.value && props.bossId ? matchups(data.value, opts.value).find((m) => m.key === `raid:${props.bossId}`) : undefined,
);

/** Your Pokémon against this boss, best first (one line per Pokémon, not per species). */
const ranked = computed(() => {
  const d = data.value,
    m = mu.value;
  if (!d || !m) return [];
  const scale = scaleFor(d, m);
  return free.value
    .map((x) => {
      const det = scoreIn(d, x.sp, m, x.wire.ctx);
      const f = det.perFoe[0];
      return { ...x, grade: scale(det.score), kill: f?.kill ?? 0, die: f?.die ?? 0, move: det.bestMove };
    })
    .sort((a, b) => b.grade - a.grade);
});
/** Your best `MINE` that keep the team rules (one per species and shininess, one Mega, one per single-form family, no TEAM_APART pair). */
const top = computed(() =>
  (data.value ? fittingTop(data.value, ranked.value, data.value.rules.raid?.MINE ?? 2).team : []).map((x) => ({
    mon: x.mon,
    sp: x.sp,
    line: `${letter(x.grade)} ${Math.round(x.grade)}`,
    potential: x.potential,
    rankUp: x.rankUp,
  })),
);
const moveName = (k: string | null) => (k ? (data.value?.moves[k]?.name ?? k) : '–');
const rounds = (n: number) => (n >= 1000 ? '∞' : n.toFixed(1));
</script>

<template>
  <p class="muted note">
    You bring {{ data?.rules.raid?.MINE ?? 2 }} Pokémon; {{ data?.rules.raid?.ALLIES ?? 2 }} other trainers bring theirs. The boss is Lv{{
      data?.rules.raid?.LEVEL ?? 100
    }}
    with HP and damage scaled by its base-stat total. Damage doesn't carry over between raids and only a fast win counts, so this ranks your
    Pokémon by how fast they KO the boss alone, as long as they last {{ RAID_KO_MARGIN }} turns longer than that (extra survival adds
    nothing; one that would faint first ranks lower, by the share of the fight it lasts). The game's own suggested raid team beat our model
    before: check it against this list.
  </p>
  <p v-if="!save" class="muted">Load your save to get a team.</p>
  <template v-else-if="mu">
    <div class="opts"><PoolOptions /></div>
    <h4>Suggested for {{ mu.label }}</h4>
    <TeamGrid :members="top" />
    <h4>Your best against it</h4>
    <div class="rtable">
      <div class="rrow head muted"><span>Pokémon</span><span>Grade</span><span>Move</span><span>KO in</span><span>Faints in</span></div>
      <div v-for="x in ranked.slice(0, 15)" :key="x.mon.uid" class="rrow">
        <span class="who"
          ><img :src="spriteUrl(x.mon.id, !!x.mon.shiny)" alt="" /><span
            ><span v-if="x.mon.shiny" class="gold">✦</span>{{ x.sp.name }}
            <small class="muted"
              >Lv{{ x.mon.level }}{{ x.mon.rank ? ` R${x.mon.rank}` : ''
              }}<span v-if="x.rankUp" class="up" title="Weighed at rank V and Lv100: rank it up first"> ⇡R5</span
              ><span v-else-if="x.potential" class="up" title="Weighed at Lv100"> ⇡100</span></small
            >
            <PlaceIcon v-if="x.where !== 'pc'" :where="x.where" /></span
        ></span>
        <span :style="{ color: gradeColor(letter(x.grade)) }">{{ letter(x.grade) }} {{ Math.round(x.grade) }}</span>
        <span>{{ moveName(x.move) }}</span>
        <span>{{ rounds(x.kill) }}</span>
        <span
          :class="{ risk: x.die < x.kill + RAID_KO_MARGIN }"
          :title="x.die < x.kill + RAID_KO_MARGIN ? 'Could faint before the KO' : ''"
          >{{ rounds(x.die) }}</span
        >
      </div>
    </div>
  </template>
</template>

<style scoped>
.risk {
  color: var(--red);
}
.up {
  color: var(--green);
}
.opts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin: 14px 0 6px;
}
.note {
  font-size: var(--fs-caption);
  line-height: 1.3;
}
h4 {
  margin: 16px 0 8px;
  font-weight: 400;
  color: var(--muted);
  text-transform: uppercase;
  letter-spacing: 1px;
  font-size: var(--fs-caption);
}
.rrow {
  display: grid;
  grid-template-columns: 2fr 70px 1.2fr 60px 70px;
  gap: 8px;
  align-items: center;
  padding: 2px 0;
  border-bottom: 1px solid var(--line);
}
.rrow > span:nth-child(n + 4) {
  text-align: right;
}
.rrow.head {
  font-size: var(--fs-caption);
}
.who {
  display: flex;
  align-items: center;
  gap: 6px;
}
.who img {
  width: 30px;
  height: 30px;
  object-fit: contain;
}
</style>
