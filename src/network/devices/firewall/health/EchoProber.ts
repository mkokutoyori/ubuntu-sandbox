import { IP_PROTO_ICMP, type ICMPPacket, type IPv4Packet } from '../../../core/types';
import { PathClock } from '../../../core/time/PathClock';
import { buildEchoRequest } from '../../../icmp/IcmpEcho';

export interface EchoProbeTarget {
  readonly iface: string;
  readonly gateway: string;
  readonly source: string;
  readonly server: string;
}

export interface EchoSample {
  readonly sentAtMs: number;
  readonly timeoutMs: number;
  roundTripMs: number | undefined;
}

export interface EchoSummary {
  readonly answered: number;
  readonly lossPercent: number;
  readonly latencyMs: number;
  readonly jitterMs: number;
}

export class EchoProber {
  private readonly pending = new Map<string, EchoSample>();
  private nextIdentifier: number;

  constructor(
    private readonly send: (iface: string, packet: IPv4Packet, gateway: string) => void,
    firstIdentifier = 1,
  ) {
    this.nextIdentifier = firstIdentifier;
  }

  burst(target: EchoProbeTarget, count: number, timeoutMs = Number.POSITIVE_INFINITY): EchoBurst {
    const identifier = this.nextIdentifier++;
    const keys: string[] = [];
    const samples: EchoSample[] = [];
    for (let sequence = 1; sequence <= count; sequence++) {
      const sample: EchoSample = { sentAtMs: PathClock.now(), timeoutMs, roundTripMs: undefined };
      const key = keyOf(identifier, sequence);
      keys.push(key);
      samples.push(sample);
      this.pending.set(key, sample);
      this.send(target.iface, buildEchoRequest(target.source, target.server, identifier, sequence), target.gateway);
    }
    return { samples, close: () => { for (const key of keys) this.pending.delete(key); } };
  }

  observeReply(packet: IPv4Packet): boolean {
    if (packet.protocol !== IP_PROTO_ICMP) return false;
    const icmp = packet.payload as ICMPPacket | undefined;
    if (icmp?.type !== 'icmp' || icmp.icmpType !== 'echo-reply') return false;

    const sample = this.pending.get(keyOf(icmp.id, icmp.sequence));
    if (!sample) return false;
    const elapsed = PathClock.now() - sample.sentAtMs;
    sample.roundTripMs = elapsed <= sample.timeoutMs ? elapsed : undefined;
    return true;
  }
}

export interface EchoBurst {
  readonly samples: readonly EchoSample[];
  close(): void;
}

export function summarizeEchoes(samples: readonly EchoSample[]): EchoSummary {
  const times = samples.flatMap(sample => (sample.roundTripMs === undefined ? [] : [sample.roundTripMs]));
  const gaps = times.slice(1).map((time, index) => Math.abs(time - times[index]));
  return {
    answered: times.length,
    lossPercent: samples.length === 0 ? 100 : ((samples.length - times.length) / samples.length) * 100,
    latencyMs: mean(times),
    jitterMs: mean(gaps),
  };
}

function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((total, value) => total + value, 0) / values.length;
}

function keyOf(identifier: number, sequence: number): string {
  return `${identifier}:${sequence}`;
}
