/**
 * Best disjoint picks across groups: group g gets `capacity[g]` candidates, no candidate twice, and the total of
 * `weight[c][g]` is as high as possible (an exact assignment, Hungarian method on one row per slot).
 * Returns each group's candidate indices, best first. With too few candidates, the extra slots stay empty.
 */
export function assignToGroups(weight: number[][], capacity: number[]): number[][] {
  const slots = capacity.flatMap((n, g) => Array.from({ length: n }, () => g));
  const n = slots.length,
    m = weight.length;
  const out: number[][] = capacity.map(() => []);
  if (!n || !m) return out;
  // Rows = slots, columns = candidates (padded with dummies so there's at least one per slot). Cost = −weight.
  const cols = Math.max(m, n);
  const cost = (r: number, c: number) => (c < m ? -(weight[c][slots[r]] ?? 0) : 0);
  const INF = Number.POSITIVE_INFINITY;
  const u = new Array<number>(n + 1).fill(0),
    v = new Array<number>(cols + 1).fill(0),
    p = new Array<number>(cols + 1).fill(0),
    way = new Array<number>(cols + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(cols + 1).fill(INF),
      used = new Array<boolean>(cols + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF,
        j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = cost(i0 - 1, j - 1) - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  for (let j = 1; j <= cols; j++) {
    if (p[j] && j - 1 < m) out[slots[p[j] - 1]].push(j - 1);
  }
  return out.map((picks, g) => picks.sort((a, b) => (weight[b][g] ?? 0) - (weight[a][g] ?? 0)));
}
