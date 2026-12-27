import type { TimingTemplate } from './TimingTemplate';
import { pacedConversationsUs, pacedScanUs, type PacedHost } from './UltraScanPacing';

export interface HostTimeline {
  link?: PacedHost;
  ping?: PacedHost;
  ports?: PacedHost;
  readonly serviceUs: number[];
  nameUs: number;
  afterPortsUs: number;
}

const DISCOVERY_BATCH = 4096;
const UDP_HOST_GROUP = 128;
const HOST_GROUP_FLOOR = 64;
const TCP_PROBES_PER_GROUP = 1024;
const QUICK_START_PORTS = 1000;

export function newHostTimeline(): HostTimeline {
  return { serviceUs: [], nameUs: 0, afterPortsUs: 0 };
}

function hostGroupSize(hostsBefore: number, ports: number, udp: boolean, timing: TimingTemplate): number {
  if (udp) return UDP_HOST_GROUP;
  const usual = Math.max(Math.trunc(TCP_PROBES_PER_GROUP / Math.max(1, ports)), HOST_GROUP_FLOOR);
  if (ports <= QUICK_START_PORTS || timing.level > 4) return usual;
  const quick = timing.level === 4 ? 8 : 4;
  if (hostsBefore === 0) return quick;
  return hostsBefore === quick && usual > quick * 2 ? usual - quick : usual;
}

function present<T>(values: ReadonlyArray<T | undefined>): T[] {
  return values.filter((value): value is T => value !== undefined);
}

function longest(values: readonly number[]): number {
  return values.reduce((most, value) => Math.max(most, value), 0);
}

function discoveryUs(hosts: readonly HostTimeline[], timing: TimingTemplate): number {
  let total = 0;
  for (let from = 0; from < hosts.length; from += DISCOVERY_BATCH) {
    const batch = hosts.slice(from, from + DISCOVERY_BATCH);
    total += pacedScanUs(present(batch.map((host) => host.link)), timing, true)
      + pacedScanUs(present(batch.map((host) => host.ping)), timing)
      + longest(batch.map((host) => host.nameUs));
  }
  return total;
}

export function scanDurationMs(
  hosts: readonly HostTimeline[], timing: TimingTemplate, udp: boolean,
): number {
  let total = discoveryUs(hosts, timing);
  const scanned = hosts.filter((host) => host.ports !== undefined || host.afterPortsUs > 0);
  for (let from = 0; from < scanned.length;) {
    const size = hostGroupSize(from, scanned[from].ports?.probes.length ?? 0, udp, timing);
    const group = scanned.slice(from, from + size);
    total += pacedScanUs(present(group.map((host) => host.ports)), timing)
      + pacedConversationsUs(group.flatMap((host) => host.serviceUs), timing.serviceParallelism)
      + longest(group.map((host) => host.afterPortsUs));
    from += size;
  }
  return total / 1000;
}
