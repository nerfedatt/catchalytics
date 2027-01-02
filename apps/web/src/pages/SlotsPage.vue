<script setup lang="ts">
/**
 * Slot Budget: what a budget buys at each bet of the Game Corner's slot machine, from the public payout table only.
 * From the save it takes the money balance and nothing else: never the seed or the spin counters, or it would be predicting draws.
 */
import { computed, ref } from 'vue';
import { slotOdds, slotPlan, type SlotBet } from '@pokecatch/core';
import { useGameData } from '../composables/gameData.ts';
import { qNum, useQueryState, type QueryField } from '../composables/queryState.ts';
import { useSave } from '../composables/save.ts';

const { data } = useGameData();
const { save } = useSave();
const rules = computed(() => data.value?.rules.slots ?? null);

/** An amount you typed; null follows your save. */
const typed = ref<number | null>(null);
const saved = computed(() => save.value?.money ?? null);
const money = computed(() => typed.value ?? saved.value ?? 10_000_000);
const qTyped: QueryField<number | null> = {
  ref: typed,
  def: null,
  enc: (v) => (v == null ? '' : String(v)),
  dec: (s) => (s !== '' && Number.isFinite(Number(s)) ? Number(s) : null),
};
const keep = ref(0);
const goal = ref(0);
const maxSpins = ref(1500);
useQueryState({ money: qTyped, keep: qNum(keep, 0), goal: qNum(goal, 0), spins: qNum(maxSpins, 1500) });

const num = (n: number) => Math.round(n).toLocaleString('en');
const yen = (n: number) => `₽${num(n)}`;
const pct = (p: number) => (p >= 0.995 ? '> 99%' : p < 0.005 ? '< 1%' : `${Math.round(p * 100)}%`);

/** "34m", "2.5M", "800k" or "34,000,000". */
function parse(s: string): number | null {
  const m = /^(\d+(?:\.\d+)?)([kmb]?)$/i.exec(s.replace(/[\s,₽]/g, ''));
  return m ? Math.min(1e12, Math.round(+m[1] * { '': 1, k: 1e3, m: 1e6, b: 1e9 }[m[2].toLowerCase()]!)) : null;
}
function setField(field: { value: number }, e: Event) {
  const el = e.target as HTMLInputElement;
  field.value = el.value.trim() ? (parse(el.value) ?? field.value) : 0;
  el.value = num(field.value);
}
/** Emptying the box, or typing the save's own amount, goes back to the save. */
function setMoney(e: Event) {
  const el = e.target as HTMLInputElement;
  const n = el.value.trim() ? (parse(el.value) ?? money.value) : null;
  typed.value = n === saved.value ? null : n;
  el.value = num(money.value);
}
const fields = [
  { label: 'Money to keep (₽)', hint: 'Never spent on slots', ref: keep },
  { label: 'Coins you want', hint: '0 = no goal', ref: goal },
  { label: 'Most spins you’d play', hint: 'Small bets take many', ref: maxSpins },
];

const odds = computed(() => (rules.value ? slotOdds(rules.value) : null));
const plan = computed(() =>
  rules.value && odds.value
    ? slotPlan(rules.value, odds.value, { money: money.value, keep: keep.value, goal: goal.value, maxSpins: maxSpins.value })
    : null,
);
const betOf = (mult: number | null) => plan.value?.bets.find((b) => b.mult === mult) ?? null;
const picks = computed(() => {
  const out: { key: string; label: string; bet: SlotBet; text: string }[] = [];
  const safe = betOf(plan.value?.safe ?? null),
    jackpot = betOf(plan.value?.jackpot ?? null),
    forGoal = betOf(plan.value?.goal ?? null);
  if (safe)
    out.push({
      key: 'safe',
      label: '🛡 Play it safe',
      bet: safe,
      text: `8 runs in 10 end with ${num(safe.low)}–${num(safe.high)} coins`,
    });
  if (forGoal)
    out.push({
      key: 'goal',
      label: `🎯 Reach ${num(goal.value)} coins`,
      bet: forGoal,
      text: `${pct(forGoal.goal ?? 0)} chance before the money runs out`,
    });
  if (jackpot)
    out.push({
      key: 'jackpot',
      label: '🎰 Chase a jackpot',
      bet: jackpot,
      text: `${pct(jackpot.jackpot)} chance of at least one, worth ${num(jackpot.jackpotPay)} coins each`,
    });
  return out;
});
const pickIcons = (b: SlotBet) =>
  picks.value
    .filter((p) => p.bet.mult === b.mult)
    .map((p) => p.label.split(' ')[0])
    .join(' ');
/** What the goal costs on average, when that's more than the budget. */
const goalCost = computed(() => (odds.value ? goal.value * odds.value.perCoin : 0));
</script>

<template>
  <section class="panel">
    <div class="panel-head orange">🎰 Slot Budget <span class="aside">What your money buys at the Game Corner</span></div>
    <div class="panel-body">
      <p v-if="!data" class="muted">Loading the game data…</p>
      <p v-else-if="!rules || !odds || !plan" class="muted">This copy of the game data has no slot machine odds yet.</p>
      <template v-else>
        <div class="asks">
          <label class="ask">
            <span>Money you have (₽)</span>
            <input class="input" type="text" autocomplete="off" :value="num(money)" @change="setMoney" />
            <small v-if="saved == null" class="muted">You can type 34m or 800k</small>
            <small v-else-if="typed == null" class="muted">From your save</small>
            <button v-else type="button" class="link" @click="typed = null">Use my save: {{ yen(saved) }}</button>
          </label>
          <label v-for="f in fields" :key="f.label" class="ask">
            <span>{{ f.label }}</span>
            <input class="input" type="text" autocomplete="off" :value="num(f.ref.value)" @change="setField(f.ref, $event)" />
            <small class="muted">{{ f.hint }}</small>
          </label>
        </div>

        <p v-if="!picks.length" class="warn-box">{{ yen(plan.budget) }} to spend doesn't pay for a spin ({{ yen(rules.price) }}).</p>
        <template v-else>
          <div class="tiles">
            <div v-for="p in picks" :key="p.key" class="tile">
              <small class="muted">{{ p.label }}</small>
              <b>{{ yen(p.bet.price) }} a spin (×{{ p.bet.mult }})</b>
              <small>{{ p.text }}</small>
              <small class="muted">{{ num(p.bet.spins) }} spins, ≈ {{ num(p.bet.mean) }} coins on average</small>
            </div>
          </div>
          <p v-if="goal && goalCost > plan.budget" class="warn-box">
            {{ num(goal) }} coins cost {{ yen(goalCost) }} on average, more than the {{ yen(plan.budget) }} you'd spend: you'd need luck.
          </p>
          <p class="note">
            <b>When to stop:</b> {{ goal ? `at ${num(goal)} coins won, or ` : '' }}when you're down to {{ yen(money - plan.budget) }}. Don't
            raise the bet to win back a bad run: past spins change nothing about the next ones.
          </p>

          <div class="scroll">
            <table>
              <thead>
                <tr>
                  <th>Bet</th>
                  <th>Spins</th>
                  <th>Coins on average</th>
                  <th title="1 run in 10 ends below, 1 in 10 above">8 runs in 10</th>
                  <th>Jackpot chance</th>
                  <th>Jackpot pays</th>
                  <th v-if="goal">Reach goal</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="b in plan.bets" :key="b.mult" :class="{ dim: b.tooLong || !b.spins }">
                  <td>
                    {{ yen(b.price) }} <span class="muted">×{{ b.mult }}</span> {{ pickIcons(b) }}
                  </td>
                  <td :title="b.tooLong ? 'More spins than you said you would play' : ''">
                    {{ num(b.spins) }}{{ b.tooLong ? ' ⏳' : '' }}
                  </td>
                  <template v-if="b.spins">
                    <td>{{ num(b.mean) }}</td>
                    <td>{{ num(b.low) }}–{{ num(b.high) }}</td>
                    <td>{{ pct(b.jackpot) }}</td>
                    <td>{{ num(b.jackpotPay) }}</td>
                    <td v-if="goal">{{ pct(b.goal ?? 0) }}</td>
                  </template>
                  <td v-else :colspan="goal ? 5 : 4" class="muted">Costs more than your budget</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <p class="muted note">
          Every bet costs the same on average: {{ yen(odds.perCoin) }} a coin. Bigger bets only swing more, both ways. A jackpot (three 7s)
          comes once in {{ num(1 / odds.jackpot) }} spins on average. ⏳ = more spins than you'd play.
        </p>
        <p class="muted note">
          These are odds from the game's payout table, the same for every player. From your save this page reads your money and nothing
          else, never your account's seed, so it can't tell what your next spins will be: the game counts reading draws in advance as
          cheating.
        </p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.asks,
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(200px, 100%), 1fr));
  gap: 10px;
  margin-bottom: 12px;
}
.ask {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ask .input {
  width: 100%;
}
.link {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--yellow);
  font-size: var(--fs-caption);
  text-decoration: underline;
  cursor: pointer;
}
.tiles {
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
}
.tile {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 12px;
  border-radius: var(--r-md);
  border: 2px solid var(--line);
  background: var(--panel-2);
}
.tile b {
  font-size: var(--fs-title-sm);
}
.scroll {
  overflow-x: auto;
  margin-top: 12px;
}
table {
  border-collapse: collapse;
  width: 100%;
}
th,
td {
  padding: 4px 12px;
  border: 2px solid var(--line);
  text-align: right;
  white-space: nowrap;
}
th:first-child,
td:first-child {
  text-align: left;
}
tr.dim {
  opacity: 0.55;
}
.note {
  margin: 10px 0 0;
  font-size: var(--fs-caption);
  line-height: 1.3;
}
</style>
