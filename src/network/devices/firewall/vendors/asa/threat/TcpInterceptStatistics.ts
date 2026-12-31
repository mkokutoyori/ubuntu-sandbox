import { EventRate } from './EventRates';

export interface InterceptSettings { readonly minutes: number; readonly burst: number; readonly average: number }

export const DEFAULT_INTERCEPT: InterceptSettings = { minutes: 30, burst: 400, average: 200 };

export interface AttackedServer { readonly mapped: string; readonly real: string; readonly iface: string }

interface Attack extends AttackedServer {
  readonly rate: EventRate;
  readonly sources: Set<string>;
  readonly firstMs: number;
  lastSource: string;
  lastMs: number;
  total: number;
}

export class TcpInterceptStatistics {
  private readonly attacks = new Map<string, Attack>();

  constructor(readonly settings: InterceptSettings) {}

  intercepted(server: AttackedServer, source: string, nowMs: number): void {
    const key = `${server.iface} ${server.mapped}`;
    const held = this.attacks.get(key) ?? {
      ...server, rate: new EventRate({ intervalSec: this.settings.minutes * 60, average: this.settings.average, burst: this.settings.burst }),
      sources: new Set<string>(), firstMs: nowMs, lastSource: source, lastMs: nowMs, total: 0,
    };
    held.sources.add(source);
    Object.assign(held, { lastSource: source, lastMs: nowMs, total: held.total + 1 });
    held.rate.count(nowMs);
    this.attacks.set(key, held);
  }

  ranked(nowMs: number): readonly (Attack & { readonly average: number; readonly current: number; readonly samples: readonly number[] })[] {
    return [...this.attacks.values()].map((attack) => ({ ...attack, ...attack.rate.reading(nowMs), total: attack.total, samples: attack.rate.samples(nowMs) }))
      .sort((left, right) => right.average - left.average || right.total - left.total);
  }

  clear(): void { this.attacks.clear(); }
}
