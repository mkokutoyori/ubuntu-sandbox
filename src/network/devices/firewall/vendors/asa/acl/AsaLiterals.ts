import { MACAddress } from '../../../../../core/types';
import { PortNumber } from '../../../../../core/ports/PortNumber';

export type AsaPortProtocol = 'tcp' | 'udp' | 'sctp';

const BOTH: Readonly<Record<string, number>> = {
  cifs: 3020, discard: 9, domain: 53, echo: 7, http: 80, kerberos: 750, nfs: 2049,
  'pim-auto-rp': 496, sip: 5060, sunrpc: 111, tacacs: 49, talk: 517, www: 80,
};

export const ASA_PORT_LITERALS: Readonly<Record<'tcp' | 'udp', Readonly<Record<string, number>>>> = {
  tcp: {
    ...BOTH,
    aol: 5190, bgp: 179, chargen: 19, 'citrix-ica': 1494, cmd: 514, ctiqbe: 2748, daytime: 13, exec: 512,
    finger: 79, ftp: 21, 'ftp-data': 20, gopher: 70, h323: 1720, hostname: 101, https: 443, ident: 113,
    imap4: 143, irc: 194, klogin: 543, kshell: 544, ldap: 389, ldaps: 636, login: 513, lotusnotes: 1352,
    lpd: 515, 'netbios-ssn': 139, nntp: 119, 'pcanywhere-data': 5631, pop2: 109, pop3: 110, pptp: 1723,
    rsh: 514, rtsp: 554, smtp: 25, sqlnet: 1521, ssh: 22, telnet: 23, uucp: 540, whois: 43,
  },
  udp: {
    ...BOTH,
    biff: 512, bootpc: 68, bootps: 67, dnsix: 195, isakmp: 500, 'mobile-ip': 434, nameserver: 42,
    'netbios-dgm': 138, 'netbios-ns': 137, ntp: 123, 'pcanywhere-status': 5632, radius: 1645,
    'radius-acct': 1646, rip: 520, 'secureid-udp': 5510, snmp: 161, snmptrap: 162, syslog: 514,
    tftp: 69, time: 37, vxlan: 4789, who: 513, xdmcp: 177,
  },
};

const SYNONYMS: ReadonlySet<string> = new Set(['http', 'cmd']);

export const ASA_PROTOCOL_LITERALS: Readonly<Record<string, number>> = {
  ah: 51, eigrp: 88, esp: 50, gre: 47, icmp: 1, icmp6: 58, igmp: 2, igrp: 9, ip: 0, ipinip: 4, ipsec: 50,
  nos: 94, ospf: 89, pcp: 108, pim: 103, pptp: 47, sctp: 132, snp: 109, tcp: 6, udp: 17,
};

const PROTOCOL_SYNONYMS: ReadonlySet<string> = new Set(['ipsec', 'pptp']);

export const ASA_ICMP_LITERALS: Readonly<Record<string, number>> = {
  'echo-reply': 0, unreachable: 3, 'source-quench': 4, redirect: 5, 'alternate-address': 6, echo: 8,
  'router-advertisement': 9, 'router-solicitation': 10, 'time-exceeded': 11, 'parameter-problem': 12,
  'timestamp-request': 13, 'timestamp-reply': 14, 'information-request': 15, 'information-reply': 16,
  'mask-request': 17, 'mask-reply': 18, traceroute: 30, 'conversion-error': 31, 'mobile-redirect': 32,
};

function numberWithin(word: string, ceiling: number): number | undefined {
  if (!/^\d{1,5}$/.test(word)) return undefined;
  const value = Number(word);
  return value <= ceiling ? value : undefined;
}

export function asaPortNumber(word: string, protocol: string): number | undefined {
  const numeric = numberWithin(word, 65535);
  if (numeric !== undefined) return PortNumber.isValid(numeric) ? numeric : undefined;
  const lowered = word.toLowerCase();
  if (protocol === 'tcp-udp') return BOTH[lowered];
  return protocol === 'tcp' || protocol === 'udp' ? ASA_PORT_LITERALS[protocol][lowered] : undefined;
}

export function asaPortName(port: number, protocol: string): string {
  const table = protocol === 'tcp-udp' ? BOTH : protocol === 'tcp' || protocol === 'udp' ? ASA_PORT_LITERALS[protocol] : {};
  return Object.entries(table).find(([name, value]) => value === port && !SYNONYMS.has(name))?.[0] ?? String(port);
}

export function asaProtocol(word: string): string | undefined {
  const lowered = word.toLowerCase();
  if (lowered in ASA_PROTOCOL_LITERALS) return asaProtocolName(ASA_PROTOCOL_LITERALS[lowered]);
  const numeric = numberWithin(word, 255);
  return numeric === undefined ? undefined : numeric === 0 ? '0' : asaProtocolName(numeric);
}

export function asaProtocolName(value: number): string {
  return Object.entries(ASA_PROTOCOL_LITERALS)
    .find(([name, number]) => number === value && !PROTOCOL_SYNONYMS.has(name))?.[0] ?? String(value);
}

export function asaProtocolNumber(protocol: string): number {
  return ASA_PROTOCOL_LITERALS[protocol] ?? Number(protocol);
}

export function asaIcmpType(word: string): number | undefined {
  return ASA_ICMP_LITERALS[word.toLowerCase()] ?? numberWithin(word, 255);
}

export function asaIcmpName(type: number): string {
  return Object.entries(ASA_ICMP_LITERALS).find(([, value]) => value === type)?.[0] ?? String(type);
}

export function asaMacTyped(word: string): MACAddress | undefined {
  return /^[0-9a-f]{4}\.[0-9a-f]{4}\.[0-9a-f]{4}$/i.test(word) ? new MACAddress(word) : undefined;
}
