import { IPAddress, SubnetMask } from '@/network/core/types';

export const DNSMASQ_DEFAULT_LEASE_SECONDS = 3600;
export const DNSMASQ_SHORTEST_LEASE_SECONDS = 120;
export const DNSMASQ_LEASE_FILE = '/var/lib/misc/dnsmasq.leases';
const INFINITE_LEASE = Number.POSITIVE_INFINITY;

const OPTION_CODES: Readonly<Record<string, number>> = {
  netmask: 1, 'time-offset': 2, router: 3, 'dns-server': 6, 'log-server': 7, 'domain-name': 15, 'root-path': 17, mtu: 26,
  broadcast: 28, 'ntp-server': 42, 'netbios-ns': 44, 'tftp-server': 66, 'bootfile-name': 67,
};

const UNIT_SECONDS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };

export interface DnsmasqRange {
  readonly start: IPAddress;
  readonly end: IPAddress;
  readonly mask: SubnetMask | null;
  readonly staticOnly: boolean;
  readonly leaseSeconds: number;
  readonly requires: readonly string[];
  readonly label: string | null;
}

export interface DnsmasqOption {
  readonly code: number;
  readonly values: readonly string[];
  readonly requires: readonly string[];
}

export interface DnsmasqHost {
  readonly hardware: string | null;
  readonly address: IPAddress | null;
  readonly name: string | null;
}

export interface DnsmasqConfig {
  readonly error: string | null;
  readonly dnsPort: number;
  readonly interfaces: readonly string[];
  readonly excluded: readonly string[];
  readonly ranges: readonly DnsmasqRange[];
  readonly options: readonly DnsmasqOption[];
  readonly hosts: readonly DnsmasqHost[];
  readonly authoritative: boolean;
  readonly pings: boolean;
  readonly sequential: boolean;
  readonly quiet: boolean;
  readonly bindsInterfaces: boolean;
  readonly domain: string | null;
  readonly leaseFile: string;
}

class ConfigError extends Error {}

function leaseSecondsOf(word: string, refusal: string): number {
  if (word === 'infinite') return INFINITE_LEASE;
  const match = /^(\d+)([smhdw]?)$/i.exec(word);
  if (match === null) throw new ConfigError(refusal);
  return Math.max(DNSMASQ_SHORTEST_LEASE_SECONDS, Number(match[1]) * UNIT_SECONDS[(match[2] || 's').toLowerCase()]);
}

function maskOf(word: string | undefined): SubnetMask | null {
  if (word === undefined || !word.includes('.')) return null;
  return IPAddress.isValid(word) ? new SubnetMask(word) : null;
}

function parseRange(value: string): DnsmasqRange {
  const refusal = 'bad dhcp-range';
  const words = value.split(',').map((word) => word.trim());
  const requires: string[] = [];
  let label: string | null = null;
  while (words.length > 0 && !/^[\da-f.: ]+$/i.test(words[0])) {
    const word = words.shift()!;
    if (word.startsWith('tag:')) requires.push(word.slice(4));
    else if (label !== null) throw new ConfigError('only one tag allowed');
    else label = word.replace(/^set:/, '');
  }
  const first = IPAddress.tryParse(words[0] ?? '');
  if (first === null || words.length < 2) throw new ConfigError(refusal);
  const staticOnly = words[1] === 'static';
  const second = staticOnly ? first : IPAddress.tryParse(words[1]);
  if (second === null) throw new ConfigError(refusal);
  const [start, end] = first.toUint32() > second.toUint32() ? [second, first] : [first, second];
  const mask = maskOf(words[2]);
  let rest = 2;
  if (mask !== null) {
    rest = 3;
    if (!start.networkAddress(mask).equals(end.networkAddress(mask))) throw new ConfigError('inconsistent DHCP range');
    if (maskOf(words[3]) !== null || IPAddress.isValid(words[3] ?? '')) rest = 4;
  }
  if (words.length > rest + 1) throw new ConfigError(refusal);
  const leaseSeconds = words[rest] === undefined ? DNSMASQ_DEFAULT_LEASE_SECONDS : leaseSecondsOf(words[rest], refusal);
  return { start, end, mask, staticOnly, leaseSeconds, requires, label };
}

function parseOption(value: string): DnsmasqOption {
  const words = value.split(',').map((word) => word.trim());
  const requires: string[] = [];
  while (words[0]?.startsWith('tag:')) requires.push(words.shift()!.slice(4));
  const name = words.shift() ?? '';
  const code = /^\d+$/.test(name) ? Number(name) : name.startsWith('option:') ? OPTION_CODES[name.slice(7)] : undefined;
  if (code === undefined || code < 1 || code > 254) throw new ConfigError('bad dhcp-option');
  return { code, values: words.filter((word) => word !== '').map((word) => word.replace(/^"(.*)"$/, '$1')), requires };
}

function parseHost(value: string): DnsmasqHost {
  let hardware: string | null = null;
  let address: IPAddress | null = null;
  let name: string | null = null;
  for (const word of value.split(',').map((part) => part.trim())) {
    if (/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/i.test(word)) hardware ??= word;
    else if (IPAddress.isValid(word)) address = new IPAddress(word);
    else if (/^(set:|id:|net:|infinite$|\d+[smhdw]?$)/i.test(word)) continue;
    else if (/^[a-z0-9][a-z0-9.-]*$/i.test(word)) name = word;
    else throw new ConfigError('bad dhcp-host');
  }
  return { hardware, address, name };
}

export function parseDnsmasqConfig(text: string, path: string): DnsmasqConfig {
  const interfaces: string[] = [];
  const excluded: string[] = [];
  const ranges: DnsmasqRange[] = [];
  const options: DnsmasqOption[] = [];
  const hosts: DnsmasqHost[] = [];
  const flags = new Set<string>();
  let dnsPort = 53;
  let domain: string | null = null;
  let leaseFile = DNSMASQ_LEASE_FILE;
  let error: string | null = null;

  const lists: Readonly<Record<string, string[]>> = { interface: interfaces, 'except-interface': excluded, 'no-dhcp-interface': excluded };
  const read: Readonly<Record<string, (value: string) => void>> = {
    'dhcp-range': (value) => { if (!/^[^,]*:.*:/.test(value.replace(/^(set:|tag:)[^,]*,/, ''))) ranges.push(parseRange(value)); },
    'dhcp-option': (value) => { options.push(parseOption(value)); },
    'dhcp-host': (value) => { hosts.push(parseHost(value)); },
    port: (value) => { dnsPort = Number(value); },
    domain: (value) => { domain = value.split(',')[0]; },
    'dhcp-leasefile': (value) => { leaseFile = value; },
  };

  text.split('\n').forEach((raw, index) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (line === '' || error !== null) return;
    const separator = line.indexOf('=');
    const keyword = (separator < 0 ? line : line.slice(0, separator)).trim();
    const value = separator < 0 ? '' : line.slice(separator + 1).trim();
    if (lists[keyword] !== undefined) lists[keyword].push(...value.split(',').map((word) => word.trim()));
    else if (read[keyword] === undefined) flags.add(keyword);
    else {
      try {
        read[keyword](value);
      } catch (problem) {
        if (!(problem instanceof ConfigError)) throw problem;
        error = `${problem.message} at line ${index + 1} of ${path}`;
      }
    }
  });

  return {
    error, dnsPort, interfaces, excluded, ranges, options, hosts, domain, leaseFile,
    authoritative: flags.has('dhcp-authoritative'),
    pings: !flags.has('no-ping'),
    sequential: flags.has('dhcp-sequential-ip'),
    quiet: flags.has('quiet-dhcp'),
    bindsInterfaces: flags.has('bind-interfaces'),
  };
}
