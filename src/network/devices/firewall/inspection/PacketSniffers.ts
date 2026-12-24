import { addressObjectMatches, literalAddress } from '../model/AddressObject';
import type { IPv4Packet } from '../../../core/types';

export interface SnifferProfile {
  readonly id: number;
  readonly enabled: boolean;
  readonly logTraffic: 'all' | 'utm' | 'disable';
  readonly iface: string;
  readonly hosts: readonly string[];
  readonly ports: readonly string[];
  readonly protocol: number | undefined;
  readonly applicationList: string | undefined;
  readonly ipsSensor: string | undefined;
  readonly antivirusProfile: string | undefined;
  readonly webFilterProfile: string | undefined;
  readonly fileFilterProfile: string | undefined;
}

interface PortRange {
  readonly from: number;
  readonly to: number;
}

export function parsePortFilter(text: string): PortRange | undefined {
  const single = /^\d+$/.exec(text);
  if (single) return { from: Number(text), to: Number(text) };
  const range = /^(\d*)[:-](\d*)$/.exec(text);
  if (!range || (range[1] === '' && range[2] === '')) return undefined;
  return { from: range[1] === '' ? 0 : Number(range[1]), to: range[2] === '' ? 65535 : Number(range[2]) };
}

function portsOf(packet: IPv4Packet): readonly number[] {
  const transport = packet.payload as { type?: string; sourcePort?: number; destinationPort?: number } | null;
  if (transport?.type !== 'tcp' && transport?.type !== 'udp') return [];
  return [transport.sourcePort ?? 0, transport.destinationPort ?? 0];
}

export class PacketSniffers {
  private readonly profiles = new Map<number, SnifferProfile>();

  upsert(profile: SnifferProfile): void {
    this.profiles.set(profile.id, profile);
  }

  remove(id: number): boolean {
    return this.profiles.delete(id);
  }

  listening(iface: string): readonly SnifferProfile[] {
    return [...this.profiles.values()].filter(profile => profile.enabled && profile.iface === iface);
  }

  selects(profile: SnifferProfile, packet: IPv4Packet): boolean {
    if (profile.protocol !== undefined && packet.protocol !== profile.protocol) return false;
    if (profile.hosts.length > 0) {
      const sides = [packet.sourceIP.toString(), packet.destinationIP.toString()];
      const named = profile.hosts.some(text => {
        const object = literalAddress(text);
        return object !== undefined && sides.some(side => addressObjectMatches(object, side, {}));
      });
      if (!named) return false;
    }
    if (profile.ports.length > 0) {
      const seen = portsOf(packet);
      const named = profile.ports.some(text => {
        const range = parsePortFilter(text);
        return range !== undefined && seen.some(port => port >= range.from && port <= range.to);
      });
      if (!named) return false;
    }
    return true;
  }
}
