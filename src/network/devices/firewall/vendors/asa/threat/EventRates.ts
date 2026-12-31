export interface RateLimit { readonly intervalSec: number; readonly average: number; readonly burst: number }

const PERIODS = 30;
const SHORTEST_BURST_SEC = 10;

export interface RateReading { readonly average: number; readonly current: number; readonly triggers: number; readonly total: number }

export class EventRate {
  private readonly completed: number[] = [];
  private running = 0;
  private period = -1;
  private triggers = 0;
  private readonly saidIn = new Map<'burst' | 'average', number>();

  constructor(readonly limit: RateLimit) {}

  private get burstSec(): number { return Math.max(this.limit.intervalSec / PERIODS, SHORTEST_BURST_SEC); }

  private follow(nowMs: number): void {
    const period = Math.floor(nowMs / 1000 / this.burstSec);
    if (this.period < 0) this.period = period;
    for (let missed = Math.min(period - this.period, PERIODS + 1); missed > 0; missed--) {
      this.completed.push(this.running);
      this.running = 0;
      if (this.completed.length > PERIODS) this.completed.shift();
    }
    this.period = period;
  }

  private total(): number {
    const held = this.completed.reduce((sum, count) => sum + count, 0);
    const oldest = this.completed.length < PERIODS ? 0 : this.completed[0];
    return this.running > oldest ? held - oldest + this.running : held;
  }

  count(nowMs: number, amount = 1): boolean {
    this.follow(nowMs);
    this.running += amount;
    const rates = { burst: Math.floor(this.running / this.burstSec), average: Math.floor(this.total() / this.limit.intervalSec) };
    const exceeded = (['burst', 'average'] as const).filter((kind) => rates[kind] > this.limit[kind] && this.saidIn.get(kind) !== this.period);
    for (const kind of exceeded) this.saidIn.set(kind, this.period);
    this.triggers += exceeded.length;
    return exceeded.length > 0;
  }

  reading(nowMs: number): RateReading {
    this.follow(nowMs);
    const total = this.total();
    return { average: Math.floor(total / this.limit.intervalSec), current: Math.floor((this.completed.at(-1) ?? 0) / this.burstSec), triggers: this.triggers, total };
  }

  samples(nowMs: number): readonly number[] {
    this.follow(nowMs);
    return [...Array<number>(PERIODS - this.completed.slice(-PERIODS).length).fill(0), ...this.completed.slice(-PERIODS)];
  }

  isIdle(nowMs: number): boolean {
    this.follow(nowMs);
    return this.total() === 0 && this.running === 0;
  }
}
