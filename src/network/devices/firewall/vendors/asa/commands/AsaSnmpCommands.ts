import { hexToBytes, bytesToHex } from '@/crypto/encoding';
import type { AsaSnmpHostCommands } from '@/cli/vendors/asa/asaSnmpFamily';
import { isValidIPv4 } from '@/network/core/ip';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { localizeCredentials, type UsmAuthProtocol, type UsmLocalizedKeys, type UsmPrivProtocol } from '@/network/snmp/v3/UsmKeys';
import type { AsaFirewall } from '../AsaFirewall';
import { ASA_INVALID_INPUT } from '../AsaMessages';
import { WordCursor } from '../acl/WordCursor';
import { DEFAULT_COMMUNITY, SNMP_BASIC_TRAPS, TRAP_PORT, type AsaSnmpHost, type AsaSnmpUser, type AsaSnmpVersion } from '../snmp/AsaSnmp';

const LONGEST_COMMUNITY = 32;
const LONGEST_TEXT = 127;
const LONGEST_NAME = 32;
const POLL_PORT = 161;
const AUTHENTICATION: ReadonlyMap<string, UsmAuthProtocol> = new Map([['sha', 'sha1'], ['sha224', 'sha224'], ['sha256', 'sha256'], ['sha384', 'sha384']]);
const PRIVACY: ReadonlyMap<string, UsmPrivProtocol> = new Map([['128', 'aes128'], ['192', 'aes192-cisco'], ['256', 'aes256-cisco']]);
const GROUPED_TRAPS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  ipsec: ['start', 'stop'], ikev2: ['start', 'stop'], nat: ['packet-discard'], 'remote-access': ['session-threshold-exceeded'],
  entity: [
    'accelerator-temperature', 'chassis-fan-failure', 'chassis-temperature', 'config-change', 'cpu-temperature', 'fan-failure', 'fru-insert', 'fru-remove',
    'l1-bypass-status', 'power-supply', 'power-supply-failure', 'power-supply-presence', 'power-supply-temperature',
  ],
});
const PLAIN_TRAPS = ['syslog', 'config', 'connection-limit-reached', 'link-threshold', 'memory-threshold', 'cluster-state', 'failover-state', 'peer-flap'];
const CPU_TRAP = 'cpu threshold rising';

const community = (word: string): string | undefined => (word.length <= LONGEST_COMMUNITY ? word : undefined);
const portTyped = (word: string): number | undefined => (/^\d{1,5}$/.test(word) && Number(word) >= 1 && Number(word) <= 65535 ? Number(word) : undefined);
const colons = (key: Uint8Array): string => bytesToHex(key).match(/../g)!.join(':');
const keyOf = (word: string): Uint8Array | undefined => (/^[0-9a-f]{2}(:[0-9a-f]{2})+$/i.test(word) ? hexToBytes(word.replaceAll(':', '')) : undefined);

export class AsaSnmpCommands implements AsaSnmpHostCommands {
  constructor(private readonly fw: AsaFirewall) {}

  private get snmp() { return this.fw.snmpSettings(); }

  private settled(): string { this.snmp.apply(); return ''; }

  serverEnable(on: boolean): string { this.snmp.enabled = on; return this.settled(); }

  communityString(text: string | undefined): string {
    const words = WordCursor.of(text);
    if (text !== undefined && words.peek() === '0' && words.after(1) !== undefined) words.take();
    const typed = text === undefined ? undefined : words.require(community);
    words.finish();
    this.snmp.community = typed;
    return this.settled();
  }

  text(which: 'contact' | 'location', value: string | undefined): string {
    if ((value ?? '').length > LONGEST_TEXT) return ASA_INVALID_INPUT;
    this.snmp[which] = value ?? '';
    return this.settled();
  }

  listenPort(port: string | undefined): string {
    this.snmp.listenPort = port === undefined ? POLL_PORT : Number(port);
    return this.settled();
  }

  host(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const nameif = words.require((word) => (this.fw.portNamed(word) === undefined ? undefined : word));
    const address = this.fw.runningState().addressNamed(words.take());
    if (!isValidIPv4(address)) words.refuse();
    const at = this.snmp.hosts.findIndex((host) => host.address === address && host.nameif === nameif);
    if (!present) {
      if (at < 0) return ASA_INVALID_INPUT;
      this.snmp.hosts.splice(at, 1);
      return this.settled();
    }
    const only = (['poll', 'trap'] as const).find((word) => words.accept(word));
    let typed: string | undefined;
    if (words.accept('community')) {
      if (words.peek() === '0' && words.after(1) !== undefined) words.take();
      typed = words.require(community);
    }
    const version = words.accept('version') ? words.require((word) => (['1', '2c', '3'] as const).find((each): each is AsaSnmpVersion => each === word)) : '1';
    const user = version === '3' ? words.require((word) => (this.snmp.users.has(word) ? word : undefined)) : undefined;
    const udpPort = words.accept('udp-port') ? words.require(portTyped) : TRAP_PORT;
    words.finish();
    const host: AsaSnmpHost = { nameif, address, version, udpPort, ...(only === undefined ? {} : { only }), ...(typed === undefined ? {} : { community: typed }), ...(user === undefined ? {} : { user }) };
    if (at >= 0) this.snmp.hosts.splice(at, 1, host);
    else this.snmp.hosts.push(host);
    return this.settled();
  }

  group(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= LONGEST_NAME ? word : undefined));
    words.expect('v3');
    const level = words.require((word) => (['auth', 'noauth', 'priv'] as const).find((each) => each === word));
    words.finish();
    const { groups, users } = this.snmp;
    const at = groups.findIndex((group) => group.name === name);
    if (!present) {
      if (at < 0 || groups[at].level !== level || [...users.values()].some((user) => user.group === name)) return ASA_INVALID_INPUT;
      groups.splice(at, 1);
    } else if (at < 0) groups.push({ name, level });
    else groups.splice(at, 1, { name, level });
    return this.settled();
  }

  user(text: string, present: boolean): string {
    const words = WordCursor.of(text);
    const name = words.require((word) => (word.length <= LONGEST_NAME ? word : undefined));
    if (!present) {
      if (this.snmp.hosts.some((host) => host.user === name) || !this.snmp.users.delete(name)) return ASA_INVALID_INPUT;
      return this.settled();
    }
    const group = words.require((word) => (this.snmp.groups.some((each) => each.name === word) ? word : undefined));
    words.expect('v3');
    const engine = words.accept('engineID') ? words.require((word) => (/^([0-9a-f]{2}){5,32}$/i.test(word) ? hexToBytes(word) : undefined)) : this.snmp.engineId();
    const keys = this.keys(words, engine);
    words.finish();
    if (this.fw.failover().isReceiving()) this.snmp.adoptEngine(engine);
    this.snmp.users.set(name, { name, group, engineId: bytesToHex(engine), keys });
    return this.settled();
  }

  private keys(words: WordCursor, engine: Uint8Array): UsmLocalizedKeys {
    const localized = words.accept('encrypted');
    if (!words.accept('auth')) return {};
    const protocol = words.require((word) => AUTHENTICATION.get(word));
    const authentication = words.take();
    let privacy: { protocol: UsmPrivProtocol; secret: string } | undefined;
    if (words.accept('priv')) {
      words.expect('aes');
      privacy = { protocol: words.require((word) => PRIVACY.get(word)), secret: words.take() };
    }
    if (!localized) {
      return localizeCredentials({
        auth: { protocol, passphrase: authentication }, ...(privacy === undefined ? {} : { priv: { protocol: privacy.protocol, passphrase: privacy.secret } }),
      }, engine);
    }
    const auth = keyOf(authentication) ?? words.refuse();
    return { auth: { protocol, key: auth }, ...(privacy === undefined ? {} : { priv: { protocol: privacy.protocol, key: keyOf(privacy.secret) ?? words.refuse() } }) };
  }

  traps(text: string | undefined, present: boolean): string {
    const words = WordCursor.of(text);
    const { basicTraps, otherTraps } = this.snmp;
    const change = (set: Set<string>, names: readonly string[]): void => { for (const name of names) { if (present) set.add(name); else set.delete(name); } };
    if (words.done()) change(otherTraps, ['syslog']);
    else if (words.accept('all')) {
      change(basicTraps, SNMP_BASIC_TRAPS);
      change(otherTraps, [...PLAIN_TRAPS, CPU_TRAP, ...Object.entries(GROUPED_TRAPS).flatMap(([family, names]) => names.map((name) => `${family} ${name}`))]);
    } else if (words.accept('snmp')) change(basicTraps, this.trapNames(words, SNMP_BASIC_TRAPS));
    else if (words.accept('cpu')) { words.expect('threshold'); words.expect('rising'); change(otherTraps, [CPU_TRAP]); }
    else {
      const family = words.take();
      if (GROUPED_TRAPS[family] !== undefined) change(otherTraps, this.trapNames(words, GROUPED_TRAPS[family]).map((name) => `${family} ${name}`));
      else if (PLAIN_TRAPS.includes(family)) change(otherTraps, [family]);
      else words.refuse();
    }
    words.finish();
    return '';
  }

  private trapNames(words: WordCursor, known: readonly string[]): readonly string[] {
    if (words.done()) return known;
    const chosen: string[] = [];
    while (!words.done()) chosen.push(words.require((word) => known.find((each) => each === word)));
    return chosen;
  }

  clearConfiguration(): void { this.snmp.reset(); }

  lines(): string[] {
    const { snmp } = this;
    const grouped = Object.keys(GROUPED_TRAPS).flatMap((family) => {
      const names = GROUPED_TRAPS[family].filter((name) => snmp.otherTraps.has(`${family} ${name}`));
      return names.length === 0 ? [] : [`${family} ${names.join(' ')}`];
    });
    const basic = SNMP_BASIC_TRAPS.filter((name) => snmp.basicTraps.has(name));
    const muted = SNMP_BASIC_TRAPS.filter((name) => !snmp.basicTraps.has(name));
    const configured = snmp.hosts.length + snmp.groups.length + snmp.users.size + snmp.otherTraps.size + muted.length > 0 || snmp.community !== undefined || snmp.contact !== '' || snmp.location !== '';
    return [
      ...(snmp.enabled ? [] : ['no snmp-server enable']),
      ...snmp.groups.map(({ name, level }) => `snmp-server group ${name} v3 ${level}`),
      ...[...snmp.users.values()].map((user) => this.userLine(user)),
      ...snmp.hosts.map((host) => [
        `snmp-server host ${host.nameif} ${host.address}`, ...(host.only === undefined ? [] : [host.only]), ...(host.community === undefined ? [] : [`community ${host.community}`]),
        ...(host.version === '1' ? [] : [`version ${host.version}`]), ...(host.user === undefined ? [] : [host.user]), ...(host.udpPort === TRAP_PORT ? [] : [`udp-port ${host.udpPort}`]),
      ].join(' ')),
      ...(snmp.location === '' ? [] : [`snmp-server location ${snmp.location}`]), ...(snmp.contact === '' ? [] : [`snmp-server contact ${snmp.contact}`]),
      ...(snmp.community === undefined ? [] : [`snmp-server community ${snmp.community}`]),
      ...(configured && basic.length > 0 && muted.length === 0 ? [`snmp-server enable traps snmp ${basic.join(' ')}`] : []),
      ...(muted.length > 0 ? [`no snmp-server enable traps snmp ${muted.join(' ')}`] : []),
      ...PLAIN_TRAPS.filter((name) => snmp.otherTraps.has(name)).map((name) => `snmp-server enable traps ${name}`),
      ...grouped.map((words) => `snmp-server enable traps ${words}`), ...(snmp.otherTraps.has(CPU_TRAP) ? [`snmp-server enable traps ${CPU_TRAP}`] : []),
      ...(snmp.listenPort === POLL_PORT ? [] : [`snmp-server listen-port ${snmp.listenPort}`]),
    ];
  }

  private userLine({ name, group, engineId, keys }: AsaSnmpUser): string {
    const auth = [...AUTHENTICATION].find(([, protocol]) => protocol === keys.auth?.protocol)?.[0];
    const priv = [...PRIVACY].find(([, protocol]) => protocol === keys.priv?.protocol)?.[0];
    return [
      `snmp-server user ${name} ${group} v3 engineID ${engineId} encrypted`, ...(keys.auth === undefined ? [] : [`auth ${auth} ${colons(keys.auth.key)}`]),
      ...(keys.priv === undefined ? [] : [`priv aes ${priv} ${colons(keys.priv.key)}`]),
    ].join(' ');
  }

  showEngineId(): string { return `Local SNMP engineID: ${bytesToHex(this.snmp.engineId())}`; }

  showGroups(): string {
    const block = (name: string, model: string, read: string, notify: string): string => [
      `${padToWidth(`groupname: ${name}`, 38)}security model:${model} `, `${padToWidth(`readview : ${read}`, 38)}writeview: <no writeview specified>        `,
      `notifyview: ${notify}`, 'row status: active',
    ].join('\n');
    const names = [...new Set([this.snmp.community ?? DEFAULT_COMMUNITY, ...this.snmp.hosts.flatMap((host) => host.community ?? [])])];
    return [
      ...names.flatMap((name) => ['v1', 'v2c'].map((model) => block(name, model, '<no readview specified>', '<no readview specified>'))),
      ...this.snmp.groups.map(({ name, level }) => block(name, `v3 ${level}`, 'def_read_view', 'def_notify_view')),
    ].join('\n\n');
  }

  showHosts(): string {
    return this.snmp.hosts.map((host) => `host ip = ${host.address}, interface = ${host.nameif} ${(host.only === undefined ? ['trap', 'poll'] : [host.only]).join(' ')} ${host.user === undefined ? 'community *****' : host.user} version ${host.version}`).join('\n');
  }

  showUsers(name: string | undefined): string {
    if (name !== undefined && !this.snmp.users.has(name)) return ASA_INVALID_INPUT;
    return [...this.snmp.users.values()].filter((user) => name === undefined || user.name === name).map(({ name: user, group, engineId, keys }) => [
      `User name: ${user}`, `Engine ID: ${engineId}`, 'storage-type: nonvolatile        active access-list: N/A', 'Rowstatus: active',
      `Authentication Protocol: ${keys.auth === undefined ? 'none' : keys.auth.protocol === 'sha1' ? 'SHA' : keys.auth.protocol.toUpperCase()}`,
      `Privacy protocol: ${keys.priv === undefined ? 'None' : keys.priv.protocol.replace('-cisco', '').toUpperCase()}`, `Group name: ${group}`,
    ].join('\n')).join('\n\n');
  }

  showStatistics(): string {
    const { counted } = this.snmp;
    const row = (value: number, words: string, indented = true): string => `${indented ? '    ' : ''}${value} ${words}`;
    return [
      row(counted.received, 'SNMP packets input', false), row(0, 'Bad SNMP version errors'), row(counted.unknownCommunity, 'Unknown community name'), row(0, 'Illegal operation for community name supplied'),
      row(0, 'Encoding errors'), row(counted.get + counted.getNext + counted.getBulk, 'Number of requested variables'), row(0, 'Number of altered variables'), row(counted.get, 'Get-request PDUs'),
      row(counted.getNext, 'Get-next PDUs'), row(counted.getBulk, 'Get-bulk PDUs'), row(counted.set, 'Set-request PDUs (Not supported)'), row(counted.sent, 'SNMP packets output', false),
      row(0, 'Too big errors (Maximum packet size 512)'), row(counted.noSuchName, 'No such name errors'), row(0, 'Bad values errors'), row(0, 'General errors'), row(counted.responses, 'Response PDUs'), row(counted.traps, 'Trap PDUs'),
    ].join('\n');
  }

  clearStatistics(): string {
    for (const key of Object.keys(this.snmp.counted) as (keyof typeof this.snmp.counted)[]) this.snmp.counted[key] = 0;
    return '';
  }
}
