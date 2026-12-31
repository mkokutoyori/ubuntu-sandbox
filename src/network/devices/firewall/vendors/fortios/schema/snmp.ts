import * as rejections from './rejections';
import { IPAddress, IPv6Address, SubnetMask } from '../../../../../core/types';
import { parseDialAddress, type DialAddress } from '../../../../../tcp/dial';
import { PortNumber } from '../../../../../core/ports/PortNumber';
import {
  SNMP_TRAP_EVENTS, stationsInPrefix6, stationsInSubnet, type SnmpInterfaceSelectMethod, type SnmpManagerHost, type SnmpManagerHostType,
  type SnmpEngineIdType, type SnmpStations, type SnmpTrapChannel, type SnmpTrapEvent,
} from '../../../mgmt/FirewallSnmp';
import type { UsmSecurityLevel } from '../../../../../snmp/v3/SnmpV3Message';
import type { UsmAuthProtocol, UsmCredentials, UsmPrivProtocol } from '../../../../../snmp/v3/UsmKeys';
import {
  address, addressMask, choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';
import { parseIpv6Prefix } from '../../../../../core/Ipv6Arithmetic';

const INTERFACE_SELECT_METHODS = [
  { keyword: 'auto', description: 'Set outgoing interface automatically.' },
  { keyword: 'sdwan', description: 'Set outgoing interface by SD-WAN or policy routing rules.' },
  { keyword: 'specify', description: 'Set outgoing interface manually.' },
];

const TRAP_EVENT_HELP: Readonly<Record<SnmpTrapEvent, string>> = Object.freeze({
  'cpu-high': 'Send a trap when CPU usage is high.',
  'mem-low': 'Send a trap when used memory is high, free memory is low, or freeable memory is high.',
  'log-full': 'Send a trap when log disk space becomes low.',
  'intf-ip': 'Send a trap when an interface IP address is changed.',
  'vpn-tun-up': 'Send a trap when a VPN tunnel comes up.',
  'vpn-tun-down': 'Send a trap when a VPN tunnel goes down.',
  'ha-switch': 'Send a trap after an HA failover when the backup unit has taken over.',
  'ha-hb-failure': 'Send a trap when HA heartbeats are not received.',
  'ips-signature': 'Send a trap when IPS detects an attack.',
  'ips-anomaly': 'Send a trap when IPS finds an anomaly.',
  'av-virus': 'Send a trap when AntiVirus finds a virus.',
  'av-oversize': 'Send a trap when AntiVirus finds an oversized file.',
  'av-pattern': 'Send a trap when AntiVirus finds file matching pattern.',
  'av-fragmented': 'Send a trap when AntiVirus finds a fragmented file.',
  'fm-if-change': 'Send a trap when FortiManager interface changes. Send a FortiManager trap.',
  'fm-conf-change': 'Send a trap when a configuration change is made by a FortiGate administrator '
    + 'and the FortiGate is managed by FortiManager.',
  'bgp-established': 'Send a trap when a BGP FSM transitions to the established state.',
  'bgp-backward-transition': 'Send a trap when a BGP FSM goes from a high numbered state to a lower numbered state.',
  'ha-member-up': 'Send a trap when an HA cluster member goes up.',
  'ha-member-down': 'Send a trap when an HA cluster member goes down.',
  'ent-conf-change': 'Send a trap when an entity MIB change occurs (RFC4133).',
  'av-conserve': 'Send a trap when the FortiGate enters conserve mode.',
  'av-bypass': 'Send a trap when the FortiGate enters bypass mode.',
  'av-oversize-passed': 'Send a trap when AntiVirus passes an oversized file.',
  'av-oversize-blocked': 'Send a trap when AntiVirus blocks an oversized file.',
  'ips-pkg-update': 'Send a trap when the IPS signature database or engine is updated.',
  'ips-fail-open': 'Send a trap when the IPS network buffer is full.',
  'temperature-high': 'Send a trap when a temperature sensor registers a temperature that is too high.',
  'voltage-alert': 'Send a trap when a voltage sensor registers a voltage that is outside of the normal range.',
  'power-supply': 'Send a trap when a power supply fails or restores.',
  'faz-disconnect': 'Send a trap when a FortiAnalyzer disconnects from the FortiGate.',
  'faz': 'Send a trap when Fortianalyzer main server failover and alternate server take over, '
    + 'or alternate server failover and main server take over.',
  'fan-failure': 'Send a trap when a fan fails.',
  'wc-ap-up': 'Send a trap when a managed FortiAP comes up.',
  'wc-ap-down': 'Send a trap when a managed FortiAP goes down.',
  'fswctl-session-up': 'Send a trap when a FortiSwitch controller session comes up.',
  'fswctl-session-down': 'Send a trap when a FortiSwitch controller session goes down.',
  'load-balance-real-server-down': 'Send a trap when a server load balance real server goes down.',
  'device-new': 'Send a trap when a new device is found.',
  'per-cpu-high': 'Send a trap when per-CPU usage is high.',
  'dhcp': 'Send a trap when the DHCP server exhausts the IP pool, an IP address already is in use, '
    + 'or a DHCP client interface received a DHCP-NAK.',
  'pool-usage': 'Send a trap about ippool usage.',
  'ippool': 'Send a trap for ippool events.',
  'interface': 'Send a trap for interface event.',
  'ospf-nbr-state-change': 'Send a trap when there has been a change in the state of a non-virtual OSPF neighbor.',
  'ospf-virtnbr-state-change': 'Send a trap when there has been a change in the state of an OSPF virtual neighbor.',
  'enter-intf-bypass': 'Enter interface bypass mode.',
  'exit-intf-bypass': 'Exit interface bypass mode.',
  'dio': 'Send a trap when a digital io event happens.',
});

const EVENTS_OFF_BY_DEFAULT: readonly SnmpTrapEvent[] = Object.freeze([
  'fm-conf-change', 'device-new', 'enter-intf-bypass', 'exit-intf-bypass', 'dio',
]);

const DEFAULT_TRAP_EVENTS: readonly string[] = Object.freeze(
  SNMP_TRAP_EVENTS.filter((event) => !EVENTS_OFF_BY_DEFAULT.includes(event)));

const PERCENT_MIN = 1;
const PERCENT_MAX = 100;

function percent(object: FortiObjectView, attribute: string, byDefault: number): number {
  return Number.parseInt(object.effective(attribute)[0] ?? String(byDefault), 10);
}

const EVENTS_OFF_FOR_USERS: readonly SnmpTrapEvent[] = Object.freeze([
  'power-supply', 'temperature-high', 'voltage-alert', 'fan-failure', 'dio', 'device-new', 'enter-intf-bypass', 'exit-intf-bypass', 'fm-conf-change',
]);

const SNMP_USER_EVENTS: readonly string[] = Object.freeze(
  SNMP_TRAP_EVENTS.filter((event) => !EVENTS_OFF_FOR_USERS.includes(event)));

export const SYSTEM_SNMP_SYSINFO: FortiTableSpec = {
  path: ['system', 'snmp', 'sysinfo'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 80,
  help: 'SNMP system info configuration.',
  attributes: [
    enable('status', 'Enable/disable SNMP.'),
    choice('engine-id-type', 'Local SNMP engineID type (text/hex/mac).', [
      { keyword: 'text', description: 'Use text engineID.' }, { keyword: 'hex', description: 'Use hex engineID.' },
      { keyword: 'mac', description: 'Use MAC address engineID.' },
    ], 'text'),
    { ...text('engine-id', 'Local SNMP engineID string (maximum 27 characters).'), quoted: true, maxLength: 27 },
    text('description', 'System description.'),
    text('contact-info', 'Contact information.'),
    text('location', 'System location.'),
    count('trap-high-cpu-threshold', 'CPU usage when trap is sent.', PERCENT_MIN, PERCENT_MAX, 80),
    count('trap-low-memory-threshold', 'Memory usage when trap is sent.', PERCENT_MIN, PERCENT_MAX, 80),
    count('trap-log-full-threshold', 'Log disk usage when trap is sent.', PERCENT_MIN, PERCENT_MAX, 90),
    count('trap-free-memory-threshold', 'Free memory usage when trap is sent.', PERCENT_MIN, PERCENT_MAX, 5),
    count('trap-freeable-memory-threshold', 'Freeable memory usage when trap is sent.',
      PERCENT_MIN, PERCENT_MAX, 60),
    enable('append-index', 'Enable/disable allowance of appending vdom or interface index in some RFC tables.'),
    enable('non-mgmt-vdom-query', 'Enable/disable allowance of SNMPv3 query from non-management vdoms.'),
  ],
  onCommit(object, context) {
    context.device.applySnmpSysinfo({
      enabled: object.effective('status')[0] === 'enable',
      description: object.effective('description')[0] ?? '',
      contactInfo: object.effective('contact-info')[0] ?? '',
      location: object.effective('location')[0] ?? '',
      engineIdType: (object.effective('engine-id-type')[0] ?? 'text') as SnmpEngineIdType,
      engineId: object.effective('engine-id')[0] ?? '',
      thresholds: {
        freeMemoryPercent: percent(object, 'trap-free-memory-threshold', 5),
        freeableMemoryPercent: percent(object, 'trap-freeable-memory-threshold', 60),
        highCpuPercent: percent(object, 'trap-high-cpu-threshold', 80),
        logFullPercent: percent(object, 'trap-log-full-threshold', 90),
        lowMemoryPercent: percent(object, 'trap-low-memory-threshold', 80),
      },
    });
  },
};

const MIB_VIEW_MAX_INCLUDES = 16;
const MIB_VIEW_MAX_EXCLUDES = 64;
const OBJECT_IDENTIFIER = /^\.?\d+(\.\d+)*$/;

function subtrees(values: readonly string[]): string[] {
  return values.map((value) => value.replace(/^\./, ''));
}

export const SYSTEM_SNMP_MIB_VIEW: FortiTableSpec = {
  path: ['system', 'snmp', 'mib-view'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 81,
  help: 'SNMP Access Control MIB View configuration.',
  attributes: [
    { ...word('name', 'MIB view name.'), readOnly: true },
    { ...word('exclude', 'OID subtrees to be excluded in the view. Maximum 64 allowed.'), multiValue: true, defaultValue: [] },
    { ...word('include', 'OID subtrees to be included in the view. Maximum 16 allowed.'), multiValue: true, defaultValue: [] },
  ],
  onCommit(object, context) {
    const include = object.effective('include');
    const exclude = object.effective('exclude');
    if (include.length > MIB_VIEW_MAX_INCLUDES) return `a MIB view includes at most ${MIB_VIEW_MAX_INCLUDES} subtrees.`;
    if (exclude.length > MIB_VIEW_MAX_EXCLUDES) return `a MIB view excludes at most ${MIB_VIEW_MAX_EXCLUDES} subtrees.`;
    const invalid = [...include, ...exclude].find((oid) => !OBJECT_IDENTIFIER.test(oid));
    if (invalid !== undefined) return `invalid OID "${invalid}".`;
    context.device.applySnmpMibView({
      name: object.key, include: subtrees(include), exclude: subtrees(exclude),
    });
  },
  onDelete(key, context) {
    context.device.removeSnmpMibView(key);
  },
};

const HOST_MASK = '255.255.255.255';

const UNSET_ADDRESS = '0.0.0.0';
const UNSET_ADDRESS6 = '::';
const ANY_PREFIX6 = '::/0';

function address6(name: string, help: string): FortiAttributeSpec {
  return {
    name, help, quoted: false, parts: [{ name, type: 'WORD', description: 'IPv6 address.' }], defaultValue: [UNSET_ADDRESS6],
    acceptsValue: (value) => parseIpv6Prefix(`${value}/128`) !== null,
    expectedValue: 'an IPv6 address such as `2001:db8::10`.',
  };
}

function managerTable(
  family: 'IPv4' | 'IPv6', table: 'hosts' | 'hosts6', renderOrder: number, keyHelp: string, addressing: readonly FortiAttributeSpec[],
): FortiTableSpec {
  return {
    path: [table],
    getAfter: 'name',
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'global',
    accessGroup: 'sysgrp',
    renderOrder,
    help: family === 'IPv4' ? 'Configure IPv4 SNMP managers (hosts).' : 'Configure IPv6 SNMP managers.',
    attributes: [
      { ...word('id', keyHelp), readOnly: true },
      enable('ha-direct', 'Enable/disable direct management of HA cluster members.'),
      choice('host-type', 'Control whether the SNMP manager sends SNMP queries, receives SNMP traps, or both.', [
        { keyword: 'any', description: 'Accept queries from and send traps to this SNMP manager.' },
        { keyword: 'query', description: 'Accept queries from this SNMP manager but do not send traps.' },
        {
          keyword: 'trap',
          description: 'Send traps to this SNMP manager but do not accept SNMP queries from this SNMP manager.',
        },
      ], 'any'),
      choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', INTERFACE_SELECT_METHODS, 'auto'),
      {
        ...reference('interface', 'Specify outgoing interface to reach server.', ['system interface']),
        availableWhen: (object) => object.effective('interface-select-method')[0] === 'specify',
        hiddenErrorAt: 'value',
      },
      ...addressing,
      count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
    ],
  };
}

const SNMP_COMMUNITY_HOSTS = managerTable('IPv4', 'hosts', 83, 'Host entry ID.', [
  {
    ...addressMask('ip', 'IPv4 address of the SNMP manager (host).', [UNSET_ADDRESS, UNSET_ADDRESS]),
    optionalParts: 1,
    completesWith: [HOST_MASK],
    rejects: rejections.invalidAddressValue('ip'),
  },
  { ...address('source-ip', 'Source IPv4 address for SNMP traps.', UNSET_ADDRESS), rejects: rejections.nodeCheckedAddress('source-ip') },
]);

const SNMP_COMMUNITY_HOSTS6 = managerTable('IPv6', 'hosts6', 83.2, 'Host6 entry ID.', [
  {
    name: 'ipv6', help: 'SNMP manager IPv6 address prefix.', quoted: false,
    parts: [{ name: 'prefix', type: 'WORD', description: 'IPv6 address and prefix length, <address>/<0-128>.' }],
    defaultValue: [ANY_PREFIX6],
    rejects: rejections.invalidIpv6Prefix,
    acceptsValue: (value) => parseIpv6Prefix(value) !== null,
    expectedValue: 'an IPv6 prefix such as `2001:db8::/64`.',
  },
  address6('source-ipv6', 'Source IPv6 address for SNMP traps.'),
]);

function given(...values: readonly (string | undefined)[]): DialAddress[] {
  return values.flatMap((value) => (value === undefined || value === UNSET_ADDRESS || value === UNSET_ADDRESS6 ? [] : parseDialAddress(value) ?? []));
}

function managers(object: FortiObjectView, table: 'hosts' | 'hosts6'): SnmpManagerHost[] {
  return object.childEntries(table).map((entry) => {
    const method = (entry.effective('interface-select-method')[0] ?? 'auto') as SnmpInterfaceSelectMethod;
    return {
      id: `${table} ${entry.key}`,
      stations: stationsOf(entry, table),
      hostType: (entry.effective('host-type')[0] ?? 'any') as SnmpManagerHostType,
      haDirect: entry.effective('ha-direct')[0] === 'enable',
      sources: given(entry.effective(table === 'hosts' ? 'source-ip' : 'source-ipv6')[0]),
      interfaceSelectMethod: method,
      iface: method === 'specify' ? entry.effective('interface')[0] ?? null : null,
      vrf: Number.parseInt(entry.effective('vrf-select')[0] ?? '0', 10),
    };
  });
}

function stationsOf(entry: FortiObjectView, table: 'hosts' | 'hosts6'): SnmpStations {
  if (table === 'hosts') {
    const [ip, mask] = entry.effective('ip');
    return stationsInSubnet(new IPAddress(ip ?? UNSET_ADDRESS), new SubnetMask(mask ?? UNSET_ADDRESS));
  }
  const prefix = parseIpv6Prefix(entry.effective('ipv6')[0] ?? ANY_PREFIX6) ?? parseIpv6Prefix(ANY_PREFIX6)!;
  return stationsInPrefix6(new IPv6Address(prefix.address), prefix.prefixLength);
}

function trapChannel(object: FortiObjectView, version: 'v1' | 'v2c'): SnmpTrapChannel {
  return {
    enabled: object.effective(`trap-${version}-status`)[0] === 'enable',
    localPort: PortNumber.of(Number.parseInt(object.effective(`trap-${version}-lport`)[0] ?? '162', 10)),
    remotePort: PortNumber.of(Number.parseInt(object.effective(`trap-${version}-rport`)[0] ?? '162', 10)),
  };
}

function queryPort(object: FortiObjectView, attribute: string): PortNumber {
  return PortNumber.of(Number.parseInt(object.effective(attribute)[0] ?? '161', 10));
}

export const SYSTEM_SNMP_COMMUNITY: FortiTableSpec = {
  path: ['system', 'snmp', 'community'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 82,
  help: 'SNMP community configuration.',
  attributes: [
    { ...word('id', 'Community ID.'), readOnly: true },
    reference('mib-view', 'SNMP access control MIB view.', ['system snmp mib-view']),
    { ...word('name', 'Community name.'), rejects: rejections.unusableCommunityName },
    count('query-v1-port', 'SNMP v1 query port (default = 161).', 1, 65535, 161),
    enable('query-v1-status', 'Enable/disable SNMP v1 queries.', true),
    count('query-v2c-port', 'SNMP v2c query port (default = 161).', 0, 65535, 161),
    enable('query-v2c-status', 'Enable/disable SNMP v2c queries.', true),
    enable('status', 'Enable/disable this SNMP community.', true),
    {
      name: 'events',
      help: 'SNMP trap events.',
      quoted: false,
      multiValue: true,
      parts: [{
        name: 'events', type: 'ENUM', description: 'SNMP trap event.',
        values: SNMP_TRAP_EVENTS.map((event) => ({ keyword: event, description: TRAP_EVENT_HELP[event] })),
      }],
      defaultValue: DEFAULT_TRAP_EVENTS,
    },
    count('trap-v1-lport', 'SNMP v1 trap local port (default = 162).', 1, 65535, 162),
    count('trap-v1-rport', 'SNMP v1 trap remote port (default = 162).', 1, 65535, 162),
    enable('trap-v1-status', 'Enable/disable SNMP v1 traps.', true),
    count('trap-v2c-lport', 'SNMP v2c trap local port (default = 162).', 1, 65535, 162),
    count('trap-v2c-rport', 'SNMP v2c trap remote port (default = 162).', 1, 65535, 162),
    enable('trap-v2c-status', 'Enable/disable SNMP v2c traps.', true),
    refList('vdoms', 'SNMP access control VDOMs.', ['vdom']),
  ],
  children: [SNMP_COMMUNITY_HOSTS, SNMP_COMMUNITY_HOSTS6],
  maxEntries: () => 3,
  onCommit(object, context) {
    if ((object.effective('name')[0] ?? '') === '') {
      return "community name can not be empty\nnode_check_object fail! for name is empty.\nAttribute 'name' MUST be set.";
    }
    context.device.applySnmpCommunity({
      id: object.key,
      name: object.effective('name')[0] ?? '',
      enabled: object.effective('status')[0] === 'enable',
      hosts: [...managers(object, 'hosts'), ...managers(object, 'hosts6')],
      queryV1: {
        enabled: object.effective('query-v1-status')[0] === 'enable',
        port: queryPort(object, 'query-v1-port'),
      },
      queryV2c: {
        enabled: object.effective('query-v2c-status')[0] === 'enable',
        port: queryPort(object, 'query-v2c-port'),
      },
      mibView: object.effective('mib-view')[0] ?? '',
      vdoms: [...object.effective('vdoms')],
      events: object.effective('events') as readonly SnmpTrapEvent[],
      trapV1: trapChannel(object, 'v1'),
      trapV2c: trapChannel(object, 'v2c'),
    });
  },
  onDelete(key, context) {
    context.device.removeSnmpCommunity(key);
  },
};

const AUTH_PROTOCOLS: Readonly<Record<string, UsmAuthProtocol>> = Object.freeze({
  md5: 'md5', sha: 'sha1', sha224: 'sha224', sha256: 'sha256', sha384: 'sha384', sha512: 'sha512',
});

const PRIV_PROTOCOLS: Readonly<Record<string, UsmPrivProtocol>> = Object.freeze({
  aes: 'aes128', des: 'des', aes256: 'aes256', aes256cisco: 'aes256-cisco',
});

const authenticates = (object: FortiObjectView): boolean => object.effective('security-level')[0] !== 'no-auth-no-priv';
const encrypts = (object: FortiObjectView): boolean => object.effective('security-level')[0] === 'auth-priv';

function userCredentials(object: FortiObjectView): UsmCredentials {
  if (!authenticates(object)) return {};
  const auth = { protocol: AUTH_PROTOCOLS[object.effective('auth-proto')[0]] ?? 'sha1', passphrase: object.effective('auth-pwd')[0] ?? '' };
  if (!encrypts(object)) return { auth };
  return { auth, priv: { protocol: PRIV_PROTOCOLS[object.effective('priv-proto')[0]] ?? 'aes128', passphrase: object.effective('priv-pwd')[0] ?? '' } };
}

export const SYSTEM_SNMP_USER: FortiTableSpec = {
  path: ['system', 'snmp', 'user'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 83.5,
  help: 'SNMP user configuration.',
  attributes: [
    { ...word('name', 'SNMP user name.'), readOnly: true },
    enable('status', 'Enable/disable this SNMP user.', true),
    enable('trap-status', 'Enable/disable traps for this SNMP user.', true),
    count('trap-lport', 'SNMPv3 local trap port (default = 162).', 1, 65535, 162),
    count('trap-rport', 'SNMPv3 trap remote port (default = 162).', 1, 65535, 162),
    enable('queries', 'Enable/disable SNMP queries for this user.', true),
    count('query-port', 'SNMPv3 query port (default = 161).', 1, 65535, 161),
    { ...address('notify-hosts', 'SNMP managers to send notifications (traps) to.'), multiValue: true },
    { ...address6('notify-hosts6', 'IPv6 SNMP managers to send notifications (traps) to.'), multiValue: true, defaultValue: [] },
    { ...address('source-ip', 'Source IP for SNMP trap.', UNSET_ADDRESS), rejects: rejections.nodeCheckedAddress('source-ip') },
    address6('source-ipv6', 'Source IPv6 for SNMP trap.'),
    enable('ha-direct', 'Enable/disable direct management of HA cluster members.'),
    {
      name: 'events', help: 'SNMP notifications (traps) to send.', quoted: false, multiValue: true,
      parts: [{
        name: 'events', type: 'ENUM', description: 'SNMP notifications (traps) to send.',
        values: SNMP_TRAP_EVENTS.map((event) => ({ keyword: event, description: TRAP_EVENT_HELP[event] })),
      }],
      defaultValue: SNMP_USER_EVENTS,
    },
    reference('mib-view', 'SNMP access control MIB view.', ['system snmp mib-view']),
    refList('vdoms', 'SNMP access control VDOMs.', ['vdom']),
    choice('security-level', 'Security level for message authentication and encryption.', [
      { keyword: 'no-auth-no-priv', description: 'Message with no authentication and no privacy (encryption).' },
      { keyword: 'auth-no-priv', description: 'Message with authentication but no privacy (encryption).' },
      { keyword: 'auth-priv', description: 'Message with authentication and privacy (encryption).' },
    ], 'no-auth-no-priv'),
    {
      ...choice('auth-proto', 'Authentication protocol.', [
        { keyword: 'md5', description: 'HMAC-MD5-96 authentication protocol.' },
        { keyword: 'sha', description: 'HMAC-SHA-96 authentication protocol.' },
        { keyword: 'sha224', description: 'HMAC-SHA224 authentication protocol.' },
        { keyword: 'sha256', description: 'HMAC-SHA256 authentication protocol.' },
        { keyword: 'sha384', description: 'HMAC-SHA384 authentication protocol.' },
        { keyword: 'sha512', description: 'HMAC-SHA512 authentication protocol.' },
      ], 'sha'),
      availableWhen: authenticates,
    },
    { ...text('auth-pwd', 'Password for authentication protocol.'), quoted: true, secret: true, availableWhen: authenticates },
    {
      ...choice('priv-proto', 'Privacy (encryption) protocol.', [
        { keyword: 'aes', description: 'CFB128-AES-128 symmetric encryption protocol.' },
        { keyword: 'des', description: 'CBC-DES symmetric encryption protocol.' },
        { keyword: 'aes256', description: 'CFB128-AES-256 symmetric encryption protocol.' },
        { keyword: 'aes256cisco', description: 'CFB128-AES-256 symmetric encryption protocol compatible with CISCO.' },
      ], 'aes'),
      availableWhen: encrypts,
    },
    { ...text('priv-pwd', 'Password for privacy (encryption) protocol.'), quoted: true, secret: true, availableWhen: encrypts },
    choice('interface-select-method', 'Specify how to select outgoing interface to reach server.', INTERFACE_SELECT_METHODS, 'auto'),
    {
      ...reference('interface', 'Specify outgoing interface to reach server.', ['system interface']),
      availableWhen: (object: FortiObjectView) => object.effective('interface-select-method')[0] === 'specify',
    },
    count('vrf-select', 'VRF ID used for connection to server.', 0, 511, 0),
  ],
  onCommit(object, context) {
    if (authenticates(object) && (object.effective('auth-pwd')[0] ?? '') === '') return "Attribute 'auth-pwd' MUST be set.";
    if (encrypts(object) && (object.effective('priv-pwd')[0] ?? '') === '') return "Attribute 'priv-pwd' MUST be set.";
    context.device.applySnmpUser({
      id: object.key,
      name: object.key,
      enabled: object.effective('status')[0] === 'enable',
      level: (object.effective('security-level')[0] ?? 'no-auth-no-priv') as UsmSecurityLevel,
      credentials: userCredentials(object),
      queries: { enabled: object.effective('queries')[0] === 'enable', port: queryPort(object, 'query-port') },
      traps: {
        enabled: object.effective('trap-status')[0] === 'enable',
        localPort: PortNumber.of(Number(object.effective('trap-lport')[0])),
        remotePort: PortNumber.of(Number(object.effective('trap-rport')[0])),
      },
      notifyHosts: given(...object.effective('notify-hosts'), ...object.effective('notify-hosts6')),
      sources: given(object.effective('source-ip')[0], object.effective('source-ipv6')[0]),
      haDirect: object.effective('ha-direct')[0] === 'enable',
      interfaceSelectMethod: (object.effective('interface-select-method')[0] ?? 'auto') as SnmpInterfaceSelectMethod,
      iface: object.effective('interface')[0] || null,
      vrf: Number(object.effective('vrf-select')[0] ?? '0'),
      mibView: object.effective('mib-view')[0] ?? '',
      vdoms: [...object.effective('vdoms')],
      events: object.effective('events') as readonly SnmpTrapEvent[],
    });
  },
  onDelete(key, context) {
    context.device.removeSnmpUser(key);
  },
};

export const SNMP_SPECS: readonly FortiTableSpec[] = [
  SYSTEM_SNMP_SYSINFO, SYSTEM_SNMP_MIB_VIEW, SYSTEM_SNMP_COMMUNITY, SYSTEM_SNMP_USER,
];
