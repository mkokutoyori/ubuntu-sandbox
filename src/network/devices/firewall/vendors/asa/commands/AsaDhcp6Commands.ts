import type { AsaDhcp6Host, AsaDhcp6Statistics } from '@/cli/vendors/asa/asaDhcp6Family';
import { cidrPrefixLength, isValidIPv6 } from '@/network/core/ip';
import { IPv6Address } from '@/network/core/types';
import type { Dhcpv6ClientLease, Dhcpv6ClientStatistics } from '@/network/dhcpv6/Dhcpv6Client';
import { DHCPV6_LIFETIME_INFINITY, type Dhcpv6ServiceKey } from '@/network/dhcpv6/DHCPv6Packet';
import type { DHCPv6MessageType } from '@/network/dhcpv6/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { formatIosElapsed } from '@/network/devices/shells/cisco/iosElapsed';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INCOMPLETE, ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { ASA_DHCP6_PARAMETERS, AsaDhcp6Pool, type AsaDhcp6, type AsaDhcp6ClientKind, type AsaDhcp6Parameter, type AsaRelay6Server } from '../dhcp/AsaDhcp6';

const LONGEST_PREFIX_NAME = 200;
const LONGEST_RELAY_TIMEOUT = 3600;
const MOST_RELAY_SERVERS = 10;
const COUNT_COLUMN = 54;
const NODE_LOCAL = 'ff01';

const CLIENT_MESSAGES: ReadonlyArray<readonly [string, 'sent' | 'received', DHCPv6MessageType]> = [
  ['Solicit', 'sent', 'SOLICIT'], ['Advertise', 'received', 'ADVERTISE'], ['Request', 'sent', 'REQUEST'], ['Renew', 'sent', 'RENEW'], ['Rebind', 'sent', 'REBIND'],
  ['Reply', 'received', 'REPLY'], ['Release', 'sent', 'RELEASE'], ['Reconfigure', 'received', 'RECONFIGURE'], ['Information-request', 'sent', 'INFORMATION-REQUEST'],
];
const SERVER_MESSAGES: ReadonlyArray<readonly [string, 'sent' | 'received', DHCPv6MessageType]> = [
  ['Solicit', 'received', 'SOLICIT'], ['Advertise', 'sent', 'ADVERTISE'], ['Request', 'received', 'REQUEST'], ['Renew', 'received', 'RENEW'], ['Rebind', 'received', 'REBIND'],
  ['Reply', 'sent', 'REPLY'], ['Release', 'received', 'RELEASE'], ['Reconfigure', 'sent', 'RECONFIGURE'], ['Information-request', 'received', 'INFORMATION-REQUEST'],
  ['Relay-Forward', 'received', 'RELAY-FORW'], ['Relay-Reply', 'sent', 'RELAY-REPL'],
];
const RELAYED: ReadonlyArray<readonly [string, DHCPv6MessageType]> = [
  ['SOLICIT', 'SOLICIT'], ['ADVERTISE', 'ADVERTISE'], ['REQUEST', 'REQUEST'], ['CONFIRM', 'CONFIRM'], ['RENEW', 'RENEW'], ['REBIND', 'REBIND'], ['REPLY', 'REPLY'], ['RELEASE', 'RELEASE'],
  ['DECLINE', 'DECLINE'], ['RECONFIGURE', 'RECONFIGURE'], ['INFORMATION-REQUEST', 'INFORMATION-REQUEST'], ['RELAY-FORWARD', 'RELAY-FORW'], ['RELAY-REPLY', 'RELAY-REPL'],
];
const POOL_LABELS: Readonly<Record<AsaDhcp6Parameter, string>> = {
  'dns-server': 'DNS server', 'domain-name': 'Domain name', 'nis address': 'NIS server address', 'nis domain-name': 'NIS server domain name', 'nisp address': 'NISP server address',
  'nisp domain-name': 'NISP server domain name', 'sip address': 'SIP server address', 'sip domain-name': 'SIP server domain name', 'sntp address': 'SNTP server address',
};
const CLIENT_KINDS: ReadonlyArray<readonly [AsaDhcp6ClientKind, string]> = [['prefix', 'DHCPV6 Client PD statistics:'], ['address', 'DHCPV6 Client address statistics:']];

const duidText = (duid: string): string => duid.replace(/:/g, '').toUpperCase();
const lifetime = (seconds: number): string => (seconds === DHCPV6_LIFETIME_INFINITY ? 'INFINITY' : String(seconds));
const addressTyped = (word: string): string | undefined => (isValidIPv6(word) ? new IPv6Address(word).toString() : undefined);
const domainTyped = (word: string): string | undefined => (/^[\w.-]{1,127}$/.test(word) ? word : undefined);

export class AsaDhcp6Commands implements AsaDhcp6Host {
  private selectedPool = '';

  constructor(private readonly fw: AsaFirewall, private readonly shell: { selectedPort(): string; enterPool(): void }) {}

  private get dhcp(): AsaDhcp6 { return this.fw.dhcp6Service(); }

  private refresh(): string {
    const port = this.shell.selectedPort();
    this.fw.ipv6Settings().on(port);
    this.fw.ipv6Settings().apply(port);
    return '';
  }

  delegation(text: string | undefined, present: boolean): string {
    const port = this.shell.selectedPort();
    const words = WordCursor.of(text);
    if (words.accept('hint')) return this.hint(port, words, present);
    const name = words.require((word) => (word.length <= LONGEST_PREFIX_NAME ? word : undefined));
    words.finish();
    if (!present) {
      if (this.dhcp.delegations.get(port)?.name !== name) return ASA_INVALID_INPUT;
      this.dhcp.stopDelegation(port);
      return this.refresh();
    }
    if (this.fw.isManagementOnly(port) || [...this.dhcp.delegations].some(([other, held]) => other !== port && held.name === name)) return ASA_INVALID_INPUT;
    this.dhcp.delegation(port).name = name;
    return this.refresh();
  }

  private hint(port: string, words: WordCursor, present: boolean): string {
    const wanted = words.require((word) => {
      const prefixLength = cidrPrefixLength(word, true);
      return prefixLength === null ? undefined : { prefix: new IPv6Address(word.slice(0, word.lastIndexOf('/'))).getNetworkPrefix(prefixLength).toString(), prefixLength };
    });
    words.finish();
    const { hints, name } = this.dhcp.delegation(port);
    const at = hints.findIndex(({ prefix, prefixLength }) => prefix === wanted.prefix && prefixLength === wanted.prefixLength);
    if (!present && at < 0) return ASA_INVALID_INPUT;
    if (!present) hints.splice(at, 1);
    else if (at < 0) hints.push(wanted);
    if (hints.length === 0 && name === undefined) this.dhcp.delegations.delete(port);
    return '';
  }

  serve(name: string, present: boolean): string {
    const port = this.shell.selectedPort();
    if (!present && this.dhcp.servers.get(port) !== name) return ASA_INVALID_INPUT;
    if (present) this.dhcp.servers.set(port, name);
    else this.dhcp.servers.delete(port);
    this.dhcp.applyServers();
    return this.refresh();
  }

  pool(name: string, present: boolean): string {
    if (!present) {
      if (!this.dhcp.pools.delete(name)) return ASA_INVALID_INPUT;
      this.dhcp.applyServers();
      return '';
    }
    if (!this.dhcp.pools.has(name)) this.dhcp.pools.set(name, new AsaDhcp6Pool());
    this.dhcp.applyServers();
    this.selectedPool = name;
    this.shell.enterPool();
    return '';
  }

  private changePool(edit: (pool: AsaDhcp6Pool) => boolean): string {
    const pool = this.dhcp.pools.get(this.selectedPool);
    if (pool === undefined || !edit(pool)) return ASA_INVALID_INPUT;
    this.dhcp.applyServers();
    return '';
  }

  parameter(which: AsaDhcp6Parameter, typed: string, present: boolean): string {
    const value = which.endsWith('domain-name') ? domainTyped(typed) : addressTyped(typed);
    if (value === undefined) return ASA_INVALID_INPUT;
    return this.changePool(({ values, imports }) => {
      const held = values.get(which) ?? [];
      if (!present) {
        if (!held.includes(value)) return false;
        values.set(which, held.filter((each) => each !== value));
        return true;
      }
      if (imports.has(which)) return false;
      if (which === 'domain-name') values.set(which, [value]);
      else if (!held.includes(value)) values.set(which, [...held, value]);
      return true;
    });
  }

  imports(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.done()) return ASA_INCOMPLETE;
    const wanted: AsaDhcp6Parameter[] = [];
    while (!words.done()) wanted.push(words.require((word) => this.parameterNamed(word, words)));
    return this.changePool(({ values, imports }) => {
      if (wanted.some((each) => (present ? (values.get(each)?.length ?? 0) > 0 : !imports.has(each)))) return false;
      for (const each of wanted) if (present) imports.add(each); else imports.delete(each);
      return true;
    });
  }

  private parameterNamed(word: string, words: WordCursor): AsaDhcp6Parameter | undefined {
    const single = ASA_DHCP6_PARAMETERS.find((each) => each === word);
    if (single !== undefined) return single;
    if (!ASA_DHCP6_PARAMETERS.some((each) => each.startsWith(`${word} `))) return undefined;
    const second = words.take();
    return ASA_DHCP6_PARAMETERS.find((each) => each === `${word} ${second}`);
  }

  relay(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    if (words.accept('timeout')) {
      const seconds = !present && words.done() ? undefined : words.require((word) => (/^\d{1,4}$/.test(word) && Number(word) >= 1 && Number(word) <= LONGEST_RELAY_TIMEOUT ? Number(word) : undefined));
      words.finish();
      this.dhcp.relay.timeoutSeconds = present && seconds !== undefined ? seconds : this.dhcp.defaultRelayTimeout;
      return '';
    }
    if (words.accept('server')) return this.relayServer(words, present);
    words.expect('enable');
    const nameif = this.nameif(words);
    words.finish();
    if (present) this.dhcp.relayed.add(nameif);
    else if (!this.dhcp.relayed.delete(nameif)) return ASA_INVALID_INPUT;
    return '';
  }

  private nameif(words: WordCursor): string {
    return words.require((word) => (this.fw.nameifHolder(word) === undefined ? undefined : word));
  }

  private relayServer(words: WordCursor, present: boolean): string {
    const address = words.require(addressTyped);
    const nameif = words.done() ? undefined : this.nameif(words);
    words.finish();
    const target = new IPv6Address(address);
    if (target.isUnspecified() || target.isLoopback() || address.startsWith(NODE_LOCAL)) return ASA_INVALID_INPUT;
    if (nameif === undefined && (target.isLinkLocal() || target.isMulticast())) return ASA_INCOMPLETE;
    const { relayServers } = this.dhcp;
    const same = (held: AsaRelay6Server): boolean => held.address === address && held.nameif === nameif;
    const at = relayServers.findIndex(same);
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      relayServers.splice(at, 1);
    } else if (at < 0) {
      if (relayServers.length >= MOST_RELAY_SERVERS) return ASA_INVALID_INPUT;
      relayServers.push({ address, nameif });
    }
    return '';
  }

  showDevice(): string { return `This device's DHCPv6 unique identifier(DUID): ${duidText(this.dhcp.duid())}`; }

  showPools(name: string | undefined): string {
    if (name !== undefined && !this.dhcp.pools.has(name)) return ASA_INVALID_INPUT;
    return [...this.dhcp.pools].filter(([held]) => name === undefined || held === name).flatMap(([held, pool]) => [
      `DHCPv6 pool: ${held}`,
      ...ASA_DHCP6_PARAMETERS.flatMap((parameter) => (pool.imports.has(parameter)
        ? this.dhcp.imported(parameter).map((value) => `  Imported ${POOL_LABELS[parameter]}: ${value}`)
        : (pool.values.get(parameter) ?? []).map((value) => `  ${POOL_LABELS[parameter]}: ${value}`))),
    ]).join('\n');
  }

  showInterfaces(nameif: string | undefined, statistics: boolean): string {
    const port = nameif === undefined ? undefined : this.fw.nameifHolder(nameif);
    if (nameif !== undefined && port === undefined) return ASA_INVALID_INPUT;
    if (statistics) return this.interfaceStatistics(port!);
    return (port === undefined ? this.fw.interfaceNames() : [port]).flatMap((each) => this.interfaceLines(each)).join('\n');
  }

  private kindsOn(port: string): readonly AsaDhcp6ClientKind[] {
    return [...(this.dhcp.delegations.get(port)?.name === undefined ? [] : ['prefix' as const]), ...(this.dhcp.clients.has(port) ? ['address' as const] : [])];
  }

  private interfaceStatistics(port: string): string {
    const running = this.kindsOn(port);
    const clients = CLIENT_KINDS.filter(([kind]) => running.includes(kind)).flatMap(([kind, title]) => [title, ...clientCounts(this.dhcp.statistics(kind, port), 'Number of', '')]);
    return [...clients, ...(this.dhcp.servers.has(port) ? this.serverCounts() : [])].join('\n');
  }

  private interfaceLines(port: string): string[] {
    const { dhcp } = this;
    const pool = dhcp.servers.get(port);
    const running = this.kindsOn(port);
    const server = pool === undefined ? [] : [`${port} is in server mode`, `  Using pool: ${pool}`];
    if (running.length === 0) return server;
    const states: ReadonlyArray<readonly [AsaDhcp6ClientKind, string, string]> = [['prefix', 'Prefix State', 'Renew will be sent in'], ['address', 'Address State', 'Renew for address will be sent in']];
    const lines = states.flatMap(([kind, title, renew]) => {
      const held = dhcp.lease(kind, port);
      const renewal = dhcp.renewsIn(kind, port);
      return [`  ${title} is ${held === null ? 'IDLE' : 'OPEN'}`, ...(renewal === null ? [] : [`  ${renew} ${formatIosElapsed(renewal * 1000)}`])];
    });
    const name = dhcp.delegations.get(port)?.name;
    return [...server, `${port} is in client mode`, ...lines, ...this.knownServer(port), ...(name === undefined ? [] : [`  Prefix name: ${name}`])];
  }

  private knownServer(port: string): string[] {
    const leases = { prefix: this.dhcp.lease('prefix', port), address: this.dhcp.lease('address', port) };
    const any = leases.prefix ?? leases.address;
    if (any === null) return [];
    const { dnsServers, domainList, informationRefreshTime } = any.configuration;
    const held = (kind: AsaDhcp6ClientKind, title: string, value: (lease: Readonly<Dhcpv6ClientLease>) => string): string[] => {
      const lease = leases[kind];
      if (lease === null) return [];
      const expires = this.dhcp.expiresIn(kind, port);
      return [
        `      ${title}: IA ID 0x${lease.iaid.toString(16).padStart(8, '0')}, T1 ${lease.t1}, T2 ${lease.t2}`,
        `        ${value(lease)}`,
        `                preferred lifetime ${lifetime(lease.preferredLifetime)}, valid lifetime ${lifetime(lease.validLifetime)}`,
        ...(expires === null ? [] : [`                expires at ${this.dateAfter(expires)} (${expires} seconds)`]),
      ];
    };
    return [
      '  List of known servers:', `    Reachable via address: ${any.serverAddress}`, `    DUID: ${duidText(any.serverDuid)}`, `    Preference: ${any.preference}`, '    Configuration parameters:',
      ...held('prefix', 'IA PD', ({ prefix }) => `Prefix: ${prefix!.prefix}/${prefix!.prefixLength}`),
      ...held('address', 'IA NA', ({ address }) => `Address: ${address}/128`),
      ...dnsServers.map((server) => `      DNS server: ${server}`), ...domainList.map((name) => `      Domain name: ${name}`),
      `      Information refresh time: ${informationRefreshTime}`,
    ];
  }

  private dateAfter(seconds: number): string {
    const at = new Date(this.fw.localNow() + seconds * 1000);
    const hour = at.getUTCHours();
    const two = (value: number): string => String(value).padStart(2, '0');
    const month = at.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
    return `${month} ${two(at.getUTCDate())} ${at.getUTCFullYear()} ${two(hour % 12 === 0 ? 12 : hour % 12)}:${two(at.getUTCMinutes())} ${hour < 12 ? 'AM' : 'PM'}`;
  }

  showStatistics(of: AsaDhcp6Statistics): string {
    if (of === 'server') return this.serverCounts().join('\n');
    const kind = of === 'client' ? 'address' : 'prefix';
    const each = this.fw.interfaceNames().map((port) => this.dhcp.statistics(kind, port));
    const sum = (direction: 'sent' | 'received'): Map<DHCPv6MessageType, number> => new Map(CLIENT_MESSAGES.map(([, , type]) => [type, each.reduce((total, tally) => total + (tally[direction].get(type) ?? 0), 0)]));
    const total = { sent: sum('sent'), received: sum('received'), retransmitted: each.reduce((all, { retransmitted }) => all + retransmitted, 0), invalid: each.reduce((all, { invalid }) => all + invalid, 0) };
    return clientCounts(total, 'Total number of', kind === 'address' ? ' ' : '').join('\n');
  }

  private serverCounts(): string[] {
    return counted(SERVER_MESSAGES.map(([title, direction, type]) => [title, direction, this.dhcp.serverMessages(type)]), 0, 0, 'Total number of', ' ');
  }

  clearStatistics(of: AsaDhcp6Statistics): string {
    this.dhcp.clearStatistics(of === 'server' ? 'server' : of === 'client' ? 'address' : 'prefix');
    return '';
  }

  clearInterfaceStatistics(nameif: string): string {
    const port = this.fw.nameifHolder(nameif);
    if (port === undefined) return ASA_INVALID_INPUT;
    for (const [kind] of CLIENT_KINDS) this.dhcp.clearStatistics(kind, port);
    if (this.dhcp.servers.has(port)) this.dhcp.clearStatistics('server');
    return '';
  }

  showGeneralPrefixes(): string {
    return [...this.dhcp.delegations.values()].flatMap(({ name }) => {
      const held = name === undefined ? undefined : this.dhcp.delegatedPrefix(name);
      if (held === undefined) return [];
      const age = (this.fw.scheduler().now() - held.lease.obtainedAt) / 1000;
      const left = (seconds: number): string => (seconds === DHCPV6_LIFETIME_INFINITY ? 'infinite' : String(Math.max(0, Math.round(seconds - age))));
      const consumers = [...this.fw.ipv6Settings().interfaces].flatMap(([port, { addresses }]) => {
        const uses = addresses.filter(({ prefixName }) => prefixName === name).length;
        return uses === 0 ? [] : [`     ${padToWidth(`${this.fw.getZoneTable().zoneOf(port) ?? port} (Address command)`, 28)}${uses}`];
      });
      return [
        `IPv6 Prefix ${name}, acquired via DHCP PD`, `  ${held.prefix}/${held.prefixLength} Valid lifetime ${left(held.lease.validLifetime)}, preferred lifetime ${left(held.lease.preferredLifetime)}`,
        ...(consumers.length === 0 ? [] : [`   ${padToWidth('Consumer List', 29)}Usage count`, ...consumers]),
      ];
    }).join('\n');
  }

  showRelayBindings(): string {
    const { relay } = this.dhcp;
    const held = relay.bindings();
    return [
      `${held.length} in use, ${relay.mostUsed()} most used`,
      ...held.flatMap((binding) => [
        `Client: ${binding.client} (${this.fw.getZoneTable().zoneOf(binding.iface) ?? binding.iface})`,
        `  DUID: ${binding.duid.replace(/:/g, '').toLowerCase()}, Timeout in ${relay.remainingSeconds(binding)} seconds`,
      ]),
    ].join('\n');
  }

  showRelayStatistics(): string {
    const { relay } = this.dhcp;
    const row = (label: string, value: number): string => `  ${padToWidth(label, COUNT_COLUMN)}${padToWidth(String(value), 8, 'right')}`;
    return [
      'Relay Messages:', ...RELAYED.map(([label, type]) => row(label, relay.relayed(type))),
      'Relay Errors:',
      row('Malformed message:', 0), row('Block allocation/duplication failures:', 0), row('Hop count limit exceeded:', relay.errors('hop-limit')),
      row('Forward binding creation failures:', relay.errors('binding-creation')), row('Reply binding lookup failures:', relay.errors('binding-lookup')), row('No output route:', relay.errors('no-route')),
      row('Conflict relay server route:', 0), row('Failed to add server NP rule:', 0), row('Unit or context is not active:', 0),
      `${padToWidth('Total Relay Bindings Created:', COUNT_COLUMN + 2)}${padToWidth(String(relay.created()), 8, 'right')}`,
    ].join('\n');
  }

  clearRelay(what: 'binding' | 'statistics', address: string | undefined): string {
    if (what === 'statistics') this.dhcp.relay.clearStatistics();
    else {
      const client = address === undefined ? undefined : addressTyped(address);
      if (address !== undefined && client === undefined) return ASA_INVALID_INPUT;
      this.dhcp.relay.clearBindings(client);
    }
    return '';
  }
}

function counted(rows: ReadonlyArray<readonly [string, 'sent' | 'received', number]>, retransmitted: number, invalid: number, lead: string, indent: string): string[] {
  const column = (labelled: ReadonlyArray<readonly [string, number]>): string[] => {
    const width = Math.max(...labelled.map(([label]) => label.length)) + 1;
    return labelled.map(([label, count]) => `${indent} ${padToWidth(label, width)}${count}`);
  };
  return [
    'Protocol Exchange Statistics:', ...column(rows.map(([title, direction, count]) => [`${lead} ${title} messages ${direction}:`, count])),
    'Error and Failure Statistics:', ...column([[`${lead} Re-transmission messages sent:`, retransmitted], [`${lead} Message Validation errors in received messages:`, invalid]]),
  ];
}

function clientCounts(tally: Dhcpv6ClientStatistics, lead: string, indent: string): string[] {
  return counted(CLIENT_MESSAGES.map(([title, direction, type]) => [title, direction, tally[direction].get(type) ?? 0]), tally.retransmitted, tally.invalid, lead, indent);
}
