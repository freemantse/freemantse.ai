/**
 * Uniform-grid spatial hash rebuilt every frame with a counting sort.
 *
 * Instead of checking every fish against every other fish (O(n²)), points are
 * bucketed into square cells. A radius query only visits the few cells that
 * overlap the query circle, so a whole flocking step is ~O(n).
 *
 * Layout (all typed arrays, no per-frame allocation):
 *   cellStart[c] .. cellStart[c+1]  → slice of `sorted` holding point ids in cell c
 */
export class SpatialHash {
  readonly cellSize: number;
  private cols = 1;
  private rows = 1;
  private minX = 0;
  private minY = 0;
  private cellOf = new Int32Array(0);
  private cellStart = new Int32Array(1);
  private sorted = new Int32Array(0);
  private count = 0;

  constructor(cellSize: number) {
    this.cellSize = cellSize;
  }

  /** Bucket `n` points. xs/ys are read, not copied. */
  build(xs: ArrayLike<number>, ys: ArrayLike<number>, n: number): void {
    this.count = n;
    if (n === 0) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = xs[i], y = ys[i];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const s = this.cellSize;
    this.minX = minX;
    this.minY = minY;
    this.cols = Math.max(1, Math.floor((maxX - minX) / s) + 1);
    this.rows = Math.max(1, Math.floor((maxY - minY) / s) + 1);
    const cells = this.cols * this.rows;

    if (this.cellOf.length < n) this.cellOf = new Int32Array(n * 2);
    if (this.sorted.length < n) this.sorted = new Int32Array(n * 2);
    if (this.cellStart.length < cells + 1) this.cellStart = new Int32Array((cells + 1) * 2);
    const start = this.cellStart;
    start.fill(0, 0, cells + 1);

    // 1) count points per cell
    for (let i = 0; i < n; i++) {
      const cx = Math.floor((xs[i] - minX) / s);
      const cy = Math.floor((ys[i] - minY) / s);
      const c = cy * this.cols + cx;
      this.cellOf[i] = c;
      start[c + 1]++;
    }
    // 2) prefix sums → start offset of each cell
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    // 3) scatter ids into place (use a running cursor per cell)
    const cursor = start.slice(0, cells);
    for (let i = 0; i < n; i++) this.sorted[cursor[this.cellOf[i]]++] = i;
  }

  /** Calls `visit(id)` for every point whose cell overlaps the circle (caller does exact distance test). */
  query(x: number, y: number, r: number, visit: (id: number) => void): void {
    if (this.count === 0) return;
    const s = this.cellSize;
    const x0 = Math.max(0, Math.floor((x - r - this.minX) / s));
    const x1 = Math.min(this.cols - 1, Math.floor((x + r - this.minX) / s));
    const y0 = Math.max(0, Math.floor((y - r - this.minY) / s));
    const y1 = Math.min(this.rows - 1, Math.floor((y + r - this.minY) / s));
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * this.cols + cx;
        for (let k = this.cellStart[c], end = this.cellStart[c + 1]; k < end; k++) visit(this.sorted[k]);
      }
    }
  }
}
