export interface PathResolution {
  readonly words: readonly string[];
  readonly ambiguous?: { readonly typed: string; readonly candidates: readonly string[] };
}

export interface PathVocabulary {
  (prefix: readonly string[]): readonly string[];
}

export interface GetView {
  readonly words: readonly string[];
  readonly help: string;
}

const VIEWS: readonly GetView[] = Object.freeze([
  { words: ['system', 'status'], help: 'Firmware, serial number and uptime.' },
  { words: ['hardware', 'status'], help: 'Model, CPU, memory and disks.' },
  { words: ['system', 'performance', 'status'], help: 'CPU, memory and throughput.' },
  { words: ['system', 'arp'], help: 'ARP cache.' },
  { words: ['user', 'adgrp'], help: 'Active Directory groups.' },
  { words: ['system', 'source-ip'], help: 'Source address of local traffic.' },
  { words: ['system', 'auto-update'], help: 'FortiGuard update state.' },
  { words: ['system', 'auto-update', 'status'], help: 'Status of automatic updates.' },
  { words: ['system', 'ha-nonsync-csum'], help: 'Checksums of the settings HA does not synchronise.' },
  { words: ['system', 'mgmt-csum'], help: 'Checksums of the configuration.' },
  { words: ['system', 'performance', 'firewall', 'packet-distribution'], help: 'Show distribution statistics.' },
  { words: ['firewall', 'vendor-mac-summary'], help: 'Summary of the vendor MAC database.' },
  { words: ['router', 'info', 'rip', 'database'], help: 'Show RIP database.' },
  { words: ['system', 'ha', 'status'], help: 'Cluster members and their roles.' },
  { words: ['system', 'interface'], help: 'Interface addresses and link state.' },
  { words: ['system', 'interface', 'physical'], help: 'Physical interfaces only.' },
  { words: ['system', 'admin', 'list'], help: 'Open administrative sessions.' },
  { words: ['system', 'admin', 'status'], help: 'The administrative session in use.' },
  { words: ['system', 'session', 'status'], help: 'Number of active sessions.' },
  { words: ['system', 'session', 'list'], help: 'Active sessions and their translation.' },
  { words: ['system', 'session-info', 'ttl'], help: 'Configured session timeouts.' },
  { words: ['system', 'fortiguard-service', 'status'], help: 'FortiGuard contract state.' },
  { words: ['hardware', 'nic'], help: 'Network interface counters.' },
  { words: ['hardware', 'cpu'], help: 'Processor information.' },
  { words: ['router', 'info', 'vrrp'], help: 'VRRP state.' },
  { words: ['router', 'info', 'multicast'], help: 'Multicast routing state.' },
  { words: ['system', 'source-ip', 'status'], help: 'Services bound to a source address.' },
  { words: ['system', 'fips-cc'], help: 'FIPS-CC state.' },
  { words: ['system', 'ip-conflict', 'status'], help: 'Detected address conflicts.' },
  { words: ['system', 'ipv6-neighbor-cache'], help: 'IPv6 neighbour cache.' },
  { words: ['system', 'ha-monitor'], help: 'HA monitor settings.' },
  { words: ['system', 'speed-test-setting'], help: 'Speed test settings.' },
  { words: ['system', 'fortiguard-log-service', 'status'], help: 'FortiCloud log service state.' },
  { words: ['hardware', 'memory'], help: 'Memory counters.' },
  { words: ['firewall', 'proute'], help: 'List policy routing.' },
  { words: ['firewall', 'proute6'], help: 'List IPv6 policy routing.' },
  { words: ['vpn', 'ipsec', 'stats', 'tunnel'],
    help: 'How many tunnels and selectors, and how many are up.' },
  { words: ['vpn', 'ipsec', 'tunnel', 'summary'], help: 'One line per tunnel.' },
  { words: ['vpn', 'ipsec', 'tunnel', 'details'],
    help: 'Tunnels and their security associations.' },
  { words: ['vpn', 'ipsec', 'tunnel', 'name'], help: 'One tunnel by name.' },
  { words: ['router', 'info', 'ospf', 'neighbor'], help: 'OSPF neighbours.' },
  { words: ['router', 'info', 'bgp', 'summary'], help: 'BGP peers and their prefix counts.' },
  { words: ['router', 'info', 'bgp', 'network'], help: 'BGP table, or one of its prefixes.' },
  { words: ['router', 'info', 'bgp', 'neighbors'], help: 'BGP peers in detail.' },
  { words: ['router', 'info', 'kernel'], help: 'Kernel routing table.' },
  { words: ['router', 'info', 'bfd', 'neighbor'], help: 'BFD sessions.' },
  { words: ['vpn', 'ipsec', 'stats', 'crypto'], help: 'Crypto counters per algorithm.' },
  { words: ['vpn', 'ssl', 'monitor'], help: 'SSL VPN monitor.' },
  { words: ['vpn', 'ike', 'gateway'], help: 'IKE gateways.' },
  { words: ['vpn', 'ike', 'gateway', 'list'], help: 'List the IKE gateways.' },
  { words: ['router', 'info', 'routing-table', 'all'], help: 'Every route.' },
  { words: ['router', 'info', 'routing-table', 'static'], help: 'Static routes only.' },
  { words: ['router', 'info', 'routing-table', 'connected'], help: 'Connected routes only.' },
  { words: ['router', 'info', 'routing-table', 'database'],
    help: 'Routes of every protocol, elected or not.' },
  { words: ['router', 'info', 'routing-table', 'details'], help: 'One route in full, or every route.' },
  { words: ['router', 'info', 'routing-table', 'ospf'], help: 'OSPF routes only.' },
  { words: ['router', 'info', 'routing-table', 'rip'], help: 'RIP routes only.' },
  { words: ['router', 'info', 'routing-table', 'bgp'], help: 'BGP routes only.' },
  { words: ['router', 'info6', 'routing-table', 'static'], help: 'IPv6 static routes only.' },
  { words: ['router', 'info6', 'routing-table', 'connected'], help: 'IPv6 connected routes only.' },
  { words: ['router', 'info6', 'routing-table', 'ospf'], help: 'IPv6 OSPF routes only.' },
  { words: ['router', 'info6', 'ospf', 'status'], help: 'OSPFv3 process status.' },
  { words: ['router', 'info6', 'ospf', 'interface'], help: 'OSPFv3 interfaces.' },
  { words: ['router', 'info6', 'ospf', 'neighbor'], help: 'OSPFv3 neighbors.' },
  { words: ['router', 'info6', 'ospf', 'topology'], help: 'OSPFv3 paths to the routers of each area.' },
  { words: ['router', 'info6', 'ospf', 'route'], help: 'OSPFv3 routes.' },
  { words: ['router', 'info6', 'ospf'], help: 'OSPFv3 state.' },
  { words: ['router', 'info6', 'routing-table'], help: 'IPv6 routing table.' },
]);

const VIEW_BRANCHES: readonly GetView[] = Object.freeze([
  { words: ['system', 'performance'], help: 'Performance counters.' },
  { words: ['system', 'ha'], help: 'Cluster state.' },
  { words: ['system', 'ip-conflict'], help: 'Address conflicts.' },
  { words: ['system', 'security-rating'], help: 'Security rating.' },
  { words: ['system', 'fortiguard-log-service'], help: 'FortiCloud log service.' },
  { words: ['system', 'session'], help: 'Session table.' },
  { words: ['system', 'session-info'], help: 'Session table details.' },
  { words: ['system', 'fortiguard-service'], help: 'FortiGuard subscription.' },
  { words: ['hardware'], help: 'Hardware counters.' },
  { words: ['vpn'], help: 'VPN state.' },
  { words: ['vpn', 'status'], help: 'VPN status.' },
  { words: ['log'], help: 'Log state.' },
  { words: ['log', 'fortianalyzer'], help: 'FortiAnalyzer log settings.' },
  { words: ['vpn', 'ipsec', 'stats'], help: 'IPsec counters.' },
  { words: ['vpn', 'ssl'], help: 'SSL VPN state.' },
  { words: ['vpn', 'ike'], help: 'IKE state.' },
  { words: ['vpn', 'ipsec', 'tunnel'], help: 'IPsec tunnels.' },
  { words: ['router', 'info'], help: 'IPv4 routing information.' },
  { words: ['router', 'info', 'ospf'], help: 'OSPF state.' },
  { words: ['router', 'info', 'bgp'], help: 'BGP state.' },
  { words: ['router', 'info', 'routing-table'], help: 'Routing table.' },
  { words: ['router', 'info6'], help: 'IPv6 routing information.' },
]);

export const FORTI_GET_VIEWS: ReadonlyArray<readonly string[]> =
  Object.freeze(VIEWS.map(view => Object.freeze(view.words)));

export function getViewHelp(path: readonly string[]): string | undefined {
  const matches = (view: GetView) => view.words.length === path.length
    && view.words.every((word, index) => word === path[index]);
  return (VIEWS.find(matches) ?? VIEW_BRANCHES.find(matches))?.help;
}

export function resolvePathWords(
  typed: readonly string[], vocabulary: PathVocabulary, pending: readonly string[] | null = null,
): PathResolution {
  const words: string[] = [];

  const consumes = (prefix: readonly string[], rest: readonly string[]): boolean => {
    if (rest.length === 0) return true;
    const known = [...new Set(vocabulary(prefix))];
    if (known.length === 0) return true;
    const lowered = rest[0].toLowerCase();
    return known.some(name => name.toLowerCase().startsWith(lowered)
      && consumes([...prefix, name], rest.slice(1)));
  };

  for (const [index, word] of typed.entries()) {
    const known = [...new Set(vocabulary(words))];
    const lowered = word.toLowerCase();
    const exact = known.find(name => name.toLowerCase() === lowered);
    if (exact !== undefined) { words.push(exact); continue; }
    if (known.length === 0) { words.push(word); continue; }

    let candidates = known.filter(name => name.toLowerCase().startsWith(lowered));
    if (candidates.length > 1 && pending !== null) {
      const following = [...typed.slice(index + 1), ...pending];
      const readable = candidates.filter(name => consumes([...words, name], following));
      if (readable.length > 0) candidates = readable;
    }
    if (candidates.length === 1) { words.push(candidates[0]); continue; }
    if (candidates.length > 1) {
      return { words: [...words, word], ambiguous: { typed: word, candidates } };
    }
    words.push(word);
  }

  return { words };
}

export function firstUnknownWord(words: readonly string[], vocabulary: PathVocabulary): string {
  for (let index = 0; index < words.length; index++) {
    const known = vocabulary(words.slice(0, index));
    if (known.length === 0 || !known.includes(words[index])) return words[index];
  }
  return words[words.length - 1] ?? '';
}

export function viewContinuations(
  views: ReadonlyArray<readonly string[]>, prefix: readonly string[],
): readonly string[] {
  const out = new Set<string>();
  for (const view of views) {
    if (view.length <= prefix.length) continue;
    if (!prefix.every((word, index) => view[index] === word)) continue;
    out.add(view[prefix.length]);
  }
  return [...out];
}
