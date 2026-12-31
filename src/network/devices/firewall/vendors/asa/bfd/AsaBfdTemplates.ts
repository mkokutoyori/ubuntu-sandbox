import type { BfdTimers } from '@/network/bfd/types';

export interface AsaBfdTemplate { timers?: BfdTimers }

const MICROSECONDS = 1000;

export class AsaBfdTemplates {
  private readonly templates = new Map<string, AsaBfdTemplate>();
  private readonly followers: (() => void)[] = [];

  onChange(run: () => void): void { this.followers.push(run); }

  private changed(): void { for (const run of this.followers) run(); }

  declare(name: string): void {
    if (!this.templates.has(name)) this.templates.set(name, {});
  }

  has(name: string): boolean { return this.templates.has(name); }

  timersOf(name: string): BfdTimers | undefined { return this.templates.get(name)?.timers; }

  setTimers(name: string, timers: BfdTimers | undefined): void {
    this.templates.set(name, { timers });
    this.changed();
  }

  remove(name: string): boolean {
    if (!this.templates.delete(name)) return false;
    this.changed();
    return true;
  }

  clear(): void {
    this.templates.clear();
    this.changed();
  }

  lines(): string[] {
    return [...this.templates].flatMap(([name, { timers }]) => [`bfd-template single-hop ${name}`, ...(timers === undefined ? [] : [` interval ${intervalWords(timers)}`])]);
  }
}

function intervalWords({ txMs, rxMs, multiplier }: BfdTimers): string {
  const whole = Number.isInteger(txMs) && Number.isInteger(rxMs);
  const scale = whole ? 1 : MICROSECONDS;
  return `${whole ? '' : 'microseconds '}min-tx ${txMs * scale} min-rx ${rxMs * scale} multiplier ${multiplier}`;
}
