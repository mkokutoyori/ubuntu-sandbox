export const MEASURED = ['Xlates', 'Connections', 'TCP Conns', 'UDP Conns', 'URL Access', 'URL Server Req', 'WebSns Req', 'TCP Fixup', 'TCP Intercept', 'HTTP Fixup', 'FTP Fixup', 'AAA Authen', 'AAA Author', 'AAA Account'] as const;
export type Measured = typeof MEASURED[number];
export const DEFAULT_PERFMON_SEC = 120;

export class AsaPerformance {
  intervalSec = DEFAULT_PERFMON_SEC;
  verbose = false;
  private readonly totals = new Map<Measured, number>();
  private readonly recent: { readonly what: Measured; readonly atMs: number }[] = [];

  constructor(private readonly now: () => number, private readonly startedMs: () => number) {}

  note(what: Measured): void {
    this.totals.set(what, (this.totals.get(what) ?? 0) + 1);
    this.recent.push({ what, atMs: this.now() });
    this.trim();
  }

  private trim(): void {
    const oldest = this.now() - this.intervalSec * 1000;
    while (this.recent.length > 0 && this.recent[0].atMs < oldest) this.recent.shift();
  }

  lines(): string[] {
    this.trim();
    const upSec = Math.max(1, (this.now() - this.startedMs()) / 1000);
    const perSecond = (count: number, seconds: number): string => `${Math.floor(count / seconds)}/s`;
    return ['PERFMON STATS:    Current      Average', ...MEASURED.map((what) => `${what.padEnd(16)}${perSecond(this.recent.filter((each) => each.what === what).length, this.intervalSec).padStart(8)}${perSecond(this.totals.get(what) ?? 0, upSec).padStart(13)}`)];
  }
}
