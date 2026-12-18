/**
 * Counts failures per key inside a sliding window. In memory: one container,
 * and a restart simply forgets old failures. Keys sit in the order they last
 * failed, so the front of the map is always the first to expire or make room.
 */
export class FailureLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly now: () => number;
  private readonly maxKeys: number;

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    { now = Date.now, maxKeys = 10_000 }: { now?: () => number; maxKeys?: number } = {},
  ) {
    this.now = now;
    this.maxKeys = maxKeys;
  }

  /** How many keys are being remembered. */
  get size(): number {
    return this.hits.size;
  }

  private recent(key: string): number[] {
    const cutoff = this.now() - this.windowMs;
    return (this.hits.get(key) ?? []).filter((t) => t > cutoff);
  }

  isBlocked(key: string): boolean {
    return this.recent(key).length >= this.max;
  }

  fail(key: string): void {
    const list = [...this.recent(key), this.now()].slice(-this.max);
    this.hits.delete(key);
    this.hits.set(key, list);
    this.evict(key);
  }

  reset(key: string): void {
    this.hits.delete(key);
  }

  /** Takes back the latest failure, for a try that was counted up front and turned out fine. */
  forgive(key: string): void {
    const list = this.hits.get(key);
    list?.pop();
    if (!list?.length) this.hits.delete(key);
  }

  /**
   * Forgets keys whose window has passed. Above the cap one more has to go: the
   * oldest that is not blocked, so a flood of new keys cannot lift a block.
   */
  private evict(added: string): void {
    const cutoff = this.now() - this.windowMs;
    for (const [key, list] of this.hits) {
      if (list.at(-1)! > cutoff) break;
      this.hits.delete(key);
    }
    if (this.hits.size <= this.maxKeys) return;
    let oldest: string | undefined;
    for (const key of this.hits.keys()) {
      if (key === added) continue;
      oldest ??= key;
      if (this.isBlocked(key)) continue;
      oldest = key;
      break;
    }
    if (oldest !== undefined) this.hits.delete(oldest);
  }
}
