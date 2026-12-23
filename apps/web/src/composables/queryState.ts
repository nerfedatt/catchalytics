import { watch, type Ref } from 'vue';
import { useRoute, useRouter, type LocationQuery } from 'vue-router';

/** How one piece of page state is written in the URL query. */
export interface QueryField<T> {
  ref: Ref<T>;
  /** Value left out of the URL. */
  def: T;
  enc: (v: T) => string;
  dec: (s: string) => T | undefined;
}

export const qStr = (ref: Ref<string>, def = ''): QueryField<string> => ({ ref, def, enc: (v) => v, dec: (s) => s });
export const qEnum = <T extends string>(ref: Ref<T>, def: T, values: readonly T[]): QueryField<T> => ({
  ref,
  def,
  enc: (v) => v,
  dec: (s) => (values.includes(s as T) ? (s as T) : undefined),
});
export const qBool = (ref: Ref<boolean>, def = false): QueryField<boolean> => ({
  ref,
  def,
  enc: (v) => (v ? '1' : '0'),
  dec: (s) => s === '1',
});
export const qNum = (ref: Ref<number>, def: number): QueryField<number> => ({
  ref,
  def,
  enc: String,
  dec: (s) => (Number.isFinite(Number(s)) && s !== '' ? Number(s) : undefined),
});
export const qList = <T extends string>(ref: Ref<T[]>): QueryField<T[]> => ({
  ref,
  def: [],
  enc: (v) => v.join(','),
  dec: (s) => (s ? (s.split(',') as T[]) : []),
});
export const qNumList = (ref: Ref<number[]>): QueryField<number[]> => ({
  ref,
  def: [],
  enc: (v) => v.join(','),
  dec: (s) =>
    s
      ? s
          .split(',')
          .map(Number)
          .filter((n) => Number.isFinite(n))
      : [],
});

const first = (v: LocationQuery[string]) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? ''));

/**
 * The query last asked for, until the router has it. A page and the component inside it (a tab and the Ranking's
 * filters) each write their own keys: one writing while the other's change is still on its way must build on that
 * change, not on the older URL, or it would undo it (on a slow phone, a tab switch came back).
 */
let pending: { path: string; query: LocationQuery } | null = null;

/**
 * Two-way binding between page state and the URL query: the URL is read on load and on back/forward, and every
 * change is written back with `router.replace` (no history spam). Default values stay out of the URL.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useQueryState(fields: Record<string, QueryField<any>>): void {
  const route = useRoute(),
    router = useRouter();
  const path = route.path;

  const apply = (q: LocationQuery) => {
    for (const [k, f] of Object.entries(fields)) {
      const raw = q[k];
      const v = raw == null ? f.def : (f.dec(first(raw)) ?? f.def);
      if (f.enc(v) !== f.enc(f.ref.value)) f.ref.value = v;
    }
  };
  const build = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const [k, f] of Object.entries(fields)) {
      const s = f.enc(f.ref.value);
      if (s !== f.enc(f.def)) out[k] = s;
    }
    return out;
  };
  const same = (a: Record<string, string>, b: LocationQuery) => {
    const keys = new Set([...Object.keys(a), ...Object.keys(b).filter((k) => k in fields)]);
    return [...keys].every((k) => (a[k] ?? '') === first(b[k]));
  };

  apply(route.query);
  watch(
    () => build(),
    (q) => {
      if (route.path !== path) return;
      const base = pending?.path === path ? pending.query : route.query;
      if (same(q, base)) return;
      // Keep query keys this page doesn't own.
      const rest = Object.fromEntries(Object.entries(base).filter(([k]) => !(k in fields)));
      const p = (pending = { path, query: { ...rest, ...q } });
      void router.replace({ query: p.query }).finally(() => {
        if (pending === p) pending = null;
      });
    },
    { deep: true },
  );
  watch(
    () => route.query,
    (q) => {
      // While a newer change is on its way, this older URL would undo it.
      if (route.path === path && !(pending?.path === path)) apply(q);
    },
  );
}
