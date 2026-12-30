import { DEFAULT_BUFFER_BYTES, OFFERED_FRAMES, type CapturePoint, type StoredFrame } from '@/network/capture/EmbeddedCapture';
import { embeddedCaptureOf } from '@/network/capture/embeddedCaptureOf';
import type { CaptureFrame } from '@/network/devices/linux/network/tcpdump/CaptureFrame';
import {
  ETHERTYPE_IPV4, ETHERTYPE_IPV6, icmpTypeNumber, type EthernetFrame, type ICMPType,
} from '@/network/core/types';
import type { TreatedFlow } from '../../../session/FlowTreatment';
import type { AsaDropReason } from '../asp/AsaDropReasons';
import { renderEntry, type AsaExtendedEntry } from '../acl/AsaAccessEntry';
import type { AsaFirewall } from '../AsaFirewall';

export const DEFAULT_PACKET_BYTES = 1518;

export interface AsaCaptureSettings {
  dropCode?: string;
  accessList?: string;
  etherType?: { readonly name: string; readonly number: number };
  bufferBytes?: number;
  packetBytes?: number;
  circular: boolean;
  readonly interfaces: Set<string>;
  readonly matches: AsaExtendedEntry[];
}

interface HeldCapture { readonly name: string; settings: AsaCaptureSettings; stopped: boolean; covers: (frame: CaptureFrame) => boolean }

export const ALL_DROPS = 'all';

export class AsaCaptures {
  private readonly held = new Map<string, HeldCapture>();

  constructor(private readonly fw: AsaFirewall) {}

  private get service() { return embeddedCaptureOf(this.fw); }

  accessListsUsed(): readonly string[] {
    return [...this.held.values()].flatMap(({ settings }) => settings.accessList ?? []);
  }

  names(): readonly string[] { return [...this.held.keys()]; }

  settingsOf(name: string): AsaCaptureSettings | undefined { return this.held.get(name)?.settings; }

  frames(name: string): readonly StoredFrame[] { return this.service.buffer(name)?.frames ?? []; }

  configure(name: string, settings: AsaCaptureSettings): void {
    const known = this.held.get(name);
    const capture = known ?? { name, settings, stopped: false, covers: () => false };
    capture.settings = settings;
    this.held.set(name, capture);
    this.fw.accessPolicy().refresh();
    capture.covers = this.coverageOf(settings);
    this.halt(name);
    const buffer = this.service.defineBuffer(name);
    buffer.sizeBytes = settings.bufferBytes ?? DEFAULT_BUFFER_BYTES;
    buffer.maxElementBytes = settings.packetBytes ?? DEFAULT_PACKET_BYTES;
    buffer.circular = settings.circular;
    buffer.filter = { label: name, matches: (frame) => capture.covers(frame) };
    for (const [port, kind] of this.portsOf(settings)) {
      const point = pointName(name, port);
      this.service.definePoint(point, kind, port, 'both');
      this.service.associate(point, name);
    }
    if (!capture.stopped) this.startPoints(name);
  }

  private portsOf(settings: AsaCaptureSettings): ReadonlyMap<string, string> {
    if (settings.dropCode !== undefined) return new Map([['', OFFERED_FRAMES]]);
    return new Map([...settings.interfaces].flatMap((nameif) => {
      const port = this.fw.portNamed(nameif);
      return port === undefined ? [] : [[this.fw.getVlanInterface(port)?.parent ?? port, 'raw-data'] as const];
    }));
  }

  private points(name: string): readonly CapturePoint[] { return this.service.pointsOf(name); }

  private startPoints(name: string): void { for (const point of this.points(name)) this.service.start(point.name); }

  private halt(name: string): void {
    for (const point of this.points(name)) {
      if (point.active) this.service.stop(point.name);
      this.service.removePoint(point.name);
    }
  }

  setStopped(name: string, stopped: boolean): void {
    const capture = this.held.get(name);
    if (capture === undefined || capture.stopped === stopped) return;
    capture.stopped = stopped;
    if (!stopped) { this.startPoints(name); return; }
    for (const point of this.points(name)) if (point.active) this.service.stop(point.name);
  }

  remove(name: string): void {
    this.halt(name);
    this.service.removeBuffer(name);
    this.held.delete(name);
  }

  empty(name: string): void { this.service.clear(name); }

  dropped(port: string, frame: EthernetFrame, reason: AsaDropReason): void {
    for (const [name, { settings }] of this.held) {
      if (settings.dropCode !== ALL_DROPS && settings.dropCode !== reason.code) continue;
      const at = new Date(this.fw.now());
      this.service.offer(pointName(name, ''), { iface: port, direction: 'in', frame, seq: 0, at, atMicros: at.getTime() * 1000 },
        `Drop-reason: (${reason.code}) ${reason.text}`);
    }
  }

  private coverageOf(settings: AsaCaptureSettings): (frame: CaptureFrame) => boolean {
    const { accessList, matches, etherType } = settings;
    const typed = etherType === undefined
      ? (type: number): boolean => type === ETHERTYPE_IPV4 || type === ETHERTYPE_IPV6
      : (type: number): boolean => type === etherType.number;
    const matched = this.fw.accessPolicy().matcherOf(matches);
    const taps = [...settings.interfaces].map((nameif) => {
      const port = this.fw.portNamed(nameif);
      const vlan = port === undefined ? undefined : this.fw.getVlanInterface(port);
      return { port: vlan?.parent ?? port, vlan: vlan?.vid ?? undefined };
    });
    return (frame) => {
      if (settings.dropCode === undefined && !taps.some(({ port, vlan }) => port === frame.iface && (vlan === undefined || frame.vlanId === vlan))) return false;
      if (!typed(frame.etherType)) return false;
      if (accessList === undefined && matches.length === 0) return true;
      const flow = flowOf(frame);
      if (flow === undefined) return false;
      if (accessList !== undefined && !this.fw.accessPolicy().classifies(accessList, flow, false)) return false;
      return matches.length === 0 || matched(flow) || matched(reversed(flow));
    };
  }

  describe(name: string): string {
    const { settings, stopped } = this.held.get(name)!;
    const buffer = this.service.buffer(name)!;
    const full = this.points(name).some((point) => point.stopReason === 'buffer full');
    const state = full ? 'Buffer Full' : stopped ? 'Stopped' : 'Capturing';
    return [[
      `capture ${name} type`, settings.dropCode === undefined ? 'raw-data' : `asp-drop ${settings.dropCode}`,
      ...(settings.accessList === undefined ? [] : [`access-list ${settings.accessList}`]),
      ...(settings.etherType === undefined ? [] : [`ethernet-type ${settings.etherType.name}`]),
      ...(settings.bufferBytes === undefined ? [] : [`buffer ${settings.bufferBytes}`]),
      ...(settings.packetBytes === undefined ? [] : [`packet-length ${settings.packetBytes}`]),
      ...(settings.circular ? ['circular-buffer'] : []),
      ...[...settings.interfaces].map((nameif) => `interface ${nameif}`),
      `[${state} - ${buffer.usedBytes} bytes]`,
    ].join(' '), ...settings.matches.map((entry) => `  match ${renderEntry(entry).replace(/^extended permit /, '')}`)].join('\n');
  }
}

function pointName(capture: string, port: string): string { return `${capture} ${port}`; }

export function flowOf(frame: CaptureFrame): TreatedFlow | undefined {
  if (frame.srcIp === undefined || frame.dstIp === undefined || frame.ipProtocol === undefined) return undefined;
  return {
    ingressInterface: frame.iface, egressInterface: '', protocol: frame.ipProtocol, tos: frame.ipTos ?? 0,
    sourceIP: frame.srcIp, destIP: frame.dstIp, sourcePort: frame.srcPort ?? 0, destPort: frame.dstPort ?? 0,
    ...(frame.l4 === 'icmp' && frame.icmpType !== undefined ? { icmpType: icmpTypeNumber(frame.icmpType as ICMPType), icmpCode: frame.icmpCode } : {}),
  };
}

function reversed(flow: TreatedFlow): TreatedFlow {
  return { ...flow, sourceIP: flow.destIP, destIP: flow.sourceIP, sourcePort: flow.destPort, destPort: flow.sourcePort };
}
