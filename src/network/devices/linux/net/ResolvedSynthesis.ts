import { ipv6FromPtrName } from '@/network/dns/compat/DnsWireCompat';
import { RRType } from '@/network/dns/wire/RRType';
import {
  makeAaaaRecord, makeARecord, makePtrRecord, type ResourceRecord, type ResourceRecordData,
} from '@/network/dns/wire/ResourceRecord';
import type { SyntheticAnswer } from './ResolvedService';

const LOOPBACK_LINK = 'lo';
const LOOPBACK_IPV4 = '127.0.0.1';
const LOOPBACK_IPV6 = '::1';
const HOSTNAME_FALLBACK_IPV4 = '127.0.0.2';
const HOSTNAME_FALLBACK_PTR = '2.0.0.127.in-addr.arpa';
const SYNTHETIC_TTL_SECONDS = 0;
const NEVER_EXISTING = /(^|\.)(0\.in-addr\.arpa|invalid)$|^255\.255\.255\.255\.in-addr\.arpa$|^0(\.0){31}\.ip6\.arpa$/;
const LOOPBACK_REVERSE = /(^|\.)127\.in-addr\.arpa$|^1(\.0){31}\.ip6\.arpa$/;
const IPV4_REVERSE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.in-addr\.arpa$/;

export interface HostAddress {
  readonly address: string;
  readonly link: string;
}

export interface SynthesisHost {
  hostname(): string;
  addresses(): readonly HostAddress[];
  gateways(): readonly HostAddress[];
  outbounds(): readonly HostAddress[];
}

const isIpv6 = (address: string): boolean => address.includes(':');

export function isLocalhostName(name: string): boolean {
  return /(^|\.)localhost(\.localdomain)?$/.test(name);
}

export function isOwnHostname(name: string, hostname: string): boolean {
  const own = hostname.toLowerCase();
  const label = own.split('.')[0];
  return name === own || name === label || name === `${label}.local`;
}

function answered(entries: ReadonlyArray<{ readonly record: ResourceRecord<ResourceRecordData>; readonly link: string }>): SyntheticAnswer {
  return { verdict: entries.length > 0 ? 'answer' : 'nodata', records: entries.map(({ record }) => record), links: entries.map(({ link }) => link) };
}

const NXDOMAIN: SyntheticAnswer = { verdict: 'nxdomain', records: [], links: [] };

function addressAnswer(name: string, type: number, addresses: readonly HostAddress[]): SyntheticAnswer {
  return answered(addresses
    .filter(({ address }) => type === RRType.ANY || (isIpv6(address) ? type === RRType.AAAA : type === RRType.A))
    .map(({ address, link }) => ({
      record: isIpv6(address) ? makeAaaaRecord(name, SYNTHETIC_TTL_SECONDS, address) : makeARecord(name, SYNTHETIC_TTL_SECONDS, address), link,
    })));
}

function pointerAnswer(name: string, type: number, targets: ReadonlyArray<{ readonly name: string; readonly link: string }>): SyntheticAnswer {
  if (type !== RRType.PTR && type !== RRType.ANY) return answered([]);
  return answered(targets.map((target) => ({ record: makePtrRecord(name, SYNTHETIC_TTL_SECONDS, target.name), link: target.link })));
}

function reversedAddress(name: string): string | null {
  const ipv4 = IPV4_REVERSE.exec(name);
  if (ipv4 !== null) return ipv4.slice(1).reverse().join('.');
  return ipv6FromPtrName(name)?.toString() ?? null;
}

function hostNames(hostname: string): string[] {
  const label = hostname.split('.')[0];
  return [...new Set([hostname, label, `${label}.local`])];
}

export function synthesizeAnswer(name: string, type: number, host: SynthesisHost): SyntheticAnswer | null {
  if (NEVER_EXISTING.test(name)) return NXDOMAIN;
  if (isLocalhostName(name)) {
    return addressAnswer(name, type, [{ address: LOOPBACK_IPV4, link: LOOPBACK_LINK }, { address: LOOPBACK_IPV6, link: LOOPBACK_LINK }]);
  }
  const hostname = host.hostname();
  if (isOwnHostname(name, hostname)) {
    const own = host.addresses().filter(({ address }) => type === RRType.ANY || isIpv6(address) === (type === RRType.AAAA));
    return addressAnswer(name, type, own.length > 0 ? own : [
      { address: HOSTNAME_FALLBACK_IPV4, link: LOOPBACK_LINK }, { address: LOOPBACK_IPV6, link: LOOPBACK_LINK },
    ]);
  }
  if (name === '_gateway' || name === '_outbound') {
    const found = name === '_gateway' ? host.gateways() : host.outbounds();
    return found.length === 0 ? NXDOMAIN : addressAnswer(name, type, found);
  }
  if (name === HOSTNAME_FALLBACK_PTR) {
    return pointerAnswer(name, type, [...hostNames(hostname), 'localhost'].map((target) => ({ name: target, link: LOOPBACK_LINK })));
  }
  if (LOOPBACK_REVERSE.test(name)) return pointerAnswer(name, type, [{ name: 'localhost', link: LOOPBACK_LINK }]);
  const address = reversedAddress(name);
  if (address === null) return null;
  const targets = [
    ...host.addresses().filter((own) => own.address === address).flatMap(({ link }) => hostNames(hostname).map((target) => ({ name: target, link }))),
    ...host.gateways().filter((gateway) => gateway.address === address).map(({ link }) => ({ name: '_gateway', link })),
  ];
  return targets.length === 0 ? null : pointerAnswer(name, type, targets);
}
