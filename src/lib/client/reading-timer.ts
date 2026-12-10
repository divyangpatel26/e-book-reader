/**
 * Measures *active* reading time realistically: the clock only runs while the
 * tab is visible and the reader has interacted within the idle timeout.
 * Also tracks pages actually read (dwelled on for a minimum active time), kept
 * separate from the reading position so jumping to the last page doesn't count
 * every page as read.
 */
export interface ReadingTimerOptions {
  idleTimeoutMs: number;
  minPageDwellMs?: number;
  now?: () => number;
}

export class ReadingTimer {
  private activeMs = 0;
  private lastTick: number;
  private lastActivity: number;
  private visible = true;
  private currentPage: number | null = null;
  private pageDwellMs = 0;
  readonly pagesRead = new Set<number>();
  private now: () => number;
  private idleTimeoutMs: number;
  private minDwell: number;

  constructor(opts: ReadingTimerOptions) {
    this.now = opts.now ?? (() => Date.now());
    this.idleTimeoutMs = opts.idleTimeoutMs;
    this.minDwell = opts.minPageDwellMs ?? 8000;
    this.lastTick = this.now();
    this.lastActivity = this.now();
  }

  private isActive(at: number) {
    return this.visible && at - this.lastActivity <= this.idleTimeoutMs;
  }

  /** Accumulates time since the last tick if the reader was active. */
  tick() {
    const t = this.now();
    // Only count time up to the moment the user went idle.
    const activeUntil = Math.min(t, this.lastActivity + this.idleTimeoutMs);
    if (this.visible && activeUntil > this.lastTick) {
      const delta = activeUntil - this.lastTick;
      this.activeMs += delta;
      if (this.currentPage !== null) {
        this.pageDwellMs += delta;
        if (this.pageDwellMs >= this.minDwell) this.pagesRead.add(this.currentPage);
      }
    }
    this.lastTick = t;
  }

  activity() {
    this.tick();
    this.lastActivity = this.now();
    this.lastTick = this.lastActivity;
  }

  setVisible(v: boolean) {
    this.tick();
    this.visible = v;
    if (v) this.activity();
  }

  setPage(page: number) {
    this.tick();
    if (page !== this.currentPage) {
      this.currentPage = page;
      this.pageDwellMs = 0;
    }
    this.activity();
  }

  setIdleTimeout(ms: number) {
    this.idleTimeoutMs = ms;
  }

  get activeSeconds() {
    this.tick();
    return Math.floor(this.activeMs / 1000);
  }

  get idle() {
    return !this.isActive(this.now());
  }
}
