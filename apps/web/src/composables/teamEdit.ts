import { computed, ref, shallowRef, watch } from 'vue';
import { teamFits, type GameData } from '@pokecatch/core';
import { roman, type PixelOption } from '../ui.ts';
import { spriteUrl } from './gameData.ts';
import type { OwnedMon } from './sim.ts';

/** Teams you saved, by page and boss (`saveKey`): save uids, kept in this browser. */
const SAVED_KEY = 'pctk.savedTeams';
const savedAll = ref<Record<string, string[]>>(
  (() => {
    try {
      const v = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  })(),
);
const keepSaved = () => {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify(savedAll.value));
  } catch {
    // Storage full or blocked: kept for this visit only.
  }
};

/**
 * Hand edits of a suggested team, as on the Underground bays: pick another Pokémon for any slot, the team is re-checked
 * after a short pause (late answers dropped).
 * - `suggested`: the suggestion's members (save uids in `key`); a new suggestion resets the edits.
 * - `saveKey`: where `save` keeps the team (page and boss). A saved team is shown instead of the suggestion, so the
 *   page can skip its team search (`saved` is set) and only check it; `optimize` drops it and goes back to the suggestion.
 */
export function useTeamEdit<R>(
  suggested: () => readonly { key: string }[] | null | undefined,
  check: (uids: string[]) => Promise<R | null>,
  saveKey: () => string | null = () => null,
) {
  const keys = () => (suggested() ?? []).map((w) => w.key);
  const saved = computed(() => {
    const k = saveKey();
    return (k && savedAll.value[k]) || null;
  });
  const base = () => saved.value ?? keys();
  const edit = ref<string[]>([...base()]);
  watch([suggested, saved], () => (edit.value = [...base()]));
  /** Changed since the suggestion or the saved team. */
  const edited = computed(() => edit.value.join() !== base().join());
  /** Not the suggestion (an edit, or a saved team): its numbers come from the check. */
  const offSuggestion = computed(() => edit.value.length > 0 && edit.value.join() !== keys().join());
  const result = shallowRef<R | null>(null);
  const checking = ref(false);
  const error = ref('');
  let gen = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const runCheck = () => {
    const id = ++gen;
    clearTimeout(timer);
    result.value = null;
    error.value = '';
    checking.value = offSuggestion.value;
    if (!offSuggestion.value) return;
    timer = setTimeout(async () => {
      try {
        const r = await check(edit.value);
        if (id === gen) result.value = r;
      } catch (e) {
        if (id === gen) error.value = (e as Error).message;
      } finally {
        if (id === gen) checking.value = false;
      }
    }, 300);
  };
  watch(edit, runCheck, { immediate: true });
  /** Keep the team shown for this page and boss. */
  const save = () => {
    const k = saveKey();
    if (!k || !edit.value.length) return;
    savedAll.value = { ...savedAll.value, [k]: [...edit.value] };
    keepSaved();
  };
  /** Back to the suggestion, dropping a saved team (the page runs its search again when it has none). */
  const optimize = () => {
    const k = saveKey();
    if (k && savedAll.value[k]) {
      const { [k]: _drop, ...rest } = savedAll.value;
      savedAll.value = rest;
      keepSaved();
    }
    edit.value = keys();
  };
  /** Put `uid` in slot `i`; picking a teammate swaps the two. */
  const setSlot = (i: number, uid: string) => {
    const next = [...edit.value];
    const j = next.indexOf(uid);
    if (j >= 0) next[j] = next[i];
    next[i] = uid;
    edit.value = next;
  };
  return { edit, edited, offSuggestion, saved, result, checking, error, optimize, save, setSlot, recheck: runCheck };
}

/** A picker line: shiny star, name, rank, level, what it's weighed as, then `extra` (a grade, say). */
export function monLabel(x: OwnedMon, extra = ''): string {
  const m = x.mon;
  return `${m.shiny ? '✦ ' : ''}${x.sp.name}${m.rank ? ' ' + roman(m.rank) : ''} · Lv${m.level}${x.rankUp ? ' ⇡R5' : x.potential ? ' ⇡100' : ''}${extra ? ' · ' + extra : ''}${PLACE[x.where] ?? ''}`;
}
const PLACE: Partial<Record<OwnedMon['where'], string>> = { daycare: ' · Day Care', underground: ' · Underground' };

/**
 * Slot `i`'s choices, from `options` (already sorted): teammates stay pickable (they swap places), Pokémon that break the
 * team rules are greyed with the reason. `rule` adds a page's own rule (the legendary cap in Elite, say).
 */
export function slotOptions(
  d: GameData | null | undefined,
  options: PixelOption<string>[],
  edit: string[],
  i: number,
  byUid: Map<string, OwnedMon>,
  rule?: (x: OwnedMon, others: OwnedMon[]) => string | null,
): PixelOption<string>[] {
  if (!d) return options;
  const others = edit.filter((_, j) => j !== i).flatMap((uid) => byUid.get(uid) ?? []);
  return options.map((o) => {
    const x = byUid.get(o.value);
    if (!x || edit.includes(o.value)) return o;
    const why = !teamFits(d, others, x.sp) ? 'team rule' : (rule?.(x, others) ?? null);
    return why ? { ...o, label: `${o.label} · ${why}`, disabled: true } : o;
  });
}

/** Picker options for every pool entry, best first by `score` (then shiny, rank, level). */
export function poolOptions(pool: OwnedMon[], score: (x: OwnedMon) => number, extra?: (x: OwnedMon) => string): PixelOption<string>[] {
  return pool
    .map((x) => ({ x, s: score(x) }))
    .sort(
      (a, b) =>
        b.s - a.s || +!!b.x.mon.shiny - +!!a.x.mon.shiny || (b.x.mon.rank ?? 0) - (a.x.mon.rank ?? 0) || b.x.mon.level - a.x.mon.level,
    )
    .map(({ x }) => ({ value: x.mon.uid, label: monLabel(x, extra?.(x)), img: spriteUrl(x.mon.id, !!x.mon.shiny) }));
}
