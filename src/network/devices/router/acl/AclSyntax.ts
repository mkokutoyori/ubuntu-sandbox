/**
 * Le vocabulaire commun d'une liste de controle, et ce qui le valide.
 *
 * Cisco et Huawei ecrivent une regle differemment, mais ils s'accordent
 * sur ce qu'EST un protocole et sur ce qu'EST un port. Ce module porte
 * cet accord une seule fois : deux tables qui divergeraient finiraient
 * par accepter sur un constructeur ce que l'autre refuse.
 *
 * Les numeros sont ceux de l'IANA et les mots-cles ceux qu'IOS nomme
 * dans une liste etendue. `ip` n'est pas un protocole mais le joker qui
 * les couvre tous, et il porte donc le numero -1 plutot qu'un vrai
 * numero de protocole.
 */

import { IPAddress } from '../../../core/types';
import { PortNumber } from '../../../core/ports/PortNumber';

export const IP_PROTOCOL_ANY = -1;

export const IP_PROTOCOL_KEYWORDS: Readonly<Record<string, number>> = {
  ip: IP_PROTOCOL_ANY,
  icmp: 1,
  igmp: 2,
  ipinip: 4,
  tcp: 6,
  udp: 17,
  gre: 47,
  esp: 50,
  ahp: 51,
  eigrp: 88,
  nos: 94,
  ospf: 89,
  pim: 103,
  pcp: 108,
  sctp: 132,
};

const NUMBER_TO_KEYWORD: ReadonlyMap<number, string> = new Map(
  Object.entries(IP_PROTOCOL_KEYWORDS)
    .filter(([, n]) => n !== IP_PROTOCOL_ANY)
    .map(([name, n]) => [n, name]),
);

export function protocolKeywordFor(protocolNumber: number): string {
  return NUMBER_TO_KEYWORD.get(protocolNumber) ?? 'ip';
}

export function parseIpProtocol(token: string): string | null {
  const lower = token.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(IP_PROTOCOL_KEYWORDS, lower)) return lower;
  if (!/^\d+$/.test(lower)) return null;
  const value = parseInt(lower, 10);
  if (value < 0 || value > 255) return null;
  return NUMBER_TO_KEYWORD.get(value) ?? lower;
}

export function protocolCarriesPorts(protocol: string | undefined): boolean {
  return protocol === 'tcp' || protocol === 'udp' || protocol === 'sctp';
}

export function ipProtocolMatches(entryProtocol: string, packetProtocol: number): boolean {
  if (entryProtocol === 'ip') return true;
  if (/^\d+$/.test(entryProtocol)) return packetProtocol === parseInt(entryProtocol, 10);
  return IP_PROTOCOL_KEYWORDS[entryProtocol] === packetProtocol;
}

export const IOS_PORT_NAMES: Readonly<Record<'tcp' | 'udp', Readonly<Record<string, number>>>> = {
  tcp: {
    bgp: 179, chargen: 19, cmd: 514, daytime: 13, discard: 9, domain: 53, echo: 7, exec: 512, finger: 79,
    ftp: 21, 'ftp-data': 20, gopher: 70, hostname: 101, ident: 113, irc: 194, klogin: 543, kshell: 544,
    login: 513, lpd: 515, nntp: 119, 'pim-auto-rp': 496, pop2: 109, pop3: 110, smtp: 25, sunrpc: 111,
    syslog: 514, tacacs: 49, talk: 517, telnet: 23, time: 37, uucp: 540, whois: 43, www: 80,
  },
  udp: {
    biff: 512, bootpc: 68, bootps: 67, discard: 9, dnsix: 195, domain: 53, echo: 7, isakmp: 500,
    'mobile-ip': 434, nameserver: 42, 'netbios-dgm': 138, 'netbios-ns': 137, 'netbios-ss': 139,
    'non500-isakmp': 4500, ntp: 123, 'pim-auto-rp': 496, rip: 520, snmp: 161, snmptrap: 162, sunrpc: 111,
    syslog: 514, tacacs: 49, talk: 517, tftp: 69, time: 37, who: 513, xdmcp: 177,
  },
};

export function iosPortName(port: number, protocol: string | undefined): string {
  if (protocol !== 'tcp' && protocol !== 'udp') return String(port);
  return Object.entries(IOS_PORT_NAMES[protocol]).find(([, value]) => value === port)?.[0] ?? String(port);
}

export const PORT_KEYWORDS: Readonly<Record<string, number>> = {
  ...IOS_PORT_NAMES.tcp, ...IOS_PORT_NAMES.udp,
  ftp_data: 20, ssh: 22, http: 80, https: 443, sip: 5060,
  imap: 143, ldap: 389, 'ldap-s': 636, dhcp: 67, kerberos: 88,
};

/**
 * Un port est un NOMBRE ENTIER dans 0-65535 ou un nom connu, et rien
 * d'autre. `parseInt` s'arretait au premier caractere non numerique,
 * donc `eq 80abc` etait accepte et rangeait 80 : l'operateur croyait
 * avoir ecrit une regle, il en avait ecrit une AUTRE.
 */
export function parseAclPort(token: string | undefined): number | null {
  if (token === undefined) return null;
  const lower = token.toLowerCase();
  if (/^\d+$/.test(lower)) {
    const value = parseInt(lower, 10);
    return PortNumber.isValid(value) ? value : null;
  }
  return Object.prototype.hasOwnProperty.call(PORT_KEYWORDS, lower)
    ? PORT_KEYWORDS[lower]
    : null;
}

export const ACL_PORT_OPERATORS = ['eq', 'neq', 'gt', 'lt', 'range'] as const;

export type AclPortOperator = typeof ACL_PORT_OPERATORS[number];

export function isAclPortOperator(token: string): token is AclPortOperator {
  return (ACL_PORT_OPERATORS as readonly string[]).includes(token);
}

export const ICMP_TYPE_KEYWORDS: ReadonlySet<string> = new Set([
  'echo', 'echo-reply', 'unreachable', 'time-exceeded', 'redirect',
  'router-advertisement', 'router-solicitation', 'source-quench',
  'mask-request', 'mask-reply', 'information-request', 'information-reply',
  'timestamp-reply', 'timestamp-request', 'traceroute', 'administratively-prohibited',
  'host-unreachable', 'net-unreachable', 'port-unreachable', 'protocol-unreachable',
  'packet-too-big', 'parameter-problem', 'ttl-exceeded',
]);

export interface AclPortSpec {
  op: AclPortOperator;
  port: number;
  endPort?: number;
}

/**
 * `eq|neq|gt|lt <port>` et `range <bas> <haut>`. Une plage a l'ENVERS
 * est refusee : elle ne peut correspondre a rien, donc l'accepter
 * rangerait une regle inerte que rien ne signale.
 */
export function parseAclPortSpec(
  args: string[], offset: number,
): { spec: AclPortSpec; consumed: number } | null {
  const op = args[offset]?.toLowerCase();
  if (op === undefined || !isAclPortOperator(op)) return null;

  if (op === 'range') {
    const low = parseAclPort(args[offset + 1]);
    const high = parseAclPort(args[offset + 2]);
    if (low === null || high === null || low > high) return null;
    return { spec: { op, port: low, endPort: high }, consumed: 3 };
  }

  const port = parseAclPort(args[offset + 1]);
  if (port === null) return null;
  return { spec: { op, port }, consumed: 2 };
}

export function isDottedQuad(token: string | undefined): boolean {
  return token !== undefined && IPAddress.isValid(token);
}
