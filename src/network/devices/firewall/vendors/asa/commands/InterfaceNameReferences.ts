export interface InterfaceNameReference {
  removal(): readonly string[];
  renamed(name: string): readonly string[];
}

const NAME_POSITION: Readonly<Record<string, (words: readonly string[]) => number>> = {
  route: () => 1,
  mtu: () => 1,
  enable: () => 1,
  ssl: (words) => (words.length === 4 ? 3 : -1),
  'tftp-server': () => 1,
  'management-access': () => 1,
  icmp: (words) => (words[1] === 'unreachable' ? -1 : words.length - 1),
  'snmp-server': (words) => (words[1] === 'host' || words[1] === 'host-group' ? 2 : -1),
  ntp: (words) => (words[1] === 'server' ? words.indexOf('source') + 1 || -1 : -1),
  'aaa-server': (words) => (words[3] === 'host' ? 2 : -1),
  'flow-export': (words) => (words[1] === 'destination' ? 2 : -1),
  ipv6: (words) => (words[1] === 'route' ? 2 : words[1] === 'neighbor' ? 3 : words[1] === 'icmp' ? words.length - 1 : words[1] === 'dhcprelay' && words[2] !== 'timeout' ? (words[2] === 'enable' ? 3 : 4) : -1),
  arp: () => 1,
  'arp-inspection': () => 1,
  'mac-learn': (words) => (words[2] === 'disable' ? 1 : -1),
  'mac-address-table': (words) => (words[1] === 'static' ? 2 : -1),
  ip: (words) => (words[1] === 'verify' ? 4 : -1),
  fragment: () => 3,
  sysopt: (words) => (words[1] === 'noproxyarp' ? 2 : -1),
  service: (words) => (words[2] === 'interface' ? 3 : -1),
  mroute: () => 3,
  igmp: (words) => (words[1] === 'forward' ? 3 : -1),
  pim: (words) => (words[1] === 'bsr-candidate' ? 2 : -1),
  'access-group': (words) => words.indexOf('interface') + 1,
  'service-policy': (words) => (words[2] === 'interface' ? 3 : -1),
  ssh: (words) => (words.length === 4 ? 3 : -1),
  telnet: (words) => (words.length === 4 ? 3 : -1),
  dhcpd: (words) => {
    const last = words.length - 1;
    if (words[1] === 'auto_config' && last === 2) return 2;
    return ['address', 'enable', 'reserve-address'].includes(words[1]) || words[last - 1] === 'interface' ? last : -1;
  },
  dhcprelay: (words) => (words[1] === 'timeout' ? -1 : words.length - 1),
  dns: (words) => (words[1] === 'domain-lookup' ? 2 : -1),
  crypto: (words) => (words[1] === 'ipsec' && (words[2] === 'df-bit' || words[2] === 'fragmentation') ? 4 : words[1] === 'map' && words[3] === 'interface' ? 4 : words[1].startsWith('ikev') && words[2] === 'enable' ? 3 : -1),
  tunnel: (words) => (words[1] === 'source' && words[2] === 'interface' ? 3 : -1),
  logging: (words) => (words[1] === 'host' ? 2 : words[1] === 'device-id' && words[2] === 'ipaddress' ? 3 : -1),
  'smtp-server': (words) => (words.length === 3 || words.length === 5 ? 1 : -1),
  'passive-interface': () => 1,
  'distribute-list': (words) => words.indexOf('interface') + 1,
  neighbor: (words) => (words[2] === 'interface' ? 3 : -1),
  no: (words) => (words[1] === 'passive-interface' ? 2 : words[1] === 'service' && words[3] === 'interface' ? 4 : -1),
};

const PAIR = /^(\s*nat \()([^,)]+),([^)]+)(\).*)$/;

function positionIn(line: string): number {
  const words = line.trim().split(' ');
  const position = NAME_POSITION[words[0]]?.(words) ?? -1;
  return position > 0 && position < words.length ? position : -1;
}

function renamedLine(line: string, from: string, to: string): string {
  const pair = PAIR.exec(line);
  if (pair !== null) return `${pair[1]}${pair[2] === from ? to : pair[2]},${pair[3] === from ? to : pair[3]}${pair[4]}`;
  const words = line.trim().split(' ');
  words[positionIn(line)] = to;
  return words.join(' ');
}

function names(line: string, name: string): boolean {
  const pair = PAIR.exec(line);
  if (pair !== null) return pair[2] === name || pair[3] === name;
  const position = positionIn(line);
  return position > 0 && line.trim().split(' ')[position] === name;
}

export function linesNaming(name: string, configuration: readonly string[]): readonly InterfaceNameReference[] {
  return configuration.flatMap((line, at) => {
    if (!names(line, name)) return [];
    const header = line.startsWith(' ') ? configuration.slice(0, at).filter((each) => !each.startsWith(' ')).slice(-1) : [];
    return [{
      removal: () => [...header, line.trim().startsWith('no ') ? line.trim().slice(3) : `no ${line.trim()}`],
      renamed: (to: string) => [...header, renamedLine(line, name, to).trim()],
    }];
  });
}
