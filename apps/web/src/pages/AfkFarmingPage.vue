<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  CAPTURE_BERRIES,
  berryFarm,
  berryGoals,
  townBerry,
  moneyFarm,
  candyFactoryPay,
  dayCareCandy,
  eventPerDay,
  xpForNext as xpNext,
  xpFarm,
  xpForNext,
  shinyFarm,
  skyContext,
  slotOf,
  type RegionKey,
} from '@pokecatch/core';
import CheckBox from '../components/CheckBox.vue';
import ClockStrip from '../components/ClockStrip.vue';
import PageTabs from '../components/PageTabs.vue';
import RegionChip from '../components/RegionChip.vue';
import PixelSelect from '../components/PixelSelect.vue';
import type { PixelOption } from '../ui.ts';
import { itemUrl, speciesById, spriteUrl, useGameData } from '../composables/gameData.ts';
import { useTeamPace } from '../composables/pace.ts';
import { qEnum, useQueryState } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const candyPerDay = computed(() => (data.value && save.value ? eventPerDay(data.value, save.value, 'candy') : 1));
const TABS = ['money', 'xp', 'candy', 'berries', 'shiny'] as const;
const { pace, teamPace, simulating } = useTeamPace(data);
/** Per chapter from your team's lap sim; your measured pace everywhere until the sim is done. */
const msPerKo = computed(() => teamPace.value?.msPerKo ?? pace.value.msPerKo);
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

const RAZZ: PixelOption<string>[] = [
  { value: 'none', label: 'No berry' },
  { value: 'razz-berry', label: 'Razz (×1.25)', img: itemUrl('razz-berry') },
  { value: 'golden-razz-berry', label: 'Golden Razz (×1.5)', img: itemUrl('golden-razz-berry') },
];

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

// ---- Berries ----
const goals = computed(() => (data.value && save.value ? berryGoals(data.value, save.value, now.value) : []));
const itemName = (k: string) => data.value?.itemNames[k] ?? k;
const findable = computed(() => [
  ...new Set((data.value?.hunt?.berries?.table ?? []).map(([, k]) => k).filter((k) => k.endsWith('-berry'))),
]);
const berryOptions = computed<PixelOption<string>[]>(() =>
  findable.value.map((k) => ({ value: k, label: `${itemName(k)} (${save.value?.items?.[k] ?? 0} in bag)`, img: itemUrl(k) })),
);
const berry = ref('starf-berry');
const BERRY_SORT: PixelOption<'fight' | 'lap' | 'hour'>[] = [
  { value: 'hour', label: 'Per hour (your team)' },
  { value: 'fight', label: 'Per fight' },
  { value: 'lap', label: 'Per lap' },
];
const berrySort = ref<'fight' | 'lap' | 'hour'>('hour');
const berryRows = computed(() => {
  if (!data.value || !save.value) return [];
  const rows = berryFarm(data.value, save.value, berry.value, msPerKo.value).filter((r) => (showLocked.value || !r.locked) && !r.gated);
  const key = {
    fight: (r: (typeof rows)[number]) => r.perFight,
    lap: (r: (typeof rows)[number]) => r.perLap,
    hour: (r: (typeof rows)[number]) => r.perHour ?? -1,
  }[berrySort.value];
  return rows.sort((a, b) => key(b) - key(a));
});
const town = computed(() => (data.value ? townBerry(data.value, berry.value) : { perEvent: 0, perHourMax: 0 }));
const per100 = (n: number) => (n * 100).toFixed(n * 100 >= 10 ? 0 : n * 100 >= 1 ? 1 : 2);

// ---- Money ----
const pct = (n: number) => `${Math.round(n * 1000) / 10}%`;
const lansat = ref(true);
/** Away (page closed): the offline catch-up skips every leader. Page open: they're fought. */
const away = ref(true);
const AWAY_TIP =
  'Away: the game catches up when you come back, and skips every leader (gym leaders, Elite Four, Champion). Untick it for a page left open, where they are fought.';
const AWAY_NOTE =
  "A League is one loop: its Elite Four and Champion chapters play one after another, then start again (a loss sends you back to the first). Away (page closed), the game skips every leader, here and in every chapter; before a region's League is won, its loop then restarts the first chapter.";
const leagueTag = (r: { league: boolean; chapters?: number[] }) =>
  r.league ? `League${r.chapters ? ` · ${r.chapters.length} chapters` : ''}` : '';
const lansatOn = computed(() => (buffs.value.money?.until ?? 0) > now.value);
const lansatStock = computed(() => save.value?.items?.['lansat-berry'] ?? 0);
const MONEY_SORT: PixelOption<'fight' | 'lap' | 'hour'>[] = [
  { value: 'fight', label: '₽ per fight' },
  { value: 'lap', label: '₽ per lap' },
  { value: 'hour', label: '₽ per hour (your pace)' },
];
const moneySort = ref<'fight' | 'lap' | 'hour'>('fight');
const money = computed(() => {
  if (!data.value?.hunt || !save.value) return [];
  const rows = moneyFarm(data.value, save.value, { lansat: lansat.value, msPerKo: msPerKo.value, away: away.value }).filter(
    (r) => showLocked.value || !r.locked,
  );
  const key = {
    fight: (r: (typeof rows)[number]) => r.perFight,
    lap: (r: (typeof rows)[number]) => r.perLap,
    hour: (r: (typeof rows)[number]) => r.perHour ?? -1,
  }[moneySort.value];
  return rows.sort((a, b) => key(b) - key(a));
});
// ---- XP ----
const pinap = ref(true);
const pinapOn = computed(() => (buffs.value.xp?.until ?? 0) > now.value);
const pinapStock = computed(() => save.value?.items?.['pinap-berry'] ?? 0);
const XP_SORT: PixelOption<'ko' | 'lap' | 'hour'>[] = [
  { value: 'ko', label: 'XP per KO' },
  { value: 'lap', label: 'XP per lap' },
  { value: 'hour', label: 'XP per hour (your pace)' },
];
const xpSort = ref<'ko' | 'lap' | 'hour'>('ko');
const xpf = computed(() =>
  data.value?.hunt && save.value ? xpFarm(data.value, save.value, { pinap: pinap.value, msPerKo: msPerKo.value, away: away.value }) : null,
);
const xpRows = computed(() => {
  const rows = (xpf.value?.rows ?? []).filter((r) => showLocked.value || !r.locked);
  const key = {
    ko: (r: (typeof rows)[number]) => r.perKo,
    lap: (r: (typeof rows)[number]) => r.perLap,
    hour: (r: (typeof rows)[number]) => r.perHour ?? -1,
  }[xpSort.value];
  return [...rows].sort((a, b) => key(b) - key(a));
});
const num = (n: number) => Math.round(n).toLocaleString('en');
const big = (n: number) => (n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(1) : n.toFixed(2));
/** Your team against the top reached loop: laps to each member's next level (Lv100 gets nothing). */
const xpTeam = computed(() => {
  const sv = save.value,
    f = xpf.value;
  if (!sv || !f || !data.value) return { best: null, mons: [] };
  const best = f.rows.filter((r) => !r.locked).sort((a, b) => b.perKo - a.perKo)[0] ?? null;
  const mons = (sv.team ?? []).map((uid) => sv.mons.find((m) => m.uid === uid)).filter((m) => !!m);
  return {
    best,
    mons: mons.map((m) => {
      const buddy = sv.buddy?.uid === m.uid;
      const need = m.level >= 100 ? 0 : xpForNext(data.value!, m.level, m.rank ?? 0) * f.regionXp - (m.xp ?? 0);
      const perLap = (best?.perLap ?? 0) * (buddy ? (data.value!.rules.xp?.buddy ?? 1.3) : 1);
      return { ...m, buddy, laps: m.level >= 100 || !perLap ? null : need / perLap };
    }),
  };
});
// ---- Candy XP ----
const candyRun = computed(
  () => (save.value as { candy?: { best?: number; last?: { floor?: number; day?: string; got?: Record<string, number> } } } | null)?.candy,
);
const cfRows = computed(() => {
  if (!data.value) return [];
  const best = candyRun.value?.best ?? 0,
    last = candyRun.value?.last?.floor ?? 0;
  const floors = [...new Set([last, best, best + 5, best + 10].filter((f) => f > 0))].sort((a, b) => a - b);
  return floors.map((f) => ({ ...candyFactoryPay(data.value!, f), last: f === last, best: f === best }));
});
const dayCare = computed(() => (data.value && save.value ? dayCareCandy(data.value, save.value) : null));
const bigPrice = computed(() => data.value?.rules.xp?.prices?.['exp-candy-big'] ?? 96000);
/** Best reached money loop (with your Lansat choice) and best XP loop, per hour at your pace. */
const bestMoney = computed(
  () => money.value.filter((r) => !r.locked && r.perHour).sort((a, b) => (b.perHour ?? 0) - (a.perHour ?? 0))[0] ?? null,
);
const bestXp = computed(
  () => (xpf.value?.rows ?? []).filter((r) => !r.locked && r.perHour).sort((a, b) => (b.perHour ?? 0) - (a.perHour ?? 0))[0] ?? null,
);
const bigOf = (xp: number) => xp / (xpf.value?.bigXp ?? 810000);
/**
 * Best loop for both at once, in Big candies an hour: battle XP for each team member still levelling (buddy ×1.3) plus the
 * loop's money spent on Big for one Pokémon. `w` is the levelling members' XP weight (one each, the buddy 1.3).
 */
const bestFor = (w: number) => {
  const xpBy = new Map((xpf.value?.rows ?? []).filter((r) => !r.locked && r.perHour).map((r) => [r.chapter, r]));
  const moneyBy = new Map(money.value.filter((r) => !r.locked && r.perHour).map((r) => [r.chapter, r]));
  let best: { name: string; region: RegionKey; xpBig: number; moneyBig: number; total: number } | null = null;
  for (const ch of new Set([...xpBy.keys(), ...moneyBy.keys()])) {
    const x = xpBy.get(ch),
      m = moneyBy.get(ch);
    const xpBig = bigOf(x?.perHour ?? 0),
      moneyBig = (m?.perHour ?? 0) / bigPrice.value;
    const total = w * xpBig + moneyBig;
    const r = (x ?? m)!;
    if (!best || total > best.total) best = { name: r.name, region: r.region, xpBig, moneyBig, total };
  }
  return best;
};
const buddyXp = computed(() => data.value?.rules.xp?.buddy ?? 1.3);
/** Your team's levelling members (below Lv100), and the best loop for them. */
const mixTeam = computed(() => {
  const lv = xpTeam.value.mons.filter((m) => m.level < 100);
  const w = lv.reduce((a, m) => a + (m.buddy ? buddyXp.value : 1), 0);
  return { n: lv.length, buddy: lv.some((m) => m.buddy), best: bestFor(w) };
});
const berriesOn = computed(() => {
  const on = [pinap.value && 'Pinap', lansat.value && 'Lansat'].filter(Boolean);
  return on.length ? ` (${on.join(' + ')})` : '';
});
/** The best loop for 1 to 6 levelling members (no buddy), grouped where it doesn't change. */
const mixByCount = computed(() => {
  const out: { from: number; to: number; name: string }[] = [];
  for (let n = 1; n <= 6; n++) {
    const b = bestFor(n),
      name = b && `${b.name} (${b.region[0].toUpperCase()}${b.region.slice(1)})`;
    if (!name) continue;
    const last = out[out.length - 1];
    if (last?.name === name && last.to === n - 1) last.to = n;
    else out.push({ from: n, to: n, name });
  }
  return out;
});
/** Rare Candy vs Big candies: one level at (level, rank) in Big candies (the region cancels out). */
const RC_LEVELS = [70, 75, 80, 85, 90, 95, 99];
const rcValue = (L: number, r: number) =>
  data.value
    ? xpNext(data.value, L, r) / ((data.value.rules.xp?.candies['exp-candy-big'] ?? 1e6) * (data.value.rules.xp?.candyMult ?? 0.6))
    : 0;
const yen = (n: number) => `₽${Math.round(n).toLocaleString('en')}`;
const mins = (ms: number) => (ms >= 3_600_000 ? `${(ms / 3_600_000).toFixed(1)} h` : `${(ms / 60_000).toFixed(1)} min`);
</script>

<template>
  <PageTabs
    v-model="tab"
    title="AFK Farming"
    icon="🧭"
    color="green"
    :tabs="[
      { key: 'money', label: 'Money' },
      { key: 'xp', label: 'XP' },
      { key: 'candy', label: 'Candy XP' },
      { key: 'berries', label: 'Berries' },
      { key: 'shiny', label: 'Shiny farm' },
    ]"
  >
    <p v-if="!data?.hunt" class="muted">Game data has no spawn tables: run <code>npm run extract</code>.</p>
    <p v-else-if="!save" class="muted">Load your save to see where to farm.</p>
    <template v-else>
      <ClockStrip :now="now">
        <span
          class="chip"
          :title="
            pace.measured
              ? 'Measured between two of your saves at this speed: time played and away over foes knocked out (heals, item finds and catches included).'
              : 'Not measured yet: load your save again after an hour or more of looping at the same speed. Until then, a pace measured on a ×4 save.'
          "
          >⏱ {{ (pace.msPerKo / 1000).toFixed(1) }} s a KO in {{ data.hunt.chapters[pace.chapter]?.name ?? '?' }} (×{{ pace.speed
          }}{{ pace.measured ? `, from your saves: ${num(pace.kos ?? 0)} KOs in ${(pace.hours ?? 0).toFixed(1)} h` : ', default' }})</span
        >
        <span
          class="chip"
          title="Your team simulated against each chapter's foes (our own random numbers): the actions a KO takes there. Other steps (battle starts, catches, heals, finds, travel) come from your measured pace."
          >{{
            teamPace
              ? `⚔ Lap sim for your team: ${teamPace.overhead.toFixed(1)} steps + its attacks a KO, ${(teamPace.step / 1000).toFixed(2)} s a step`
              : simulating
                ? '⚔ Simulating your team…'
                : '⚔ No team in your save: one pace for every chapter'
          }}</span
        >
      </ClockStrip>

      <template v-if="tab === 'money'">
        <div class="strip">
          <CheckBox v-model="lansat" class="chip">Lansat berry (money ×{{ data.hunt.money?.lansat }})</CheckBox>
          <CheckBox v-model="away" class="chip" :title="AWAY_TIP">Away (page closed)</CheckBox>
          <label class="muted small"
            >Rank by
            <PixelSelect v-model="moneySort" :options="MONEY_SORT" />
          </label>
          <CheckBox v-model="showLocked" class="muted small">Chapters not reached</CheckBox>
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
          }}. Trainer levels are averaged, so a lap is ≈. ₽ per fight ranks loops of different lengths; ₽ per hour uses your pace (above).
          {{ AWAY_NOTE }}
        </p>
        <div class="rows">
          <div v-for="(r, i) in money.slice(0, 30)" :key="r.chapter" class="row farm" :class="{ dim: r.locked }">
            <div class="rank">#{{ i + 1 }}</div>
            <div class="who">
              <b>{{ r.name }}</b>
              <small class="muted"><RegionChip :region="r.region" />{{ leagueTag(r) }}</small>
            </div>
            <div class="where">
              <div class="small">
                <b class="pct">≈ {{ yen(r.perLap) }}</b> a lap ({{ yen(r.fromTrainers) }} trainers + {{ yen(r.fromLeaders) }} leaders) ·
                <b>{{ r.trainers }}</b> trainer + {{ r.wild }} wild fights
                <template v-if="r.lapMs">
                  · lap ≈ {{ mins(r.lapMs) }} → <b class="pct">{{ yen(r.perHour ?? 0) }}/h</b></template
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

      <template v-else-if="tab === 'xp'">
        <div class="strip">
          <CheckBox v-model="pinap" class="chip">Pinap berry (XP ×{{ data.hunt.berries?.buffs['pinap-berry']?.mult }})</CheckBox>
          <CheckBox v-model="away" class="chip" :title="AWAY_TIP">Away (page closed)</CheckBox>
          <label class="muted small"
            >Rank by
            <PixelSelect v-model="xpSort" :options="XP_SORT" />
          </label>
          <CheckBox v-model="showLocked" class="muted small">Chapters not reached</CheckBox>
          <span class="grow" />
          <span class="muted small"
            >Pinap in bag: <b>{{ pinapStock }}</b>{{ pinapOn ? ' · active now' : '' }}</span
          >
        </div>
        <p class="muted small">
          Every team member gets the <b>full</b> XP of each KO (it isn't split), ×{{ data.rules.xp?.active }} if it fought, ×{{
            data.rules.xp?.buddy
          }}
          for your buddy. A KO's XP depends only on the foe: its level (about L<sup>2.4</sup>), its species, ×1.5 for a trainer's Pokémon,
          and ×2–2.4 for League trainers. Your level and region don't change it, so high-level foes win; but a level costs more in later
          regions (×{{ xpf?.regionXp }} in <RegionChip :region="xpf?.region" />), so laps are also shown in Big Exp. Candies ({{
            num(xpf?.bigXp ?? 0)
          }}
          XP each there). A Pokémon at Lv100 gains nothing: put the ones you want to level in the team. Levels and species are averaged, so
          a lap is ≈. Events, the Tower and Elite fights give no XP. {{ AWAY_NOTE }}
        </p>
        <div v-if="xpTeam.best" class="team-xp">
          <span class="muted small"
            >Your team on <b>{{ xpTeam.best.name }}</b> (best reached loop per KO):</span
          >
          <span v-for="m in xpTeam.mons" :key="m.uid" class="chip mon-chip" :class="{ dim: m.laps == null }">
            <img :src="spriteUrl(m.id)" alt="" loading="lazy" />{{ nameOf(m.id) }}{{ m.shiny ? ' ✨' : '' }} · Lv{{ m.level
            }}{{ m.buddy ? ' · buddy' : '' }}
            <b v-if="m.laps != null" class="pct"> · next level in {{ m.laps < 1 ? '<1' : big(m.laps) }} lap{{ m.laps > 1 ? 's' : '' }}</b>
            <span v-else class="muted"> · maxed</span>
          </span>
        </div>
        <div class="rows">
          <div v-for="(r, i) in xpRows.slice(0, 30)" :key="r.chapter" class="row farm" :class="{ dim: r.locked }">
            <div class="rank">#{{ i + 1 }}</div>
            <div class="who">
              <b>{{ r.name }}</b>
              <small class="muted"><RegionChip :region="r.region" />{{ leagueTag(r) }}</small>
            </div>
            <div class="where">
              <div class="small">
                <b class="pct">≈ {{ num(r.perLap) }} XP</b> a lap each ({{ num(r.fromTrainers) }} trainers + {{ num(r.fromWild) }} wild) ·
                <b>{{ big(r.bigPerLap) }}</b> Big candies · {{ Math.round(r.kos * 10) / 10 }} KOs
                <template v-if="r.lapMs">
                  · lap ≈ {{ mins(r.lapMs) }} → <b class="pct">{{ num(r.perHour ?? 0) }} XP/h</b></template
                >
              </div>
            </div>
            <div class="score">
              {{ xpSort === 'lap' ? num(r.perLap) : xpSort === 'hour' ? (r.perHour ? num(r.perHour) : '–') : num(r.perKo)
              }}<small class="muted"> {{ xpSort === 'lap' ? '/lap' : xpSort === 'hour' ? '/h' : '/KO' }}</small>
            </div>
          </div>
        </div>
        <h3>Candy XP</h3>
        <p class="muted small">
          Battle XP isn't the only way. Big Exp. Candies from the Poké Mart cost ₽96,000 for {{ num(xpf?.bigXp ?? 0) }} XP here, the
          cheapest XP for money (sell S candies, buy Big). The Day Care's boarders give their family 1 candy every 5 min (×5 if shiny),
          split among the family members below Lv100. Rare Candies are worth most on the top levels: one level whatever it costs.
        </p>
      </template>

      <template v-else-if="tab === 'candy'">
        <h3>Candy Factory ({{ candyPerDay > 1 ? `${candyPerDay} runs a day, each paid in full` : 'once a day' }})</h3>
        <p class="muted small">
          Every 5th floor is a candy stop: candies worth the XP of one level at that floor's foe level (Lv80 → 99), XL below Lv90 and Big
          from there, then ×{{ 1 + (data.rules.candy?.OVER_PAY ?? 0) }} every 5 floors past floor {{ data.rules.candy?.CURVE.at(-1)?.[0] }}.
          {{ data.rules.candy?.SB_N }} Rare Candies at floor {{ data.rules.candy?.SB_AT }} and every
          {{ data.rules.candy?.SB_EVERY }} after<template v-if="data.rules.candy?.SB_SLOW">
            up to floor {{ data.rules.candy.SB_SLOW }}, then every {{ data.rules.candy.SB_SLOW_EVERY }}</template
          ><template v-if="data.rules.candy?.SB_DAY"
            >, {{ data.rules.candy.SB_DAY }} a day at most (then that stop pays its candies twice)</template
          ><template v-else>, no daily cap</template>. So the deep floors are where it pays: each 5 floors past
          {{ data.rules.candy?.CURVE.at(-1)?.[0] }} pays {{ Math.round((data.rules.candy?.OVER_PAY ?? 0) * 100) }}% more than the last. The
          team and floor you can reach: see <RouterLink to="/candy">Candy Factory</RouterLink>.
        </p>
        <div class="rows">
          <div v-for="r in cfRows" :key="r.floor" class="row cf" :class="{ now: r.last }">
            <div class="who">
              <b>Floor {{ r.floor }}</b>
              <small class="muted">{{
                r.last ? 'your last run' : r.best ? 'your best' : `best +${r.floor - (candyRun?.best ?? 0)}`
              }}</small>
            </div>
            <div class="where candies small">
              <span
                ><img class="item" :src="itemUrl('rare-candy')" alt="" /><b>{{ r.rare }}</b> Rare</span
              >
              <span
                ><img class="item" :src="itemUrl('exp-candy-xl')" alt="" /><b>{{ r.xl }}</b> XL</span
              >
              <span
                ><img class="item" :src="itemUrl('exp-candy-big')" alt="" /><b>{{ r.big }}</b> Big</span
              >
            </div>
            <div class="score">
              {{ big(r.bigEq) }}<small class="muted"> Big + {{ r.rare }} Rare</small>
            </div>
          </div>
        </div>

        <h3>Day Care family candy (always on, offline too)</h3>
        <p class="muted small">
          Each boarder gives its family 1 candy every 5 min, ×5 if shiny (60 an hour). Ditto and supports give none; your EXP supports'
          bonus is counted (see <RouterLink class="link" to="/daycare">Day Care</RouterLink> for the best ones). They're split evenly
          between the family members below Lv100 you own (team, PC and Day Care), and a candy is worth more to a higher-level member (3 ×
          its level's base XP), so a shiny boarder takes a whole family from Lv50 to 100 in a day or less. Once they're all Lv100 the
          candies are wasted: swap in a shiny of a family you're levelling.
        </p>
        <div class="rows">
          <div v-for="f in dayCare?.families ?? []" :key="f.ids[0]" class="row dc" :class="{ dim: !f.members.length }">
            <div class="who">
              <span v-for="b in f.boarders" :key="b.uid"
                ><img class="sprite-sm" :src="spriteUrl(b.id)" alt="" />{{ nameOf(b.id) }}{{ b.shiny ? ' ✨' : '' }}</span
              >
              <small class="muted">{{ f.candiesPerHour }} candies/h</small>
            </div>
            <div class="where small">
              <span v-if="!f.members.length" class="warn-text">Every member is Lv100: these candies go nowhere. Board another family.</span>
              <span v-for="m in f.members" :key="m.uid" class="chip mon-chip"
                ><img :src="spriteUrl(m.id)" alt="" loading="lazy" />{{ nameOf(m.id) }}{{ m.shiny ? ' ✨' : '' }} Lv{{ m.level
                }}{{ m.rank ? ` R${m.rank}` : '' }} ({{ m.where }}) ·
                <b class="pct">{{ m.hoursTo100 != null ? `Lv100 in ${m.hoursTo100} h` : `+${m.levelsPerDay.toFixed(1)} Lv/day` }}</b></span
              >
            </div>
          </div>
          <p v-if="!dayCare?.families.length" class="muted small">No boarders: the Day Care gives no family candy right now.</p>
        </div>
        <template v-if="dayCare?.hints.length">
          <p class="muted small">
            Shinies you could board next: families with a high-rank member below Lv100 first (a level costs ×1.5 per rank, and a candy gives
            the same XP whatever the rank), then the most members still levelling:
          </p>
          <div class="team-xp">
            <span v-for="h in dayCare.hints" :key="h.uid" class="chip mon-chip"
              ><img :src="spriteUrl(h.id)" alt="" loading="lazy" />{{ nameOf(h.id) }} ✨<b v-if="h.rank" class="pct">
                · R{{ h.rank }} at Lv{{ h.rankLevel }}</b
              >
              · {{ h.members }} below Lv100 (lowest Lv{{ h.lowest }})</span
            >
          </div>
        </template>

        <h3>Money into Big candies, or battle XP?</h3>
        <p class="muted small">
          Big Exp. Candies cost {{ yen(bigPrice) }} at the Poké Mart for {{ num(xpf?.bigXp ?? 0) }} XP here: the cheapest XP money buys
          (sell S candies, buy Big). Candy XP goes to one Pokémon of your choice; battle XP goes in full to each of your 6 team members
          below Lv100. So the best loop for both depends on how many team members still level: with several, battle XP wins; with one, a
          loop that pays well in both.
        </p>
        <div class="rows">
          <div v-if="bestMoney" class="row cmp">
            <div class="who">
              <b>Farm money, buy Big</b><small class="muted">{{ bestMoney.name }}</small>
            </div>
            <div class="where small">
              {{ yen(bestMoney.perHour ?? 0) }}/h at your pace{{ lansat ? ' (Lansat)' : '' }} → Big candies for one Pokémon
            </div>
            <div class="score">{{ big((bestMoney.perHour ?? 0) / bigPrice) }}<small class="muted"> Big/h</small></div>
          </div>
          <div v-if="bestXp" class="row cmp">
            <div class="who">
              <b>Farm battle XP</b><small class="muted">{{ bestXp.name }}</small>
            </div>
            <div class="where small">
              {{ num(bestXp.perHour ?? 0) }} XP/h at your pace{{ pinap ? ' (Pinap)' : '' }}, for each team member
            </div>
            <div class="score">{{ big(bigOf(bestXp.perHour ?? 0)) }}<small class="muted"> Big/h each</small></div>
          </div>
          <div v-if="mixTeam.best" class="row cmp">
            <div class="who">
              <b>Both, for your team</b><small class="muted"><RegionChip :region="mixTeam.best.region" />{{ mixTeam.best.name }}</small>
            </div>
            <div class="where small">
              <div>
                {{ mixTeam.n }} team member{{ mixTeam.n === 1 ? '' : 's' }} below Lv100{{ mixTeam.buddy ? ` (buddy ×${buddyXp})` : '' }} ×
                {{ big(mixTeam.best.xpBig) }} Big/h of battle XP each + {{ big(mixTeam.best.moneyBig) }} Big/h in money{{ berriesOn }}
              </div>
              <div class="muted">
                Best loop by members levelling:
                <template v-for="(g, i) in mixByCount" :key="g.from"
                  >{{ i ? ' · ' : '' }}<b>{{ g.from === g.to ? g.from : `${g.from}–${g.to}` }}</b
                  >: {{ g.name }}</template
                >
              </div>
            </div>
            <div class="score">{{ big(mixTeam.best.total) }}<small class="muted"> Big/h</small></div>
          </div>
          <div class="row cmp">
            <div class="who"><b>Your money now</b></div>
            <div class="where small">{{ yen(save.money ?? 0) }} buys</div>
            <div class="score">{{ num((save.money ?? 0) / bigPrice) }}<small class="muted"> Big</small></div>
          </div>
        </div>

        <h3>Rare Candy or Big candies?</h3>
        <p class="muted small">
          A Rare Candy is one level, whatever it costs; a level costs ×1.5 per rank. In Big candies, one level is worth (the region cancels
          out):
        </p>
        <table class="rc">
          <thead>
            <tr>
              <th>Level</th>
              <th v-for="r in 6" :key="r">R{{ r - 1 }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="L in RC_LEVELS" :key="L">
              <td>Lv{{ L }} → {{ L + 1 }}</td>
              <td v-for="r in 6" :key="r">{{ big(rcValue(L, r - 1)) }}</td>
            </tr>
          </tbody>
        </table>
        <p class="muted small">
          In the Battle Tower shop a Rare Candy costs 100 BP and a Big 50 BP: the Rare Candy is the better buy wherever one level is worth
          over 2 Big candies. Save Rare Candies for the last levels of ranked Pokémon, and use Big candies below.
        </p>
      </template>

      <template v-else-if="tab === 'berries'">
        <h3>Eat for your goal</h3>
        <p class="muted small">
          Each berry lasts {{ data.hunt.berries?.buffMin }} min; eating the same one again stacks it, up to
          {{ data.hunt.berries?.buffStack }}. A different berry of the same kind replaces it. Nanab, Enigma and their kind don't work in
          events, legend zones or the League.
        </p>
        <div class="rows">
          <div v-for="g in goals" :key="g.key" class="row goal">
            <div class="who">
              <b>{{ g.goal }}</b>
            </div>
            <div class="berry-cards">
              <div v-for="(b, i) in g.berries" :key="b.key" class="berry-card" :class="{ dim: i > 0 && g.key !== 'shiny', on: !!b.active }">
                <img class="berry-img" :src="itemUrl(b.key)" alt="" />
                <div class="berry-txt">
                  <b>{{ itemName(b.key) }}</b>
                  <span>{{ b.effect }}</span>
                  <span class="small">
                    <span :class="b.stock ? 'muted' : 'warn-text'">{{ b.stock }} in bag</span>
                    <span v-if="b.active" class="when live"> · active until {{ timeOf(b.active) }}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <h3>Where to find</h3>
        <div class="strip">
          <label class="muted small"
            >Berry
            <PixelSelect v-model="berry" :options="berryOptions" />
          </label>
          <label class="muted small"
            >Rank by
            <PixelSelect v-model="berrySort" :options="BERRY_SORT" />
          </label>
          <CheckBox v-model="showLocked" class="muted small">Chapters not reached</CheckBox>
        </div>
        <p class="muted small">
          A route with an item has a find on {{ pct(data.hunt.berries?.find ?? 0) }} of your passes: a draw among money, a stone and the
          berries you have enough badges for in that region. Per hour uses your team's lap sim (above): how fast it clears each loop's foes.
          Town events: at most one every {{ Math.round((data.hunt.berries?.town.everyMs ?? 0) / 60000) }} min, {{ pct(town.perEvent) }} of
          them this berry (≤ {{ town.perHourMax.toFixed(2) }} an hour), on any loop with a town.
          <template v-if="berry === 'starf-berry'">Starf also comes from the Underground from floor 75.</template>
        </p>
        <div class="rows">
          <div v-for="(r, i) in berryRows.slice(0, 25)" :key="r.chapter" class="row farm" :class="{ dim: r.locked }">
            <div class="rank">#{{ i + 1 }}</div>
            <div class="who">
              <b>{{ r.name }}</b>
              <small class="muted"><RegionChip :region="r.region" /></small>
            </div>
            <div class="where">
              <div class="small">
                <b>{{ r.itemRoutes }}</b> item routes · {{ r.fights }} fights a lap · <b class="pct">{{ r.perLap.toFixed(3) }}</b> a lap (≈
                1 per {{ r.perLap > 0 ? Math.round(1 / r.perLap) : '∞' }} laps)
                <template v-if="r.lapMs">
                  · lap ≈ {{ mins(r.lapMs) }} → <b class="pct">{{ (r.perHour ?? 0).toFixed(2) }}/h</b></template
                >
              </div>
            </div>
            <div v-if="berrySort === 'hour'" class="score">
              {{ r.perHour ? r.perHour.toFixed(2) : '–' }}<small class="muted"> an hour</small>
            </div>
            <div v-else-if="berrySort === 'lap'" class="score">{{ r.perLap.toFixed(3) }}<small class="muted"> a lap</small></div>
            <div v-else class="score">{{ per100(r.perFight) }}<small class="muted"> per 100 fights</small></div>
          </div>
          <p v-if="!berryRows.length" class="muted">Not found on any route you've reached.</p>
        </div>
      </template>

      <template v-else>
        <div class="strip">
          <CheckBox v-model="starf" class="chip">Starf berry (shiny ×2)</CheckBox>
          <label class="muted small"
            >Capture
            <PixelSelect v-model="razz" :options="RAZZ" />
          </label>
          <CheckBox v-model="showLocked" class="muted small">Chapters not reached</CheckBox>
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
                ><RegionChip :region="r.region" />{{ r.dexBonus ? 'dex ×2 · ' : '' }}1 in {{ Math.round(1 / r.rate) }} a wild fight</small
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
.strip > label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.grow {
  flex: 1;
}
.small {
  font-size: var(--fs-caption);
}
.link {
  text-decoration: underline;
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
.where.candies {
  flex-direction: row;
  align-items: center;
  gap: 18px;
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
  .slots {
    flex-flow: row wrap;
    align-items: flex-start;
    gap: 2px 10px;
  }
  .slots .when {
    margin-left: 0;
  }
  .strip .chip {
    height: auto;
    min-height: 34px;
    white-space: normal;
  }
}
</style>
