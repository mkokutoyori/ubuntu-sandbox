import { sha1 } from '@/crypto/hash';
import { concatBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { PortNumber } from '../../../../../core/ports/PortNumber';
import type { UsmSecurityLevel } from '../../../../../snmp/v3/SnmpV3Message';
import type { UsmLocalizedKeys } from '../../../../../snmp/v3/UsmKeys';
import { parseDialAddress, type DialAddress } from '../../../../../tcp/dial';
import { SNMP_SYSINFO_DEFAULTS, type SnmpCommunitySettings, type SnmpManagerHost, type SnmpStations, type SnmpTrapChannel, type SnmpUserSettings } from '../../../mgmt/FirewallSnmp';
import type { AsaFirewall } from '../AsaFirewall';
import { AUTHENTICATION_FAILURE, COLD_START, ikeTunnelNotification, syslogNotification, type IkeTunnelFact } from './AsaSnmpObjects';
import { AsaSnmpStations, type AsaSnmpEntry } from './AsaSnmpStations';

const ENGINE_PREFIX = hexToBytes('80000009fe');
const POLL_PORT = PortNumber.of(161);
export const TRAP_PORT = 162;
export const DEFAULT_COMMUNITY = 'public';
export const SNMP_BASIC_TRAPS = ['authentication', 'linkup', 'linkdown', 'coldstart', 'warmstart'] as const;

export interface AsaSnmpGroup { readonly name: string; readonly level: 'auth' | 'noauth' | 'priv' }

export interface AsaSnmpUser {
  readonly name: string;
  readonly group: string;
  readonly engineId: string;
  readonly keys: UsmLocalizedKeys;
}

interface UserBinding {
  readonly id: string;
  readonly notified: SnmpStations;
  readonly queriedBy: SnmpStations;
  readonly traps: SnmpTrapChannel;
  readonly iface: string | null;
}

const NO_STATION: SnmpStations = { destinations: [], covers: () => false };
const LEVELS: Readonly<Record<AsaSnmpGroup['level'], UsmSecurityLevel>> = { noauth: 'no-auth-no-priv', auth: 'auth-no-priv', priv: 'auth-priv' };

export class AsaSnmp {
  enabled = true;
  community?: string;
  contact = '';
  location = '';
  listenPort = POLL_PORT.value;
  readonly stations = new AsaSnmpStations((object) => this.fw.accessPolicy().catalog.networks.get(object)?.body);
  readonly userLists = new Map<string, readonly string[]>();
  readonly groups: AsaSnmpGroup[] = [];
  readonly users = new Map<string, AsaSnmpUser>();
  readonly basicTraps = new Set<string>(SNMP_BASIC_TRAPS);
  readonly otherTraps = new Set<string>();
  readonly counted = { received: 0, unknownCommunity: 0, get: 0, getNext: 0, getBulk: 0, set: 0, sent: 0, noSuchName: 0, responses: 0, traps: 0 };
  private adoptedEngine?: Uint8Array;
  private applied: string[] = [];
  private appliedUsers: string[] = [];
  private messages = 0;
  private readonly pollers = new Map<string, { readonly nameif: string; readonly address: DialAddress }>();

  constructor(private readonly fw: AsaFirewall) {}

  watch(): void {
    const bus = this.fw.getBus();
    const mine = (event: { payload: { deviceId: string } }): boolean => event.payload.deviceId === this.fw.id;
    bus.subscribe('snmp.packet.received', (event) => {
      if (!mine(event)) return;
      this.counted.received++;
      const kind = ({ 'get-request': 'get', 'get-next-request': 'getNext', 'get-bulk-request': 'getBulk', 'set-request': 'set' } as const)[event.payload.pduType as 'get-request'];
      if (kind !== undefined) this.counted[kind]++;
    });
    bus.subscribe('snmp.request.served', (event) => {
      if (!mine(event)) return;
      this.counted.responses++;
      if (event.payload.errorStatus === 'no-such-name') this.counted.noSuchName++;
      this.polled(event.payload.portName, parseDialAddress(event.payload.fromIp));
    });
    bus.subscribe('snmp.packet.sent', (event) => { if (mine(event)) this.counted.sent++; });
    bus.subscribe('snmp.trap.sent', (event) => { if (mine(event)) { this.counted.traps++; this.counted.sent++; } });
    bus.subscribe('snmp.auth.rejected', (event) => {
      if (!mine(event)) return;
      this.counted.unknownCommunity++;
      if (this.basicTraps.has('authentication')) this.send(AUTHENTICATION_FAILURE);
    });
  }

  engineId(): Uint8Array {
    return this.adoptedEngine ?? concatBytes([ENGINE_PREFIX, sha1(utf8ToBytes(this.fw.serialNumber()))]);
  }

  adoptEngine(id: Uint8Array): void { this.adoptedEngine = id; }

  serves(iface: string, sender: DialAddress): boolean {
    return this.stations.governing(this.nameifOf(iface), sender, 'poll') !== undefined;
  }

  private polled(iface: string, address: DialAddress | null): void {
    const nameif = this.nameifOf(iface);
    if (nameif === undefined || address === null) return;
    if (this.stations.governing(nameif, address, 'poll')?.kind === 'host-group') this.pollers.set(`${nameif} ${address}`, { nameif, address });
  }

  pollingMembers(): readonly { readonly address: DialAddress; readonly entry: AsaSnmpEntry }[] {
    return [...this.pollers.values()].flatMap(({ nameif, address }) => {
      const entry = this.stations.governing(nameif, address, 'poll');
      return entry?.kind === 'host-group' ? [{ address, entry }] : [];
    });
  }

  usersOf(entry: AsaSnmpEntry): readonly string[] {
    if (entry.userList !== undefined) return this.userLists.get(entry.userList) ?? [];
    return entry.user === undefined ? [] : [entry.user];
  }

  isUserNeeded(name: string): boolean {
    return this.stations.all().some((entry) => entry.user === name) || [...this.userLists.values()].some((names) => names.includes(name));
  }

  isListAssociated(name: string): boolean { return this.stations.groups().some((group) => group.userList === name); }

  namesObject(object: string): boolean { return this.stations.groups().some((group) => group.object === object); }

  clearUserLists(): void {
    for (const name of [...this.userLists.keys()]) if (!this.isListAssociated(name)) this.userLists.delete(name);
  }

  private nameifOf(iface: string): string | undefined { return this.fw.getZoneTable().zoneOf(iface); }

  private send(notification: Parameters<ReturnType<AsaFirewall['getSnmp']>['send']>[0]): void {
    if (this.stations.all().some((entry) => entry.only !== 'poll')) this.fw.getSnmp().send(notification);
  }

  started(): void { if (this.basicTraps.has('coldstart')) this.send(COLD_START); }

  messageLogged(level: number, id: string, text: string): void {
    if (!this.otherTraps.has('syslog')) return;
    this.send(syslogNotification({ index: ++this.messages, level, id, text, uptimeTicks: Math.floor(this.fw.getUptimeMs() / 10) }));
  }

  tunnelChanged(fact: IkeTunnelFact): void { if (this.otherTraps.has(`ipsec ${fact.up ? 'start' : 'stop'}`)) this.send(ikeTunnelNotification(fact)); }

  apply(): void {
    const engine = this.fw.getSnmp();
    engine.applySysinfo({
      ...SNMP_SYSINFO_DEFAULTS, enabled: this.enabled && this.stations.all().length > 0, contactInfo: this.contact, location: this.location,
      description: `Cisco Adaptive Security Appliance Version ${this.fw.getProfile().defaultVersion}`,
    });
    for (const id of this.applied) engine.removeCommunity(id);
    for (const id of this.appliedUsers) engine.removeUser(id);
    const communities = this.stations.all().filter(({ version }) => version !== '3').map((entry) => this.communityOf(entry));
    const bound = this.stations.all().filter(({ version }) => version === '3').flatMap((entry) => this.usersOf(entry).flatMap((name) => this.userOf(name, this.bindingOf(entry))));
    const unbound = [...this.users.keys()].filter((name) => !bound.some((user) => user.name === name)).flatMap((name) => this.userOf(name, this.unboundStation()));
    const users = [...bound, ...unbound];
    this.applied = communities.map(({ id }) => id);
    this.appliedUsers = users.map(({ id }) => id);
    for (const community of communities) engine.applyCommunity(community);
    for (const user of users) engine.applyUser(user);
    this.fw.refreshSnmpAccess(new Set(this.stations.all().map(({ nameif }) => nameif)));
  }

  private channel(enabled: boolean, port: number): SnmpTrapChannel {
    return { enabled, localPort: POLL_PORT, remotePort: PortNumber.of(port) };
  }

  private identifierOf(entry: AsaSnmpEntry): string { return `${entry.kind} ${entry.nameif} ${entry.kind === 'host' ? entry.address : entry.object}`; }

  private communityOf(entry: AsaSnmpEntry): SnmpCommunitySettings {
    const id = this.identifierOf(entry);
    const manager: SnmpManagerHost = {
      id, stations: this.stations.stationsOf(entry, (iface) => this.nameifOf(iface)), hostType: entry.only === 'poll' ? 'query' : entry.only === 'trap' ? 'trap' : 'any',
      haDirect: false, sources: [], interfaceSelectMethod: 'specify', iface: this.fw.portNamed(entry.nameif) ?? null, vrf: 0,
    };
    const port = PortNumber.of(this.listenPort);
    const traps = entry.only !== 'poll';
    return {
      id, name: entry.community ?? this.community ?? DEFAULT_COMMUNITY, enabled: true, hosts: [manager],
      queryV1: { enabled: entry.version === '1', port }, queryV2c: { enabled: entry.version === '2c', port }, mibView: '', vdoms: [], events: [],
      trapV1: this.channel(traps && entry.version === '1', entry.udpPort), trapV2c: this.channel(traps && entry.version === '2c', entry.udpPort),
    };
  }

  private bindingOf(entry: AsaSnmpEntry): UserBinding {
    const stations = this.stations.stationsOf(entry, (iface) => this.nameifOf(iface));
    return {
      id: this.identifierOf(entry), notified: stations, queriedBy: entry.only === 'trap' ? NO_STATION : stations,
      traps: this.channel(entry.only !== 'poll', entry.udpPort), iface: this.fw.portNamed(entry.nameif) ?? null,
    };
  }

  private unboundStation(): UserBinding {
    return { id: 'unbound', notified: NO_STATION, queriedBy: NO_STATION, traps: this.channel(false, POLL_PORT.value), iface: null };
  }

  private userOf(name: string, { id, notified, queriedBy, traps, iface }: UserBinding): SnmpUserSettings[] {
    const user = this.users.get(name);
    const group = this.groups.find((each) => each.name === user?.group);
    if (user === undefined || group === undefined) return [];
    return [{
      id: `${name} ${id}`, name, enabled: true, level: LEVELS[group.level], credentials: { localized: user.keys },
      queries: { enabled: true, port: PortNumber.of(this.listenPort) }, queriedBy, traps, get notifyHosts() { return notified.destinations; },
      sources: [], haDirect: false, interfaceSelectMethod: 'specify', iface, vrf: 0, mibView: '', vdoms: [], events: [],
    }];
  }

  reset(): void {
    this.enabled = true;
    this.community = undefined;
    this.contact = '';
    this.location = '';
    this.listenPort = POLL_PORT.value;
    this.stations.clear();
    this.pollers.clear();
    this.userLists.clear();
    this.groups.length = 0;
    this.users.clear();
    this.otherTraps.clear();
    for (const trap of SNMP_BASIC_TRAPS) this.basicTraps.add(trap);
    this.apply();
  }
}
