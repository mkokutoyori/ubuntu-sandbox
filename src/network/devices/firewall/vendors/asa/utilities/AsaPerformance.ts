export const MEASURED = ['Xlates', 'Connections', 'TCP Conns', 'UDP Conns', 'URL Access', 'URL Server Req', 'WebSns Req', 'TCP Fixup', 'TCP Intercept', 'HTTP Fixup', 'FTP Fixup', 'AAA Authen', 'AAA Author', 'AAA Account'] as const;
export type Measured = typeof MEASURED[number];
export const DEFAULT_PERFMON_SEC = 120;

export interface PortTotals { readonly framesIn: number; readonly bytesIn: number; readonly framesOut: number; readonly bytesOut: number }

export class AsaPerformance {
  intervalSec = DEFAULT_PERFMON_SEC;
  verbose = false;
  private readonly totals = new Map<Measured, number>();
  private readonly recent: { readonly what: Measured; readonly atMs: number }[] = [];
  private readonly baselines = new Map<string, PortTotals>();
  private baselineMs?: number;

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

  sinceBaseline(port: string, totals: PortTotals): PortTotals {
    const base = this.baselines.get(port);
    return base === undefined ? totals : {
      framesIn: totals.framesIn - base.framesIn, bytesIn: totals.bytesIn - base.bytesIn, framesOut: totals.framesOut - base.framesOut, bytesOut: totals.bytesOut - base.bytesOut,
    };
  }

  secondsMeasured(): number { return Math.max(0.001, (this.now() - (this.baselineMs ?? this.startedMs())) / 1000); }

  restartTraffic(ports: ReadonlyMap<string, PortTotals>): void {
    this.baselineMs = this.now();
    this.baselines.clear();
    for (const [name, totals] of ports) this.baselines.set(name, { ...totals });
  }
}
