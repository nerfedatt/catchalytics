// A radar chart drawn pixel by pixel on a small canvas (no anti-aliasing), after the look of the game's taste polygon.

export interface Point {
  x: number;
  y: number;
}

export interface RadarShape {
  /** Side of the square the points are given in. */
  box: number;
  /** Grid polygons, inner to outer. */
  rings: Point[][];
  axes: { end: Point; dot: Point; full: Point; color: string; on: boolean }[];
}

/** Draws the chart on a `side` × `side` pixel canvas; the page scales it up. */
export function drawRadar(canvas: HTMLCanvasElement, side: number, shape: RadarShape): void {
  canvas.width = canvas.height = side;
  const g = canvas.getContext('2d');
  if (!g) return;
  const css = getComputedStyle(canvas);
  const token = (name: string) => css.getPropertyValue(name).trim();
  const px = (p: Point): Point => ({ x: Math.round((p.x / shape.box) * side), y: Math.round((p.y / shape.box) * side) });
  const use = (color: string, alpha = 1) => {
    g.fillStyle = color;
    g.globalAlpha = alpha;
  };

  const line = (a: Point, b: Point, dash = 0) => {
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y), 1);
    for (let i = 0; i <= n; i++) {
      if (dash && Math.floor(i / dash) % 2) continue;
      g.fillRect(Math.round(a.x + ((b.x - a.x) * i) / n), Math.round(a.y + ((b.y - a.y) * i) / n), 1, 1);
    }
  };
  const outline = (list: Point[], dash = 0) => list.forEach((p, i) => line(p, list[(i + 1) % list.length], dash));
  /** Fills row by row between the edges each row crosses. */
  const fill = (list: Point[]) => {
    for (let y = 0; y < side; y++) {
      const xs = list
        .flatMap((a, i) => {
          const b = list[(i + 1) % list.length];
          return a.y <= y !== b.y <= y ? [a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y)] : [];
        })
        .sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const from = Math.round(xs[i]);
        g.fillRect(from, y, Math.round(xs[i + 1]) - from, 1);
      }
    }
  };
  const disc = (c: Point, r: number) => {
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.floor(Math.sqrt(r * r + r - dy * dy));
      g.fillRect(c.x - w, c.y + dy, 2 * w + 1, 1);
    }
  };

  const centre = px({ x: shape.box / 2, y: shape.box / 2 });
  const now = shape.axes.map((a) => px(a.dot));
  use('#fff', 0.04);
  fill(shape.axes.map((a) => px(a.end)));
  use(token('--line'));
  for (const r of shape.rings) outline(r.map(px));
  for (const a of shape.axes) {
    use(a.color, a.on ? 1 : 0.5);
    line(centre, px(a.end));
  }
  use(token('--green'), 0.35);
  fill(now);
  use(token('--text-2'));
  outline(
    shape.axes.map((a) => px(a.full)),
    2,
  );
  use(token('--green'));
  outline(now);
  shape.axes.forEach((a, i) => {
    const r = a.on ? 5 : 3;
    use(a.on ? token('--yellow') : token('--ink'));
    disc(now[i], r);
    use(a.color);
    disc(now[i], r - 1);
    use('#fff', 0.75);
    g.fillRect(now[i].x - 1, now[i].y - 1, 1, 1);
  });
  g.globalAlpha = 1;
}
