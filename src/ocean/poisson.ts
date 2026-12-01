/**
 * Bridson's Poisson-disk sampling (2007): random points that are never closer
 * than `minDist`, giving a natural "evenly scattered, not on a grid" layout.
 * Used to place kelp and coral. O(n) with a background grid of cell size r/√2,
 * where each cell holds at most one sample.
 */
export function poissonDisk(
  width: number,
  height: number,
  minDist: number,
  random: () => number,
  maxTries = 24,
): { x: number; y: number }[] {
  if (width <= 0 || height <= 0) return [];
  const cell = minDist / Math.SQRT2;
  const cols = Math.ceil(width / cell);
  const rows = Math.ceil(height / cell);
  const grid = new Int32Array(cols * rows).fill(-1);
  const points: { x: number; y: number }[] = [];
  const active: number[] = [];

  const add = (x: number, y: number) => {
    const idx = points.length;
    points.push({ x, y });
    active.push(idx);
    grid[Math.floor(y / cell) * cols + Math.floor(x / cell)] = idx;
  };

  const farEnough = (x: number, y: number) => {
    const cx = Math.floor(x / cell);
    const cy = Math.floor(y / cell);
    for (let j = Math.max(0, cy - 2); j <= Math.min(rows - 1, cy + 2); j++) {
      for (let i = Math.max(0, cx - 2); i <= Math.min(cols - 1, cx + 2); i++) {
        const k = grid[j * cols + i];
        if (k >= 0) {
          const dx = points[k].x - x;
          const dy = points[k].y - y;
          if (dx * dx + dy * dy < minDist * minDist) return false;
        }
      }
    }
    return true;
  };

  add(random() * width, random() * height);
  while (active.length) {
    const ai = Math.floor(random() * active.length);
    const p = points[active[ai]];
    let placed = false;
    for (let t = 0; t < maxTries; t++) {
      const a = random() * Math.PI * 2;
      const d = minDist * (1 + random()); // annulus [r, 2r)
      const x = p.x + Math.cos(a) * d;
      const y = p.y + Math.sin(a) * d;
      if (x >= 0 && y >= 0 && x < width && y < height && farEnough(x, y)) {
        add(x, y);
        placed = true;
        break;
      }
    }
    if (!placed) {
      active[ai] = active[active.length - 1];
      active.pop();
    }
  }
  return points;
}
