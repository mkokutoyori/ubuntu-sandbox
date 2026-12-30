import { sha1 } from '@/crypto/hash';
import { concatBytes, hexToBytes, utf8ToBytes } from '@/crypto/encoding';
import { IPAddress, SubnetMask } from '../../../../../core/types';
import { PortNumber } from '../../../../../core/ports/PortNumber';
import type { UsmSecurityLevel } from '../../../../../snmp/v3/SnmpV3Message';
import type { UsmLocalizedKeys } from '../../../../../snmp/v3/UsmKeys';
import { SNMP_SYSINFO_DEFAULTS, type SnmpCommunitySettings, type SnmpManagerHost, type SnmpTrapChannel, type SnmpUserSettings } from '../../../mgmt/FirewallSnmp';
import type { AsaFirewall } from '../AsaFirewall';
import { AUTHENTICATION_FAILURE, COLD_START, ikeTunnelNotification, syslogNotification, type IkeTunnelFact } from './AsaSnmpObjects';

const ENGINE_PREFIX = hexToBytes('80000009fe');
const POLL_PORT = PortNumber.of(161);
export const TRAP_PORT = 162;
const SINGLE_HOST = new SubnetMask('255.255.255.255');
export const DEFAULT_COMMUNITY = 'public';
export const SNMP_BASIC_TRAPS = ['authentication', 'linkup', 'linkdown', 'coldstart', 'warmstart'] as const;

export type AsaSnmpVersion = '1' | '2c' | '3';

export interface AsaSnmpHost {
  readonly nameif: string;
  readonly address: string;
  readonly only?: 'poll' | 'trap';
  readonly community?: string;
  readonly version: AsaSnmpVersion;
  readonly user?: string;
  readonly udpPort: number;
}

export interface AsaSnmpGroup { readonly name: string; readonly level: 'auth' | 'noauth' | 'priv' }

export interface AsaSnmpUser {
  readonly name: string;
  readonly group: string;
  readonly engineId: string;
  readonly keys: UsmLocalizedKeys;
}

const LEVELS: Readonly<Record<AsaSnmpGroup['level'], UsmSecurityLevel>> = { noauth: 'no-auth-no-priv', auth: 'auth-no-priv', priv: 'auth-priv' };

export class AsaSnmp {
  enabled = true;
  community?: string;
  contact = '';
  location = '';
  listenPort = POLL_PORT.value;
  readonly hosts: AsaSnmpHost[] = [];
  readonly groups: AsaSnmpGroup[] = [];
  readonly users = new Map<string, AsaSnmpUser>();
  readonly basicTraps = new Set<string>(SNMP_BASIC_TRAPS);
  readonly otherTraps = new Set<string>();
  readonly counted = { received: 0, unknownCommunity: 0, get: 0, getNext: 0, getBulk: 0, set: 0, sent: 0, noSuchName: 0, responses: 0, traps: 0 };
  private adoptedEngine?: Uint8Array;
  private applied: string[] = [];
  private appliedUsers: string[] = [];
  private messages = 0;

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

  serves(nameif: string | undefined, address: string): boolean {
    return this.hosts.some((host) => host.nameif === nameif && host.address === address && host.only !== 'trap');
  }

  private send(notification: Parameters<ReturnType<AsaFirewall['getSnmp']>['send']>[0]): void {
    if (this.hosts.some((host) => host.only !== 'poll')) this.fw.getSnmp().send(notification);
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
      ...SNMP_SYSINFO_DEFAULTS, enabled: this.enabled && this.hosts.length > 0, contactInfo: this.contact, location: this.location,
      description: `Cisco Adaptive Security Appliance Version ${this.fw.getProfile().defaultVersion}`,
    });
    for (const id of this.applied) engine.removeCommunity(id);
    for (const name of this.appliedUsers) engine.removeUser(name);
    const communities = this.hosts.filter(({ version }) => version !== '3').map((host) => this.communityOf(host));
    const users = [...this.users.values()].flatMap((user) => this.userOf(user));
    this.applied = communities.map(({ id }) => id);
    this.appliedUsers = users.map(({ name }) => name);
    for (const community of communities) engine.applyCommunity(community);
    for (const user of users) engine.applyUser(user);
    this.fw.refreshSnmpAccess(new Set(this.hosts.map(({ nameif }) => nameif)));
  }

  private channel(enabled: boolean, port: number): SnmpTrapChannel {
    return { enabled, localPort: POLL_PORT, remotePort: PortNumber.of(port) };
  }

  private communityOf(host: AsaSnmpHost): SnmpCommunitySettings {
    const manager: SnmpManagerHost = {
      id: host.address, address: new IPAddress(host.address), mask: SINGLE_HOST, hostType: host.only === 'poll' ? 'query' : host.only === 'trap' ? 'trap' : 'any',
      haDirect: false, source: null, interfaceSelectMethod: 'specify', iface: this.fw.portNamed(host.nameif) ?? null, vrf: 0,
    };
    const port = PortNumber.of(this.listenPort);
    const traps = host.only !== 'poll';
    return {
      id: `${host.nameif} ${host.address}`, name: host.community ?? this.community ?? DEFAULT_COMMUNITY, enabled: true, hosts: [manager],
      queryV1: { enabled: host.version === '1', port }, queryV2c: { enabled: host.version === '2c', port }, mibView: '', vdoms: [], events: [],
      trapV1: this.channel(traps && host.version === '1', host.udpPort), trapV2c: this.channel(traps && host.version === '2c', host.udpPort),
    };
  }

  private userOf(user: AsaSnmpUser): SnmpUserSettings[] {
    const group = this.groups.find(({ name }) => name === user.group);
    const hosts = this.hosts.filter((host) => host.version === '3' && host.user === user.name);
    if (group === undefined || hosts.length === 0) return [];
    const [first] = hosts;
    return [{
      name: user.name, enabled: true, level: LEVELS[group.level], credentials: { localized: user.keys },
      queries: { enabled: hosts.some(({ only }) => only !== 'trap'), port: PortNumber.of(this.listenPort) },
      traps: this.channel(hosts.some(({ only }) => only !== 'poll'), first.udpPort),
      notifyHosts: hosts.filter(({ only }) => only !== 'poll').map(({ address }) => new IPAddress(address)),
      source: null, haDirect: false, interfaceSelectMethod: 'specify', iface: this.fw.portNamed(first.nameif) ?? null, vrf: 0, mibView: '', vdoms: [], events: [],
    }];
  }

  reset(): void {
    this.enabled = true;
    this.community = undefined;
    this.contact = '';
    this.location = '';
    this.listenPort = POLL_PORT.value;
    this.hosts.length = 0;
    this.groups.length = 0;
    this.users.clear();
    this.otherTraps.clear();
    for (const trap of SNMP_BASIC_TRAPS) this.basicTraps.add(trap);
    this.apply();
  }
}
