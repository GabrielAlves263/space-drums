/** Buffer temporal (ring buffer lógico) com busca binária por timestamp. */
export class TimeBuffer<T extends { timestampMs: number }> {
  private items: T[] = []
  private start = 0
  private readonly retentionMs: number

  constructor(retentionMs: number) {
    this.retentionMs = retentionMs
  }

  get size(): number {
    return this.items.length - this.start
  }

  push(item: T): void {
    this.items.push(item)
    const cutoff = item.timestampMs - this.retentionMs
    while (
      this.start < this.items.length - 1 &&
      (this.items[this.start]?.timestampMs ?? Infinity) < cutoff
    ) {
      this.start++
    }
    if (this.start >= 128) {
      this.items = this.items.slice(this.start)
      this.start = 0
    }
  }

  latest(): T | null {
    return this.size > 0 ? (this.items[this.items.length - 1] ?? null) : null
  }

  /** Item mais próximo de t, ou null se estiver além de toleranceMs. */
  nearest(t: number, toleranceMs: number): T | null {
    let lo = this.start
    let hi = this.items.length - 1
    if (lo > hi) return null
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if ((this.items[mid]?.timestampMs ?? Infinity) < t) lo = mid + 1
      else hi = mid
    }
    const after = this.items[lo]
    const before = lo > this.start ? this.items[lo - 1] : undefined
    let best: T | undefined = after
    if (
      before &&
      (!after || Math.abs(before.timestampMs - t) <= Math.abs(after.timestampMs - t))
    ) {
      best = before
    }
    if (!best) return null
    return Math.abs(best.timestampMs - t) <= toleranceMs ? best : null
  }

  /** Itens com timestampMs >= t0, em ordem cronológica. */
  since(t0: number): T[] {
    const out: T[] = []
    for (let i = this.start; i < this.items.length; i++) {
      const it = this.items[i]
      if (it && it.timestampMs >= t0) out.push(it)
    }
    return out
  }

  clear(): void {
    this.items = []
    this.start = 0
  }
}
