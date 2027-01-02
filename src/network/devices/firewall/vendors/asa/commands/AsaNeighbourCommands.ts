import type { AsaNeighbourHost } from '@/cli/vendors/asa/asaNeighbourFamily';
import type { AsaFirewall } from '../AsaFirewall';
import { asaClock } from '../AsaClock';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';

const hostRow = (host: string, flags: string, age: string, type: string, address: string): string => `${host.padEnd(33)}${flags.padEnd(11)}${age.padEnd(5)}${type.padEnd(11)}${address}`;
const HOST_HEADER = `${'Host'.padEnd(33)}${'Flags'.padEnd(11)}Age Type        Address(es)`;
const TTL_COLUMN = 59;

export class AsaNeighbourCommands implements AsaNeighbourHost {
  constructor(private readonly fw: AsaFirewall) {}

  permitNonconnected(on: boolean): string { this.fw.arpGuard.permitsNonconnected = on; return ''; }

  arpRateLimit(packets: string | undefined): string { this.fw.arpGuard.rateLimit = packets === undefined ? undefined : Number(packets); return ''; }

  showArpStatistics(): string { return this.fw.arpGuard.statistics(this.fw.getArpService().entries().filter(({ entry }) => entry.type !== 'failed').length); }

  clearArpStatistics(): string { this.fw.arpGuard.clearStatistics(); return ''; }

  showDnsHosts(): string {
    const learned = new Map<string, string[]>();
    for (const { fqdn, address } of this.fw.getDnsClient().cachedAddresses()) learned.set(fqdn, [...(learned.get(fqdn) ?? []), address]);
    return [
      HOST_HEADER,
      ...[...this.fw.runningState().names].map(([name, address]) => hostRow(name, '(perm, OK)', '0', 'IP', address)),
      ...[...learned].flatMap(([name, addresses]) => addresses.map((address, at) => (at === 0 ? hostRow(name, '(temp, OK)', '0', 'IP', address) : hostRow('', '', '', '', address)))),
    ].join('\n');
  }

  showDns(name: string | undefined): string {
    const cached = this.fw.getDnsClient().cachedAddresses();
    const objects = new Set([...this.fw.accessPolicy().catalog.networks.values()].flatMap(({ body }) => (body?.kind === 'fqdn' ? [body.name.toLowerCase()] : [])));
    return [...objects].filter((fqdn) => name === undefined || fqdn === name.toLowerCase()).flatMap((fqdn) => {
      const held = cached.filter((each) => each.fqdn.toLowerCase() === fqdn);
      return held.length === 0 ? [] : [`Name: ${fqdn}`, ...held.map(({ address, ttl }) => `${`  Address: ${address}`.padEnd(TTL_COLUMN)}TTL ${asaClock(ttl).padStart(8, '0')}`)];
    }).join('\n');
  }

  clearDnsHosts(): string { this.fw.getDnsClient().forgetEverything(); return ''; }

  established(text: string, present: boolean): string { return this.fw.established.set(WordCursor.of(text), present) ? '' : ASA_INVALID_INPUT; }
}
