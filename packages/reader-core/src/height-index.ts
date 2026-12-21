/**
 * O(log N) page-height index for virtualized vertical/webtoon readers.
 *
 * A Fenwick tree stores the pixel height of every page in a chapter (or an
 * appended multi-chapter timeline). Prefix offsets, page lookup at scrollY and
 * analytical height updates all run in logarithmic time with zero DOM reads.
 */
export class HeightIndex {
  private readonly values: number[];
  private readonly tree: Float64Array;
  private total = 0;
  private version = 0;

  constructor(heights: number[] = []) {
    this.values = new Array(Math.max(0, heights.length));
    this.tree = new Float64Array(this.values.length + 1);
    for (let i = 0; i < heights.length; i++) this.setValue(i, heights[i]);
  }

  get size() {
    return this.values.length;
  }

  get revision() {
    return this.version;
  }

  totalHeight() {
    return this.total;
  }

  heightOf(index: number) {
    if (index < 0 || index >= this.values.length) return 0;
    return this.values[index];
  }

  /** Sum of all page heights before `index`. */
  offsetOf(index: number) {
    const count = Math.max(0, Math.min(this.values.length, index));
    return this.prefix(count);
  }

  /** Page index containing the vertical coordinate `offset`. */
  indexAt(offset: number) {
    const length = this.values.length;
    if (!length) return 0;
    if (!Number.isFinite(offset) || offset <= 0) return 0;
    if (offset >= this.total) return length - 1;
    // Fenwick binary lifting: find the largest count whose prefix <= offset.
    let index = 0;
    let sum = 0;
    let bit = 1;
    while (bit << 1 <= length) bit <<= 1;
    for (; bit; bit >>= 1) {
      const next = index + bit;
      if (next <= length && sum + this.tree[next] <= offset) {
        index = next;
        sum += this.tree[next];
      }
    }
    return Math.max(0, Math.min(length - 1, index));
  }

  setHeight(index: number, height: number) {
    if (index < 0 || index >= this.values.length) return 0;
    const next = Math.max(0.01, Number.isFinite(height) ? height : 0.01);
    const previous = this.values[index] || 0;
    const delta = next - previous;
    if (delta === 0) return 0;
    this.setValue(index, next);
    return delta;
  }

  /** Resize/replace all heights. Returns the applied deltas for each index. */
  reset(heights: number[]) {
    const next = heights.map((value) =>
      Math.max(0.01, Number.isFinite(value) ? value : 0.01),
    );
    this.values.length = next.length;
    this.tree.fill(0);
    this.total = 0;
    for (let i = 0; i < next.length; i++) this.values[i] = next[i];
    for (let i = 1; i <= next.length; i++) {
      this.tree[i] += next[i - 1];
      const parent = i + (i & -i);
      if (parent <= next.length) this.tree[parent] += this.tree[i];
    }
    for (let i = 0; i < next.length; i++) this.total += next[i];
    this.version++;
  }

  snapshot() {
    return this.values.slice();
  }

  private setValue(index: number, value: number) {
    const delta = value - (this.values[index] || 0);
    this.values[index] = value;
    this.total += delta;
    for (let i = index + 1; i < this.tree.length; i += i & -i)
      this.tree[i] += delta;
    this.version++;
  }

  private prefix(count: number) {
    let sum = 0;
    for (let i = count; i > 0; i -= i & -i) sum += this.tree[i];
    return sum;
  }
}

/** Estimated vertical slot height for a page rendered at `contentWidth`. */
export function estimatedPageSlotHeight(
  contentWidth: number,
  ratio: number | undefined,
  gap: number,
) {
  const safeRatio =
    ratio && Number.isFinite(ratio) && ratio > 0 ? ratio : 0.7;
  const width = Math.max(1, contentWidth);
  return width / safeRatio + Math.max(0, gap);
}
