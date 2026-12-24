import { serviceEntryMatches, type PortRange, type ServiceEntry, type ServiceProbe } from './ServiceObject';

export interface InternetServiceCustomEntry {
  readonly id: number;
  readonly protocol: number;
  readonly portRanges: readonly PortRange[];
  readonly destinations: readonly string[];
}

export interface InternetServiceCustom {
  readonly name: string;
  readonly entries: readonly InternetServiceCustomEntry[];
}

export interface InternetServiceAddresses {
  readonly matchesAnyAddress: (names: readonly string[], candidate: string) => boolean;
}

const PORT_PROTOCOLS: Readonly<Record<number, 'tcp' | 'udp' | 'sctp'>> = Object.freeze({
  6: 'tcp', 17: 'udp', 132: 'sctp',
});

function serviceEntryOf(entry: InternetServiceCustomEntry): ServiceEntry {
  if (entry.protocol === 0) return { protocol: 'ip' };
  const named = PORT_PROTOCOLS[entry.protocol];
  if (named !== undefined) {
    return { protocol: named, destinationPorts: entry.portRanges.length > 0 ? entry.portRanges : undefined };
  }
  if (entry.protocol === 1) return { protocol: 'icmp' };
  return { protocol: 'ip', ipProtocolNumber: entry.protocol };
}

export class InternetServiceCustoms {
  private readonly services = new Map<string, InternetServiceCustom>();

  upsert(service: InternetServiceCustom): void {
    this.services.set(service.name, service);
  }

  remove(name: string): boolean {
    return this.services.delete(name);
  }

  matches(
    names: readonly string[], destination: string, probe: ServiceProbe, addresses: InternetServiceAddresses,
  ): boolean {
    return names.some(name => (this.services.get(name)?.entries ?? []).some(entry =>
      addresses.matchesAnyAddress(entry.destinations, destination)
      && serviceEntryMatches(serviceEntryOf(entry), probe)));
  }
}
