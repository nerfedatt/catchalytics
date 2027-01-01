import { computed, ref, type Ref } from 'vue';
import type { GameData } from '@pokecatch/core';
import { live, liveBloc } from './extension.ts';
import { gameDay, useSave } from './save.ts';

// The game day, kept current: a page left open past midnight (Paris) moves on to the new day by itself.
const day = ref(gameDay());
const refresh = () => {
  const now = gameDay();
  if (now !== day.value) day.value = now;
};
setInterval(refresh, 30_000);
// Timers sleep in a background tab: look again as soon as it's back on screen.
document.addEventListener('visibilitychange', refresh);
window.addEventListener('focus', refresh);

/** Today's game day, updated when it changes. */
export const useToday = (): Ref<string> => day;

/** Where today's boss or type comes from: the game's screen (extension), or a run in the save dated today. */
export type TodaySource = 'game' | 'save';

/** Candy Factory's type today. Null when nothing dated today tells: never an earlier day's type. */
export function useTodayCandy() {
  const { save } = useSave();
  return computed<{ type: string; from: TodaySource } | null>(() => {
    const now = live.value.candy;
    if (now?.day === day.value) return { type: now.type, from: 'game' };
    const { last, run } = save.value?.candy ?? {};
    if (last?.day === day.value) return { type: last.type, from: 'save' };
    if (run?.day === day.value && run.type) return { type: run.type, from: 'save' };
    return null;
  });
}

/** Today's Pokéblock boss and taste. Null when nothing dated today tells: never an earlier day's boss. */
export function useTodayBloc(data: Ref<GameData | null>) {
  const { save } = useSave();
  return computed<{ id: number; taste: string | null; from: TodaySource } | null>(() => {
    const now = liveBloc(data.value, day.value);
    if (now) return { ...now, from: 'game' };
    const last = save.value?.bloc?.last;
    return last?.day === day.value ? { id: last.boss, taste: last.taste, from: 'save' } : null;
  });
}
