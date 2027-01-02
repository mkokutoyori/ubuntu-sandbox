import type { CommandSpec } from '../../CommandTable';
import { asaSpec, number, rest, word } from './asaCommandSpec';
import { ASA_ENABLED_MODES } from './asaModes';

export interface AsaNeighbourHost {
  permitNonconnected(on: boolean): string;
  arpRateLimit(packets: string | undefined): string;
  showArpStatistics(): string;
  clearArpStatistics(): string;
  showDnsHosts(): string;
  showDns(name: string | undefined): string;
  clearDnsHosts(): string;
  established(text: string, present: boolean): string;
}

const ARP_RATES = [10, 32768] as const;
const ESTABLISHED_PROTOCOLS = [{ keyword: 'tcp', description: 'Look up a TCP connection' }, { keyword: 'udp', description: 'Look up a UDP connection' }];

export function asaNeighbourFamily(host: () => AsaNeighbourHost): CommandSpec[] {
  const established = asaSpec('established', ['established', rest('text', 'Protocol and ports of the connection, then of the return one', ESTABLISHED_PROTOCOLS)], 'Permit return connections based on an established connection',
    ['config'], ({ text }) => host().established(text ?? '', true), ({ text }) => host().established(text ?? '', false));
  return [
    asaSpec('arp-permit-nonconnected', ['arp', 'permit-nonconnected'], 'Accept ARP packets from subnets that are not connected', ['config'], () => host().permitNonconnected(true), () => host().permitNonconnected(false)),
    asaSpec('arp-rate-limit', ['arp', 'rate-limit', number('packets', 'ARP packets per second', ARP_RATES)], 'Limit the ARP packets per second', ['config'], ({ packets }) => host().arpRateLimit(packets), () => host().arpRateLimit(undefined)),
    asaSpec('show-arp-statistics', ['show', 'arp', 'statistics'], 'Display the ARP statistics', ASA_ENABLED_MODES, () => host().showArpStatistics()),
    asaSpec('clear-arp-statistics', ['clear', 'arp', 'statistics'], 'Clear the ARP statistics', ASA_ENABLED_MODES, () => host().clearArpStatistics()),
    asaSpec('show-dns-hosts', ['show', 'dns-hosts'], 'Display the DNS cache', ASA_ENABLED_MODES, () => host().showDnsHosts()),
    asaSpec('show-dns', ['show', 'dns'], 'Display the resolved addresses of the FQDN objects', ASA_ENABLED_MODES, () => host().showDns(undefined)),
    asaSpec('show-dns-host', ['show', 'dns', 'host', word('name', 'Fully qualified domain name')], 'Display the resolved addresses of one FQDN object', ASA_ENABLED_MODES, ({ name }) => host().showDns(name)),
    asaSpec('clear-dns-hosts', ['clear', 'dns-hosts', 'cache'], 'Clear the DNS cache', ASA_ENABLED_MODES, () => host().clearDnsHosts()),
    { ...established, undoOmitsArguments: false } as CommandSpec,
  ];
}
