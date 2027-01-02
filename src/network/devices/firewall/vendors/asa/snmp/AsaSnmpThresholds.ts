import { AsaTrafficWindow, type TrafficCount } from '../connections/AsaTrafficWindow';
import { cpuRisingThreshold, linkThresholdReached, memoryThresholdReached } from './AsaSnmpNotifications';
import type { SnmpNotification } from '../../../../../snmp/SnmpNotification';

export interface CpuThreshold { readonly percent: number; readonly minutes: number }

export const DEFAULT_CPU_THRESHOLD: CpuThreshold = Object.freeze({ percent: 70, minutes: 1 });
export const DEFAULT_INTERFACE_PERCENT = 70;
export const CPU_TRAP = 'cpu threshold rising';
export const MEMORY_TRAP = 'memory-threshold';
export const LINK_TRAP = 'link-threshold';
export const THRESHOLD_TRAPS = [CPU_TRAP, MEMORY_TRAP, LINK_TRAP] as const;
export type ThresholdTrap = typeof THRESHOLD_TRAPS[number];

const CRITICAL_CPU_PERCENT = 95;
const MEMORY_PERCENT = 80;
const SAMPLE_SECONDS = 60;
const BITS_PER_MEGABIT = 1_000_000;

export interface MonitoredLink { readonly port: string; readonly index: number; readonly megabits: number; readonly carried: TrafficCount }

export interface AsaThresholdSources {
  now(): number;
  every(milliseconds: number, run: () => void): () => void;
  cpuPercent(): number;
  memory(): { readonly usedKib: number; readonly totalKib: number };
  links(): readonly MonitoredLink[];
  raise(trap: ThresholdTrap, notification: SnmpNotification): void;
}

export class AsaSnmpThresholds {
  cpu: CpuThreshold = DEFAULT_CPU_THRESHOLD;
  interfacePercent = DEFAULT_INTERFACE_PERCENT;
  private readonly window = new AsaTrafficWindow();
  private readonly busyMinutes = new Map<number, number>();
  private readonly exceeded = new Set<string>();
  private stop?: () => void;

  constructor(private readonly sources: AsaThresholdSources) {}

  watch(wanted: boolean): void {
    if (wanted === (this.stop !== undefined)) return;
    this.stop?.();
    this.stop = undefined;
    this.busyMinutes.clear();
    this.exceeded.clear();
    if (!wanted) return;
    this.markLinks();
    this.stop = this.sources.every(SAMPLE_SECONDS * 1000, () => { this.sample(); });
  }

  reset(): void {
    this.cpu = DEFAULT_CPU_THRESHOLD;
    this.interfacePercent = DEFAULT_INTERFACE_PERCENT;
  }

  private sample(): void {
    this.sampleCpu();
    const { usedKib, totalKib } = this.sources.memory();
    this.crossing(MEMORY_TRAP, MEMORY_TRAP, usedKib * 100 >= totalKib * MEMORY_PERCENT, () => memoryThresholdReached(usedKib * 1024));
    for (const link of this.sources.links()) {
      const { bytesIn, bytesOut } = this.window.since(link.port, link.carried);
      const percent = (Math.max(bytesIn, bytesOut) * 8 * 100) / (link.megabits * BITS_PER_MEGABIT * SAMPLE_SECONDS);
      this.crossing(LINK_TRAP, link.port, percent > this.interfacePercent, () => linkThresholdReached({ index: link.index, megabits: link.megabits, bytesIn: link.carried.bytesIn, bytesOut: link.carried.bytesOut }));
    }
    this.markLinks();
  }

  private sampleCpu(): void {
    const percent = Math.round(this.sources.cpuPercent());
    for (const threshold of [this.cpu.percent, CRITICAL_CPU_PERCENT]) {
      const minutes = percent > threshold ? (this.busyMinutes.get(threshold) ?? 0) + 1 : 0;
      this.busyMinutes.set(threshold, minutes);
      this.crossing(CPU_TRAP, `cpu ${threshold}`, minutes >= this.cpu.minutes, () => cpuRisingThreshold({ threshold, percent, periodSeconds: this.cpu.minutes * 60 }));
    }
  }

  private markLinks(): void { this.window.mark(this.sources.now(), this.sources.links().map(({ port, carried }) => [port, carried] as const)); }

  private crossing(trap: ThresholdTrap, condition: string, holds: boolean, notification: () => SnmpNotification): void {
    if (!holds) { this.exceeded.delete(condition); return; }
    if (this.exceeded.has(condition)) return;
    this.exceeded.add(condition);
    this.sources.raise(trap, notification());
  }
}
