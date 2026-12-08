import { decodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { RRType } from '../../../dns/wire/RRType';

interface Observation {
  readonly name: string;
  readonly address: string;
  readonly expiresAtMs: number;
}

export function wildcardFqdnMatches(pattern: string, name: string): boolean {
  const escaped = pattern.toLowerCase().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(name.toLowerCase().replace(/\.$/, ''));
}

export class DnsObservations {
  private readonly seen = new Map<string, Observation>();

  observe(packet: { readonly payload: unknown }, nowMs: number): void {
    const udp = packet.payload as { type?: string; sourcePort?: number; payload?: unknown } | null;
    if (udp?.type !== 'udp' || udp.sourcePort !== 53 || !(udp.payload instanceof Uint8Array)) return;
    let message;
    try {
      message = decodeDnsMessage(udp.payload);
    } catch {
      return;
    }
    if (!message.flags.qr) return;
    for (const record of message.answers) {
      if (record.data.type !== RRType.A && record.data.type !== RRType.AAAA) continue;
      const address = record.data.address.toString();
      this.seen.set(`${record.name}|${address}`, {
        name: record.name, address, expiresAtMs: nowMs + record.ttl * 1000,
      });
    }
  }

  namesOf(address: string, nowMs: number): readonly string[] {
    const names: string[] = [];
    for (const [key, entry] of this.seen) {
      if (entry.expiresAtMs <= nowMs) { this.seen.delete(key); continue; }
      if (entry.address === address) names.push(entry.name);
    }
    return names;
  }
}
