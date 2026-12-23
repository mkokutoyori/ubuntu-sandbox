import {
  address, addressMask, choice, count, enable, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiTableSpec,
} from './types';
import { AS_NUMBER_MAX } from '../../../routing/FirewallBgp';
import {
  maskPrefixLength, parseAccessListPrefix, type AccessListRule,
} from '../../../routing/AccessList';
import type { KeyLifetime } from '../../../routing/DynamicRoutingTypes';
import type { IpPrefixEntry } from '../../../../router/policy/IpPrefixList';
import * as rejections from './rejections';
import { invalidAddressKey, invalidAddressValue, invalidAsNumber, invalidCommunity, zeroRemoteAs } from './rejections';
import { isValidIPv4, isValidSubnetMask } from '../../../../../core/ip';

const filtersByWildcard = (object: FortiObjectView): boolean => (object.effective('wildcard')[0] ?? '') !== '';

const ACCESS_LIST_RULE: FortiTableSpec = {
  path: ['router', 'access-list', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Rule.',
  attributes: [
    { ...word('id', 'Rule ID.'), readOnly: true },
    choice('action', 'Permit or deny this IP address and netmask prefix.', [
      { keyword: 'permit', description: 'Permit or allow this prefix.' },
      { keyword: 'deny', description: 'Deny this prefix.' },
    ], 'permit'),
    {
      ...addressMask('prefix',
        'IPv4 prefix to define regular filter criteria, such as "any" or subnets.',
        ['any']),
      showDefault: true,
      unsetWhenEmpty: true,
      optionalParts: 1,
      replacesOnSet: { wildcard: null, 'exact-match': null },
      acceptsValue: (value) =>
        value === 'any' || isValidIPv4(value) || isValidSubnetMask(value),
      expectedValue: 'either `any` or an address and a netmask, '
        + 'such as `10.1.0.0 255.255.0.0`.',
    },
    {
      name: 'wildcard', help: 'Wildcard to define Cisco-style wildcard filter criteria.', quoted: false,
      parts: [{ name: 'wildcard', type: 'IP_ADDR', description: 'IPv4 address.' }, { name: 'wildcard-mask', type: 'IP_ADDR', description: 'Wildcard mask.' }],
      replacesOnSet: { prefix: [''], 'exact-match': [''] },
    },
    { ...enable('exact-match', 'Enable/disable exact match.'), omittedAt: '' },
  ],
};

export const ROUTER_ACCESS_LIST: FortiTableSpec = {
  path: ['router', 'access-list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 229,
  help: 'Configure access lists.',
  attributes: [
    { ...word('name', 'Access list name.'), readOnly: true },
    text('comments', 'Comment.'),
  ],
  children: [ACCESS_LIST_RULE],
  onCommit(object, context) {
    const rules: AccessListRule[] = [];
    for (const entry of object.childEntries('rule')) {
      const byWildcard = filtersByWildcard(entry);
      const [network = '', wildcard = ''] = byWildcard ? entry.effective('wildcard') : [];
      const prefix = parseAccessListPrefix(byWildcard ? [network, '255.255.255.255'] : entry.effective('prefix'));
      if (!prefix) {
        return `rule ${entry.key} needs \`set prefix any\` or an address and a netmask.`;
      }
      rules.push({
        id: Number.parseInt(entry.key, 10),
        action: entry.effective('action')[0] === 'deny' ? 'deny' : 'permit',
        prefix,
        wildcard: byWildcard ? wildcard : undefined,
        exactMatch: !byWildcard && entry.effective('exact-match')[0] === 'enable',
      });
    }
    context.device.applyAccessList({
      name: object.key,
      comments: object.effective('comments')[0] || undefined,
      rules,
    });
  },
  onDelete(key, context) {
    context.device.removeAccessList(key);
  },
};

const INVALID_PREFIX_RANGE = 'Invalid prefix range -- make sure: len < ge-value <= le-valueobject check operator error, -650, discard the setting';

const PREFIX_LIST_RULE: FortiTableSpec = {
  path: ['router', 'prefix-list', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'IPv4 prefix list rule.',
  attributes: [
    { ...word('id', 'Rule ID.'), readOnly: true },
    choice('action', 'Permit or deny this IP address and netmask prefix.', [
      { keyword: 'permit', description: 'Allow or permit packets that match this rule.' },
      { keyword: 'deny', description: 'Deny packets that match this rule.' },
    ], 'permit'),
    {
      ...addressMask('prefix',
        'IPv4 prefix to define regular filter criteria, such as "any" or subnets.',
        ['any']),
      showDefault: true,
      optionalParts: 1,
      acceptsValue: (value) =>
        value === 'any' || isValidIPv4(value) || isValidSubnetMask(value),
      expectedValue: 'either `any` or an address and a netmask, '
        + 'such as `10.1.0.0 255.255.0.0`.',
      rejects: (value) => (value === 'any' ? null : invalidAddressValue('prefix')(value)),
    },
    { ...count('ge', 'Minimum prefix length to be matched.', 0, 32, 0), defaultValue: [''], unsetWhenEmpty: true, showDefault: true },
    { ...count('le', 'Maximum prefix length to be matched.', 0, 32, 0), defaultValue: [''], unsetWhenEmpty: true, showDefault: true },
  ],
  onCommit(object) {
    const [, mask] = object.effective('prefix');
    const length = mask !== undefined && isValidSubnetMask(mask) ? maskPrefixLength(mask) : 0;
    const greaterEqual = Number.parseInt(object.effective('ge')[0] ?? '0', 10) || 0;
    const lessEqual = Number.parseInt(object.effective('le')[0] ?? '0', 10) || 0;
    const inverted = (greaterEqual > 0 && (greaterEqual <= length || (lessEqual > 0 && greaterEqual > lessEqual)))
      || (lessEqual > 0 && lessEqual < length);
    if (inverted) return INVALID_PREFIX_RANGE;
  },
};

export const ROUTER_PREFIX_LIST: FortiTableSpec = {
  path: ['router', 'prefix-list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 228,
  help: 'Configure IPv4 prefix lists.',
  attributes: [
    { ...word('name', 'Prefix list name.'), readOnly: true },
    text('comments', 'Comment.'),
  ],
  children: [PREFIX_LIST_RULE],
  onCommit(object, context) {
    const rules: IpPrefixEntry[] = [];
    for (const entry of object.childEntries('rule')) {
      const prefix = parseAccessListPrefix(entry.effective('prefix'));
      if (!prefix) {
        return `rule ${entry.key} needs \`set prefix any\` or an address and a netmask.`;
      }
      rules.push({
        index: Number.parseInt(entry.key, 10),
        action: entry.effective('action')[0] === 'deny' ? 'deny' : 'permit',
        network: prefix.network,
        prefixLength: prefix.any ? 0 : maskPrefixLength(prefix.mask),
        greaterEqual: entry.isExplicit('ge')
          ? Number.parseInt(entry.effective('ge')[0] ?? '0', 10) : undefined,
        lessEqual: entry.isExplicit('le')
          ? Number.parseInt(entry.effective('le')[0] ?? '0', 10) : undefined,
      });
    }
    context.device.applyPrefixList({
      name: object.key,
      comments: object.effective('comments')[0] || undefined,
      rules,
    });
  },
  onDelete(key, context) {
    context.device.removePrefixList(key);
  },
};

const RIP_NETWORK: FortiTableSpec = {
  path: ['router', 'rip', 'network'],
  getAfter: 'neighbor',
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Network table.',
  attributes: [
    { ...word('id', 'Entry identifier.'), readOnly: true },
    addressMask('prefix', 'Network prefix carried by RIP.', ['0.0.0.0', '0.0.0.0']),
  ],
};

const RIP_INTERFACE: FortiTableSpec = {
  path: ['router', 'rip', 'interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'RIP interface configuration.',
  attributes: [
    { ...word('name', 'Interface name.'), readOnly: true },
    choice('send-version', 'Version this interface sends.', [
      { keyword: '1', description: 'RIPv1.' },
      { keyword: '2', description: 'RIPv2.' },
    ], '2'),
    choice('receive-version', 'Version this interface accepts.', [
      { keyword: '1', description: 'RIPv1.' },
      { keyword: '2', description: 'RIPv2.' },
    ], '2'),
    choice('auth-mode', 'Authentication mode.', [
      { keyword: 'none', description: 'None.' },
      { keyword: 'text', description: 'Clear text authentication.' },
      { keyword: 'md5', description: 'Meticulous MD5 mode.' },
    ], 'none'),
    { ...text('auth-string', 'RIP authentication string (password).'), secret: true },
    reference('auth-keychain', 'Authentication key-chain name.', ['router key-chain']),
  ],
};

const RIP_REDISTRIBUTE_SOURCES = ['connected', 'static', 'ospf', 'bgp', 'isis'];

export const RIP_REDISTRIBUTE: FortiTableSpec = {
  path: ['router', 'rip', 'redistribute'],
  keyOnConfigLine: true,
  getAfter: 'passive-interface',
  predefined: RIP_REDISTRIBUTE_SOURCES,
  getRowLine: entry => `name:     ${entry.key}       status: ${entry.effective('status')[0]}            metric: ${entry.effective('metric')[0]}           routemap: ${entry.effective('routemap')[0] ?? ''}`.trimEnd(),
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 3,
  help: 'Redistribute configuration.',
  attributes: [
    { ...word('name', 'Redistribute name.'), readOnly: true },
    choice('status', 'Status.', [
      { keyword: 'enable', description: 'Enable setting.' },
      { keyword: 'disable', description: 'Disable setting.' },
    ], 'disable'),
    count('metric', 'Redistribute metric setting.', 0, 16, 0),
    { ...reference('routemap', 'Route map name.', ['router route-map']), datasourceReference: true },
  ],
};

export const ROUTER_RIP: FortiTableSpec = {
  path: ['router', 'rip'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 232,
  help: 'Configure RIP.',
  attributes: [
    enable('default-information-originate', 'Advertise a default route.'),
    count('default-metric', 'Default metric.', 1, 16, 1),
    count('max-out-metric', "Maximum metric allowed to output(0 means 'not set').", 0, 16, 0),
    text('passive-interface', 'Interfaces that listen without advertising.'),
    count('update-timer', 'Update timer in seconds.', 1, 2147483647, 30),
    count('timeout-timer', 'Timeout timer in seconds.', 1, 2147483647, 180),
    count('garbage-timer', 'Garbage timer in seconds.', 1, 2147483647, 120),
    choice('version', 'RIP version this router speaks.', [
      { keyword: '1', description: 'RIPv1 — classful, broadcast.' },
      { keyword: '2', description: 'RIPv2 — classless, multicast 224.0.0.9.' },
    ], '2'),
  ],
  children: [RIP_NETWORK, RIP_INTERFACE, RIP_REDISTRIBUTE],
  onCommit(object, context) {
    return context.device.applyRip({
      redistribute: object.childEntries('redistribute')
        .filter(entry => entry.effective('status')[0] === 'enable')
        .map(entry => ({
          source: entry.key,
          metric: Number.parseInt(entry.effective('metric')[0] ?? '0', 10),
          routeMap: entry.effective('routemap')[0] || undefined,
        })),
      enabled: object.childEntries('network').length > 0,
      version: object.effective('version')[0] === '1' ? 1 : 2,
      networks: object.childEntries('network').map(entry => ({
        id: entry.key,
        prefix: entry.effective('prefix')[0] ?? '0.0.0.0',
        mask: entry.effective('prefix')[1] ?? '0.0.0.0',
        area: '',
      })),
      passiveInterfaces: [...object.effective('passive-interface')],
      defaultInformationOriginate:
        object.effective('default-information-originate')[0] === 'enable',
      interfaces: object.childEntries('interface').map(entry => ({
        name: entry.key,
        sendVersion: entry.effective('send-version')[0] === '1' ? 1 : 2,
        receiveVersion: entry.effective('receive-version')[0] === '1' ? 1 : 2,
        authMode: entry.effective('auth-mode')[0] === 'text' ? 'text' as const
          : entry.effective('auth-mode')[0] === 'md5' ? 'md5' as const : undefined,
        authString: entry.effective('auth-string')[0],
        authKeychain: entry.effective('auth-keychain')[0] || undefined,
      })),
    });
  },
};

const OSPF_HELLO_SECONDS = 10;
const OSPF_DEAD_SECONDS = 40;

const OSPF_AREA: FortiTableSpec = {
  path: ['router', 'ospf', 'area'],
  kind: 'table',
  keyType: 'address',
  keyRejects: invalidAddressKey('id', 'Invalid ip address', -8, false),
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'OSPF area configuration.',
  attributes: [
    { ...word('id', 'Area identifier, in dotted form.'), readOnly: true },
    choice('type', 'Area type.', [
      { keyword: 'regular', description: 'Ordinary area.' },
      { keyword: 'nssa', description: 'Not-so-stubby area.' },
      { keyword: 'stub', description: 'Stub area.' },
    ], 'regular'),
  ],
};

const OSPF_NETWORK: FortiTableSpec = {
  path: ['router', 'ospf', 'network'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'OSPF network configuration.',
  attributes: [
    { ...word('id', 'Entry identifier.'), readOnly: true },
    addressMask('prefix', 'Prefix whose interfaces join the area.',
      ['0.0.0.0', '0.0.0.0']),
    address('area', 'Area this prefix belongs to.', '0.0.0.0'),
  ],
};

const OSPF_MD5_KEYS: FortiTableSpec = {
  path: ['md5-keys'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 4,
  help: 'MD5 key.',
  attributes: [
    { ...word('id', 'Key identifier.'), readOnly: true },
    { ...text('key-string', 'Password for the key.'), quoted: true, secret: true },
  ],
};

const OSPF_INTERFACE: FortiTableSpec = {
  path: ['router', 'ospf', 'ospf-interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 3,
  help: 'OSPF interface configuration.',
  attributes: [
    { ...word('name', 'Entry name.'), readOnly: true },
    reference('interface', 'Interface this entry configures.', ['system interface']),
    count('cost', 'Interface cost.', 0, 65535, 0),
    count('hello-interval', 'Hello interval, in seconds.', 0, 65535, 0),
    count('dead-interval', 'Dead interval, in seconds.', 0, 65535, 0),
    count('priority', 'Designated-router election priority.', 0, 255, 1),
    choice('network-type', 'Network type of this interface.', [
      { keyword: 'broadcast', description: 'Broadcast — elects a DR.' },
      { keyword: 'point-to-point', description: 'Point to point.' },
      { keyword: 'non-broadcast', description: 'Non-broadcast multi-access.' },
    ], 'broadcast'),
    choice('authentication', 'Authentication expected on this interface.', [
      { keyword: 'none', description: 'No authentication.' },
      { keyword: 'text', description: 'Cleartext password.' },
      { keyword: 'message-digest', description: 'Message digest (keyed MD5, RFC 2328 §D).' },
    ], 'none'),
    {
      ...text('authentication-key', 'Cleartext authentication password.'),
      quoted: true, secret: true,
      availableWhen: (view) => view.effective('authentication')[0] === 'text',
    },
    choice('bfd', 'Bidirectional Forwarding Detection (BFD).', [
      { keyword: 'global', description: 'Use the global BFD setting of the OSPF process.' },
      { keyword: 'enable', description: 'Enable BFD on this interface.' },
      { keyword: 'disable', description: 'Disable BFD on this interface.' },
    ], 'global'),
  ],
  children: [OSPF_MD5_KEYS],
};

function ospfRedistribute(process: 'ospf' | 'ospf6'): FortiTableSpec {
  return {
    path: ['router', process, 'redistribute'],
    keyOnConfigLine: true,
    predefined: ['connected', 'static', 'rip', 'bgp', 'isis'],
    getRowLine: entry => `name:     ${entry.key}       status: ${entry.effective('status')[0]}            metric: ${entry.effective('metric')[0]}           routemap: ${entry.effective('routemap')[0] ?? ''}`.trimEnd(),
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'netgrp',
    renderOrder: 3,
    help: 'Redistribute configuration.',
    attributes: [
      { ...word('name', 'Redistribute name.'), readOnly: true },
      choice('status', 'Status.', [
        { keyword: 'enable', description: 'Enable setting.' },
        { keyword: 'disable', description: 'Disable setting.' },
      ], 'disable'),
      count('metric', 'Redistribute metric setting.', 0, 16777214, 0),
      { ...reference('routemap', 'Route map name.', ['router route-map']), datasourceReference: true },
      choice('metric-type', 'Metric type.', [
        { keyword: '1', description: 'Type 1.' },
        { keyword: '2', description: 'Type 2.' },
      ], '2'),
      ...(process === 'ospf' ? [count('tag', 'Tag value.', 0, 4294967295, 0)] : []),
    ],
  };
}

export const ROUTER_OSPF: FortiTableSpec = {
  path: ['router', 'ospf'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 234,
  help: 'Configure OSPF.',
  attributes: [
    { ...address('router-id', 'Router ID, in dotted form.', '0.0.0.0'), rejects: invalidAddressValue('router-id') },
    enable('bfd', 'Bidirectional Forwarding Detection (BFD).'),
    reference('distribute-list-in', 'Filter incoming routes.',
      ['router access-list', 'router prefix-list']),
    choice('abr-type', 'Area border router type.', [
      { keyword: 'cisco', description: 'Cisco.' },
      { keyword: 'ibm', description: 'IBM.' },
      { keyword: 'shortcut', description: 'Shortcut.' },
      { keyword: 'standard', description: 'Standard.' },
    ], 'standard'),
    count('auto-cost-ref-bandwidth', 'Reference bandwidth in terms of megabits per second.', 1, 1000000, 1000),
    choice('default-information-originate', 'Enable/disable generation of default route.', [
      { keyword: 'enable', description: 'Enable generation of default route.' },
      { keyword: 'always', description: 'Always generate the default route.' },
      { keyword: 'disable', description: 'Disable generation of default route.' },
    ], 'disable'),
    count('default-metric', 'Default metric of redistribute routes.', 1, 16777214, 10),
    {
      ...text('passive-interface', 'Interfaces that listen without advertising.'),
      multiValue: true,
    },
  ],
  children: [
    ...[OSPF_AREA, OSPF_INTERFACE, OSPF_NETWORK].map(child => ({ ...child, getAfter: 'default-metric' })),
    ospfRedistribute('ospf'),
  ],
  onCommit(object, context) {
    if (object.isExplicit('router-id')
      && object.effective('router-id')[0] === '0.0.0.0') {
      return 'a router ID of 0.0.0.0 is invalid (RFC 2328 §C.1).';
    }

    return context.device.applyOspf({
      enabled: object.childEntries('network').length > 0,
      routerId: object.effective('router-id')[0] ?? '0.0.0.0',
      areas: object.childEntries('area').map(entry => ({
        id: entry.key,
        type: entry.effective('type')[0] ?? 'regular',
      })),
      networks: object.childEntries('network').map(entry => ({
        id: entry.key,
        prefix: entry.effective('prefix')[0] ?? '0.0.0.0',
        mask: entry.effective('prefix')[1] ?? '0.0.0.0',
        area: entry.effective('area')[0] ?? '0.0.0.0',
      })),
      interfaces: object.childEntries('ospf-interface').map(entry => ({
        name: entry.key,
        iface: entry.effective('interface')[0] ?? '',
        cost: Number.parseInt(entry.effective('cost')[0] ?? '0', 10),
        helloIntervalSec: Number.parseInt(entry.effective('hello-interval')[0] ?? '0', 10) || OSPF_HELLO_SECONDS,
        deadIntervalSec: Number.parseInt(entry.effective('dead-interval')[0] ?? '0', 10) || OSPF_DEAD_SECONDS,
        priority: Number.parseInt(entry.effective('priority')[0] ?? '1', 10),
        networkType: entry.effective('network-type')[0] ?? 'broadcast',
        authentication: entry.effective('authentication')[0] ?? 'none',
        bfd: (entry.effective('bfd')[0] ?? 'global') as 'global' | 'enable' | 'disable',
        md5Keys: entry.childEntries('md5-keys').map(key => ({
          id: Number.parseInt(key.key, 10),
          key: key.effective('key-string')[0] ?? '',
        })),
      })),
      bfd: object.effective('bfd')[0] === 'enable',
      passiveInterfaces: [...object.effective('passive-interface')],
      defaultInformation: (object.effective('default-information-originate')[0] ?? 'disable') as 'enable' | 'always' | 'disable',
      defaultMetric: Number.parseInt(object.effective('default-metric')[0] ?? '10', 10),
      redistribute: object.childEntries('redistribute')
        .filter(entry => entry.effective('status')[0] === 'enable')
        .map(entry => ({
          source: entry.key,
          metric: Number.parseInt(entry.effective('metric')[0] ?? '0', 10),
          metricType: entry.effective('metric-type')[0] === '1' ? 1 as const : 2 as const,
          routeMap: entry.effective('routemap')[0] || undefined,
        })),
      distributeListIn: object.effective('distribute-list-in')[0] || undefined,
    });
  },
};

const OSPF6_AREA: FortiTableSpec = {
  path: ['router', 'ospf6', 'area'],
  kind: 'table',
  keyType: 'address',
  keyRejects: invalidAddressKey('id', 'Invalid ip address', -8, false),
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'OSPF6 area configuration.',
  attributes: [
    { ...word('id', 'Area entry IP address.'), readOnly: true },
    choice('authentication', 'Authentication mode.', [
      { keyword: 'none', description: 'Disable authentication.' },
      { keyword: 'ah', description: 'Authentication Header.' },
      { keyword: 'esp', description: 'Encapsulating Security Payload.' },
    ], 'none'),
  ],
};

const OSPF6_INTERFACE: FortiTableSpec = {
  path: ['router', 'ospf6', 'ospf6-interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'OSPF6 interface configuration.',
  attributes: [
    { ...word('name', 'Interface entry name.'), readOnly: true },
    { ...address('area-id', 'A.B.C.D, in IPv4 address format.', '0.0.0.0'), rejects: invalidAddressValue('area-id') },
    { ...reference('interface', 'Configuration interface name.', ['system interface']), datasourceReference: true },
    count('retransmit-interval', 'Time between retransmitting lost link state advertisements (1 - 65535 sec, default = 5).', 1, 65535, 5),
    count('transmit-delay', 'Time required to send a link state update packet (1 - 3600 sec, default = 1).', 1, 3600, 1),
    count('cost', 'Cost of the interface, value range from 0 to 65535, 0 means auto-cost.', 0, 65535, 0),
    count('priority', 'Router priority (0 - 255, default = 1).', 0, 255, 1),
    count('dead-interval', 'Dead interval.', 1, 65535, 0),
    count('hello-interval', 'Hello interval.', 1, 65535, 0),
    enable('status', 'Enable/disable OSPF6 routing on this interface.', true),
    choice('network-type', 'Network type.', [
      { keyword: 'broadcast', description: 'Broadcast.' },
      { keyword: 'point-to-point', description: 'Point to point.' },
      { keyword: 'non-broadcast', description: 'Non-broadcast.' },
      { keyword: 'point-to-multipoint', description: 'Point to multipoint.' },
      { keyword: 'point-to-multipoint-non-broadcast', description: 'Point to multipoint, non-broadcast.' },
    ], 'broadcast'),
    choice('bfd', 'Enable/disable Bidirectional Forwarding Detection (BFD).', [
      { keyword: 'global', description: 'Use global BFD configuration.' },
      { keyword: 'enable', description: 'Enable BFD.' },
      { keyword: 'disable', description: 'Disable BFD.' },
    ], 'global'),
    count('mtu', 'MTU for OSPFv3 packets.', 576, 65535, 0),
    enable('mtu-ignore', 'Enable/disable ignoring MTU field in DBD packets.'),
    choice('authentication', 'Authentication mode.', [
      { keyword: 'none', description: 'Disable authentication.' },
      { keyword: 'ah', description: 'Authentication Header.' },
      { keyword: 'esp', description: 'Encapsulating Security Payload.' },
      { keyword: 'area', description: 'Use the routing area authentication configuration.' },
    ], 'area'),
  ],
};

export const ROUTER_OSPF6: FortiTableSpec = {
  path: ['router', 'ospf6'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 234.2,
  help: 'Configure IPv6 OSPF.',
  attributes: [
    choice('abr-type', 'Area border router type.', [
      { keyword: 'cisco', description: 'Cisco.' },
      { keyword: 'ibm', description: 'IBM.' },
      { keyword: 'standard', description: 'Standard.' },
    ], 'standard'),
    count('auto-cost-ref-bandwidth', 'Reference bandwidth in terms of megabits per second.', 1, 1000000, 1000),
    enable('default-information-originate', 'Enable/disable generation of default route.'),
    enable('log-neighbour-changes', 'Log OSPFv3 neighbor changes.', true),
    count('default-information-metric', 'Default information metric.', 1, 16777214, 10),
    choice('default-information-metric-type', 'Default information metric type.', [
      { keyword: '1', description: 'Type 1.' },
      { keyword: '2', description: 'Type 2.' },
    ], '2'),
    { ...reference('default-information-route-map', 'Default information route map.', ['router route-map']), datasourceReference: true },
    count('default-metric', 'Default metric of redistribute routes.', 1, 16777214, 10),
    { ...address('router-id', 'A.B.C.D, in IPv4 address format.', '0.0.0.0'), rejects: invalidAddressValue('router-id') },
    {
      name: 'spf-timers', help: 'SPF calculation frequency.', quoted: false, multiValue: true,
      parts: [{ name: 'spf-timers', type: 'WORD', description: 'Delay and hold time in seconds.' }],
      defaultValue: ['5', '10'],
      rejects: value => (/^\d+$/.test(value) ? null
        : { lines: ['user define attr spf-timers parse operator return unknown -651', '', 'internal error in the end'], code: -160, bare: true }),
    },
    choice('bfd', 'Enable/disable Bidirectional Forwarding Detection (BFD).', [
      { keyword: 'enable', description: 'Enable BFD.' },
      { keyword: 'disable', description: 'Disable BFD.' },
    ], 'disable'),
    choice('restart-mode', 'OSPFv3 restart mode (graceful or LLS).', [
      { keyword: 'none', description: 'Hitless restart disabled.' },
      { keyword: 'graceful-restart', description: 'Graceful Restart.' },
    ], 'none'),
  ],
  children: [OSPF6_AREA, OSPF6_INTERFACE, ospfRedistribute('ospf6')],
  onCommit() {},
};

const ISIS_REDISTRIBUTE_PROTOCOLS = ['connected', 'rip', 'ospf', 'bgp', 'static'];

function isisRedistribute(name: 'redistribute' | 'redistribute6'): FortiTableSpec {
  return {
    path: ['router', 'isis', name],
    keyOnConfigLine: true,
    predefined: ISIS_REDISTRIBUTE_PROTOCOLS,
    getRowLine: entry => `protocol:     ${entry.key}`,
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'netgrp',
    renderOrder: 4,
    help: name === 'redistribute' ? 'IS-IS redistribute protocols.' : 'IS-IS IPv6 redistribution for routing protocols.',
    attributes: [
      { ...word('protocol', 'Protocol name.'), readOnly: true },
      choice('status', 'Status.', [
        { keyword: 'enable', description: 'Enable setting.' },
        { keyword: 'disable', description: 'Disable setting.' },
      ], 'disable'),
      count('metric', 'Metric.', 0, 4261412864, 0),
      choice('metric-type', 'Metric type.', [
        { keyword: 'external', description: 'External metric.' },
        { keyword: 'internal', description: 'Internal metric.' },
      ], 'internal'),
      choice('level', 'Level.', [
        { keyword: 'level-1-2', description: 'Level 1 and 2.' },
        { keyword: 'level-1', description: 'Level 1 only.' },
        { keyword: 'level-2', description: 'Level 2 only.' },
      ], 'level-2'),
      { ...reference('routemap', 'Route map name.', ['router route-map']), datasourceReference: true },
    ],
  };
}

const ISIS_NET: FortiTableSpec = {
  path: ['router', 'isis', 'isis-net'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'IS-IS net configuration.',
  attributes: [
    { name: 'id', help: 'isis-net ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
    text('net', 'IS-IS net xx.xxxx. ... .xxxx.xx.'),
  ],
};

const ISIS_INTERFACE: FortiTableSpec = {
  path: ['router', 'isis', 'isis-interface'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'IS-IS interface configuration.',
  attributes: [
    { ...word('name', 'IS-IS interface name.'), readOnly: true },
    enable('status', 'Enable/disable interface for IS-IS.', true),
    choice('circuit-type', 'IS-IS interface circuit type.', [
      { keyword: 'level-1-2', description: 'Level 1 and 2.' },
      { keyword: 'level-1', description: 'Level 1 only.' },
      { keyword: 'level-2', description: 'Level 2 only.' },
    ], 'level-1-2'),
    count('metric', 'Interface metric.', 1, 16777214, 10),
  ],
};

function isisSummary(name: 'summary-address' | 'summary-address6'): FortiTableSpec {
  return {
    path: ['router', 'isis', name],
    kind: 'table',
    keyType: 'integer',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'netgrp',
    renderOrder: 3,
    help: 'IS-IS summary address configuration.',
    attributes: [
      { name: 'id', help: 'Summary address entry ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Key.', range: [0, 4294967295] }] },
      name === 'summary-address' ? addressMask('prefix', 'Prefix.', ['0.0.0.0', '0.0.0.0']) : text('prefix6', 'IPv6 prefix.'),
      choice('level', 'Level.', [
        { keyword: 'level-1-2', description: 'Level 1 and 2.' },
        { keyword: 'level-1', description: 'Level 1 only.' },
        { keyword: 'level-2', description: 'Level 2 only.' },
      ], 'level-2'),
    ],
  };
}

const ISIS_LEVELS = [
  { keyword: 'level-1-2', description: 'Level 1 and 2.' },
  { keyword: 'level-1', description: 'Level 1 only.' },
  { keyword: 'level-2', description: 'Level 2 only.' },
];

const ISIS_AUTH_MODES = [
  { keyword: 'password', description: 'Password.' },
  { keyword: 'md5', description: 'MD5.' },
];

export const ROUTER_ISIS: FortiTableSpec = {
  path: ['router', 'isis'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 234.4,
  help: 'Configure IS-IS.',
  attributes: [
    choice('is-type', 'IS-IS level used.', ISIS_LEVELS, 'level-1-2'),
    enable('adv-passive-only', 'Enable/disable IS-IS advertisement of passive interfaces only.'),
    enable('adv-passive-only6', 'Enable/disable IPv6 IS-IS advertisement of passive interfaces only.'),
    choice('auth-mode-l1', 'Level 1 authentication mode.', ISIS_AUTH_MODES, 'password'),
    choice('auth-mode-l2', 'Level 2 authentication mode.', ISIS_AUTH_MODES, 'password'),
    { ...text('auth-password-l2', 'Authentication password for level 2 PDUs.'), secret: true, quoted: false },
    { ...reference('auth-keychain-l1', 'Authentication key-chain for level 1 PDUs.', ['router key-chain']), datasourceReference: true },
    enable('auth-sendonly-l1', 'Enable/disable level 1 authentication send-only.'),
    enable('auth-sendonly-l2', 'Enable/disable level 2 authentication send-only.'),
    enable('ignore-lsp-errors', 'Enable/disable ignoring of LSP errors with bad checksums.'),
    count('lsp-gen-interval-l1', 'Minimum interval for level 1 LSP regenerating.', 1, 120, 30),
    count('lsp-gen-interval-l2', 'Minimum interval for level 2 LSP regenerating.', 1, 120, 30),
    count('lsp-refresh-interval', 'LSP refresh time in seconds.', 1, 65535, 900),
    count('max-lsp-lifetime', 'Maximum LSP lifetime in seconds.', 350, 65535, 1200),
    {
      name: 'spf-interval-exp-l1', help: 'Level 1 SPF calculation delay.', quoted: false, multiValue: true,
      parts: [{ name: 'spf-interval-exp-l1', type: 'WORD', description: 'Minimum and maximum delay in milliseconds.' }], defaultValue: ['500', '50000'],
    },
    {
      name: 'spf-interval-exp-l2', help: 'Level 2 SPF calculation delay.', quoted: false, multiValue: true,
      parts: [{ name: 'spf-interval-exp-l2', type: 'WORD', description: 'Minimum and maximum delay in milliseconds.' }], defaultValue: ['500', '50000'],
    },
    enable('dynamic-hostname', 'Enable/disable dynamic hostname.'),
    enable('adjacency-check', 'Enable/disable adjacency check.'),
    enable('adjacency-check6', 'Enable/disable IPv6 adjacency check.'),
    enable('overload-bit', 'Enable/disable signal other routers not to use us in SPF.'),
    {
      name: 'overload-bit-suppress', help: 'Suppress overload-bit for the specified types.', quoted: false, multiValue: true,
      parts: [{ name: 'overload-bit-suppress', type: 'ENUM', description: 'Suppress.', values: [
        { keyword: 'external', description: 'External.' }, { keyword: 'interlevel', description: 'Inter-level.' },
      ] }], defaultValue: [],
    },
    count('overload-bit-on-startup', 'Overload-bit only temporarily after reboot.', 5, 86400, 0),
    enable('default-originate', 'Enable/disable distribution of default route information.'),
    enable('default-originate6', 'Enable/disable distribution of default IPv6 route information.'),
    choice('metric-style', 'Use old-style (ISO 10589) or new-style packet formats.', [
      { keyword: 'narrow', description: 'Use old style of TLVs with narrow metric.' },
      { keyword: 'narrower', description: 'Narrow metric.' },
      { keyword: 'wide', description: 'Use new style of TLVs to carry wider metric.' },
    ], 'narrow'),
    enable('redistribute-l1', 'Enable/disable redistribution of level 1 routes into level 2.'),
    { ...reference('redistribute-l1-list', 'Access-list for redistribute l1 to l2.', ['router access-list']), datasourceReference: true },
    enable('redistribute-l2', 'Enable/disable redistribution of level 2 routes into level 1.'),
    enable('redistribute6-l1', 'Enable/disable redistribution of level 1 IPv6 routes into level 2.'),
    enable('redistribute6-l2', 'Enable/disable redistribution of level 2 IPv6 routes into level 1.'),
  ],
  children: [ISIS_NET, ISIS_INTERFACE, isisSummary('summary-address'), isisSummary('summary-address6'), isisRedistribute('redistribute'), isisRedistribute('redistribute6')],
  onCommit() {},
};

const BGP_NEIGHBOR: FortiTableSpec = {
  path: ['router', 'bgp', 'neighbor'],
  kind: 'table',
  keyType: 'address',
  keyRejects: invalidAddressKey('ip', 'Invalid IP or IPv6 address', -651, true),
  quotedKey: true,
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'BGP neighbor table.',
  attributes: [
    { ...word('ip', 'Neighbor address.'), readOnly: true },
    { ...count('remote-as', 'Autonomous system of the neighbor.', 1, AS_NUMBER_MAX, 0), rejects: (value) => zeroRemoteAs(value) ?? invalidAsNumber(value) },
    {
      ...count('weight', 'Weight applied to routes learned from this neighbor.', 0, 65535, 0),
      rejects: (value: string) => (/^\d+$/.test(value) && Number(value) > 65535 && Number(value) !== 4294967295
        ? { lines: [`The weight value ${value} must be in the range of 0-65535 or =4294967295.`], code: -61 } : null),
    },
    enable('shutdown', 'Enable/disable shutdown this neighbor.'),
    enable('bfd', 'Enable/disable BFD for this neighbor.'),
    { ...text('description', 'Description.'), quoted: true },
    enable('soft-reconfiguration', 'Enable/disable allow IPv4 inbound soft reconfiguration.'),
    { ...count('keep-alive-timer', 'Keep alive timer interval (sec).', 0, 65535, 0), defaultValue: [] },
    { ...count('holdtime-timer', 'Interval (sec) before peer considered dead.', 3, 65535, 0), defaultValue: [] },
    enable('ebgp-enforce-multihop', 'Enable/disable allow multi-hop EBGP neighbors.'),
    reference('interface', 'Specify outgoing interface for peer connection.', ['system interface']),
    reference('prefix-list-in', 'Inbound filter for updates from this neighbor.', ['router prefix-list']),
    reference('prefix-list-out', 'Outbound filter for updates to this neighbor.', ['router prefix-list']),
    reference('route-map-in', 'Inbound route map filter.', ['router route-map']),
    reference('route-map-out', 'Outbound route map filter.', ['router route-map']),
  ],
};

const BGP_LEAK_TARGET: FortiTableSpec = {
  path: ['router', 'bgp', 'vrf', 'leak-target'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Target VRF table.',
  attributes: [
    { ...word('vrf', 'Target VRF ID (0 - 251).'), readOnly: true },
    reference('interface', 'Interface which is used to leak routes to target VRF.', ['system interface']),
    reference('route-map', 'Route map of VRF leaking.', ['router route-map']),
  ],
};

const RT_UNSUPPORTED = 'route targets, route distinguishers and import maps belong to MPLS/VPN VRFs; this build leaks between VRFs of the unit through `config leak-target`, which is built.';

const BGP_VRF: FortiTableSpec = {
  path: ['router', 'bgp', 'vrf'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 3,
  help: 'BGP VRF leaking table.',
  attributes: [
    { ...word('vrf', 'Origin VRF ID (0 - 251).'), readOnly: true },
    { ...word('export-rt', 'List of export route target.'), multiValue: true, unimplemented: RT_UNSUPPORTED },
    { ...word('import-rt', 'List of import route target.'), multiValue: true, unimplemented: RT_UNSUPPORTED },
    { ...word('import-route-map', 'Import route map.'), unimplemented: RT_UNSUPPORTED },
    { ...word('rd', 'Route Distinguisher: AA:NN|A.B.C.D:NN.'), unimplemented: RT_UNSUPPORTED },
    {
      ...choice('role', 'VRF role.', [
        { keyword: 'standalone', description: 'Stand-alone VRF.' },
        { keyword: 'ce', description: 'CE VRF.' },
        { keyword: 'pe', description: 'PE VRF.' },
      ], 'standalone'),
      unimplementedValues: { ce: RT_UNSUPPORTED, pe: RT_UNSUPPORTED },
    },
  ],
  children: [BGP_LEAK_TARGET],
};

const BGP_REDISTRIBUTE_SOURCES = ['connected', 'rip', 'ospf', 'static', 'isis'];

function bgpRedistribute(name: 'redistribute' | 'redistribute6'): FortiTableSpec {
  return {
    path: ['router', 'bgp', name],
    keyOnConfigLine: true,
    predefined: BGP_REDISTRIBUTE_SOURCES,
    getRowLine: entry => `name:     ${entry.key}       status: ${entry.effective('status')[0]}            route-map: ${entry.effective('route-map')[0] ?? ''}`.trimEnd(),
    kind: 'table',
    keyType: 'name',
    ordered: false,
    scope: 'vdom',
    accessGroup: 'netgrp',
    renderOrder: name === 'redistribute' ? 4 : 5,
    help: name === 'redistribute' ? 'BGP IPv4 redistribute table.' : 'BGP IPv6 redistribute table.',
    attributes: [
      { ...word('name', 'Distribute list entry name.'), readOnly: true },
      choice('status', 'Status.', [
        { keyword: 'enable', description: 'Enable setting.' },
        { keyword: 'disable', description: 'Disable setting.' },
      ], 'disable'),
      { ...reference('route-map', 'Route map name.', ['router route-map']), datasourceReference: true },
    ],
  };
}

const BGP_NETWORK: FortiTableSpec = {
  path: ['router', 'bgp', 'network'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'BGP network table.',
  attributes: [
    { ...word('id', 'Entry identifier.'), readOnly: true },
    addressMask('prefix', 'Prefix this router originates.', ['0.0.0.0', '0.0.0.0']),
    choice('network-import-check', 'Configure insurance of BGP network route existence in IGP.', [
      { keyword: 'global', description: 'Use global network synchronization value.' },
      { keyword: 'enable', description: 'Enable network synchronization per prefix.' },
      { keyword: 'disable', description: 'Disable network synchronization per prefix.' },
    ], 'global'),
  ],
};

function neighbourTimer(neighbour: FortiObjectView, name: string, router: FortiObjectView, inherited = name): number {
  return Number(neighbour.effective(name)[0] ?? router.effective(inherited)[0]);
}

function importChecked(network: FortiObjectView, router: FortiObjectView): boolean {
  const own = network.effective('network-import-check')[0];
  return (own === 'global' ? router.effective('network-import-check')[0] : own) !== 'disable';
}

export const ROUTER_BGP: FortiTableSpec = {
  path: ['router', 'bgp'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 236,
  help: 'Configure BGP.',
  attributes: [
    { ...count('as', 'Local autonomous system number.', 0, AS_NUMBER_MAX, 0), rejects: invalidAsNumber },
    { ...address('router-id', 'Router ID, in dotted form.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('router-id') },
    count('default-local-preference', 'Default local preference.', 0, 4294967295, 100),
    enable('fast-external-failover', 'Enable/disable reset peer BGP session if link goes down.', true),
    enable('log-neighbour-changes', 'Log BGP neighbor changes.', true),
    enable('network-import-check', 'Enable/disable ensure BGP network route exists in IGP.', true),
    count('keepalive-timer', 'Frequency to send keep alive requests.', 0, 65535, 60),
    { ...count('holdtime-timer', 'Number of seconds to mark peer as dead.', 0, 65535, 180), rejects: rejections.outsideHoldtime },
    enable('dampening', 'Enable/disable route-flap dampening.'),
    count('dampening-max-suppress-time', 'Maximum minutes a route can be suppressed.', 1, 255, 60),
    count('dampening-reachability-half-life', 'Reachability half-life time for penalty (min).', 1, 45, 15),
    count('dampening-reuse', 'Threshold to reuse routes.', 1, 20000, 750),
    count('dampening-suppress', 'Threshold to suppress routes.', 1, 20000, 2000),
    count('dampening-unreachability-half-life', 'Unreachability half-life time for penalty (min).', 1, 45, 15),
    { ...word('dampening-route-map', 'Criteria for dampening.'), unimplemented: 'dampening criteria select routes through route-map rules carrying set-dampening-* values, which the route-map evaluator here does not carry; dampening applies to every eBGP route.' },
    enable('graceful-restart', 'Enable/disable BGP graceful restart capabilities.'),
    count('graceful-restart-time', 'Time needed for neighbors to restart (sec).', 1, 3600, 120),
    count('graceful-stalepath-time', 'Time to hold stale paths of restarting neighbor (sec).', 1, 3600, 360),
    enable('graceful-end-on-timer', 'Enable/disable to exit graceful restart on timer only.'),
  ],
  children: [BGP_NEIGHBOR, BGP_NETWORK, bgpRedistribute('redistribute'), bgpRedistribute('redistribute6'), BGP_VRF],
  onCommit(object, context) {
    const asn = Number.parseInt(object.effective('as')[0] ?? '0', 10);
    const leaks = object.childEntries('vrf').flatMap(origin => origin.childEntries('leak-target').map(target => ({
      origin: Number.parseInt(origin.key, 10),
      target: Number.parseInt(target.key, 10),
      iface: target.effective('interface')[0] ?? '',
      routeMap: target.effective('route-map')[0] || undefined,
    })));
    for (const leak of leaks) {
      if (leak.iface === '') return `leak-target ${leak.target} of vrf ${leak.origin} needs an interface.`;
      if (leak.origin === leak.target) return `vrf ${leak.origin} cannot leak into itself.`;
    }
    if (leaks.length > 0 && asn === 0) return 'VRF leaking is a BGP function: a local AS number is required.';
    context.device.applyVrfLeaks(leaks);
    const neighbours = object.childEntries('neighbor');

    for (const entry of neighbours) {
      if (Number.parseInt(entry.effective('remote-as')[0] ?? '0', 10) === 0) {
        return `neighbor ${entry.key} has no remote-as.`;
      }
    }

    return context.device.applyBgp({
      enabled: asn > 0,
      asn,
      logsNeighborChanges: object.effective('log-neighbour-changes')[0] !== 'disable',
      fastExternalFailover: object.effective('fast-external-failover')[0] !== 'disable',
      routerId: object.effective('router-id')[0] ?? '0.0.0.0',
      defaultLocalPreference: Number.parseInt(object.effective('default-local-preference')[0] ?? '100', 10),
      dampening: object.effective('dampening')[0] === 'enable'
        ? {
          suppressLimit: Number.parseInt(object.effective('dampening-suppress')[0] ?? '2000', 10),
          reuseLimit: Number.parseInt(object.effective('dampening-reuse')[0] ?? '750', 10),
          reachabilityHalfLifeMin: Number.parseInt(object.effective('dampening-reachability-half-life')[0] ?? '15', 10),
          unreachabilityHalfLifeMin: Number.parseInt(object.effective('dampening-unreachability-half-life')[0] ?? '15', 10),
          maxSuppressMin: Number.parseInt(object.effective('dampening-max-suppress-time')[0] ?? '60', 10),
        }
        : undefined,
      gracefulRestart: object.effective('graceful-restart')[0] === 'enable'
        ? {
          restartTimeSec: Number.parseInt(object.effective('graceful-restart-time')[0] ?? '120', 10),
          stalePathTimeSec: Number.parseInt(object.effective('graceful-stalepath-time')[0] ?? '360', 10),
          endOnTimerOnly: object.effective('graceful-end-on-timer')[0] === 'enable',
        }
        : undefined,
      neighbours: neighbours.map(entry => ({
        ip: entry.key,
        remoteAs: Number.parseInt(entry.effective('remote-as')[0] ?? '0', 10),
        weight: Number.parseInt(entry.effective('weight')[0] ?? '0', 10),
        shutdown: entry.effective('shutdown')[0] === 'enable',
        bfd: entry.effective('bfd')[0] === 'enable',
        description: entry.effective('description')[0] || undefined,
        softReconfiguration: entry.effective('soft-reconfiguration')[0] === 'enable',
        holdTimeSec: neighbourTimer(entry, 'holdtime-timer', object),
        keepaliveSec: neighbourTimer(entry, 'keep-alive-timer', object, 'keepalive-timer'),
        prefixListIn: entry.effective('prefix-list-in')[0] || undefined,
        prefixListOut: entry.effective('prefix-list-out')[0] || undefined,
        routeMapIn: entry.effective('route-map-in')[0] || undefined,
        routeMapOut: entry.effective('route-map-out')[0] || undefined,
      })),
      networks: object.childEntries('network').map(entry => ({
        id: entry.key,
        prefix: entry.effective('prefix')[0] ?? '0.0.0.0',
        mask: entry.effective('prefix')[1] ?? '0.0.0.0',
        area: '',
        importCheck: importChecked(entry, object),
      })),
      redistribute: object.childEntries('redistribute')
        .filter(entry => entry.effective('status')[0] === 'enable')
        .map(entry => ({ source: entry.key, routeMap: entry.effective('route-map')[0] || undefined })),
    });
  },
};

function asPathNumbers(values: readonly string[]): number[] | null {
  const tokens = values.flatMap(value => value.split(/[\s,]+/)).filter(token => token !== '');
  const numbers = tokens.map(token => (/^\d+$/.test(token) ? Number.parseInt(token, 10) : Number.NaN));
  return tokens.length > 0 && numbers.every(n => n <= AS_NUMBER_MAX) ? numbers : null;
}

const ROUTE_MAP_RULE: FortiTableSpec = {
  path: ['router', 'route-map', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Rule.',
  attributes: [
    { ...word('id', 'Rule ID.'), readOnly: true },
    choice('action', 'Action.', [
      { keyword: 'permit', description: 'Permit.' },
      { keyword: 'deny', description: 'Deny.' },
    ], 'permit'),
    reference('match-as-path', 'Match BGP AS path list.', ['router aspath-list']),
    reference('match-community', 'Match BGP community list.', ['router community-list']),
    {
      name: 'set-community', help: 'BGP community attribute.', quoted: true, multiValue: true,
      parts: [{ name: 'set-community', type: 'WORD', description: 'Community.' }],
    },
    {
      ...text('set-aspath', 'Prepend BGP AS path attribute. AS number (0 - 4294967295). Use quotes for repeating numbers, For example, "1 1 2".'),
      defaultValue: [],
    },
    choice('set-aspath-action', 'Specify preferred action of set-aspath.', [
      { keyword: 'prepend', description: 'Prepend.' },
      { keyword: 'replace', description: 'Replace.' },
    ], 'prepend'),
    enable('set-community-additive', 'Enable/disable adding set-community to existing community.'),
    reference('match-ip-address', 'Match IP address permitted by access-list or prefix-list.', ['router prefix-list']),
    { ...address('set-ip-prefsrc', 'IP address of preferred source.', '0.0.0.0'), unsetWhenEmpty: true, unsetAt: '0.0.0.0', showDefault: true },
    { ...count('set-local-preference', 'BGP local preference path attribute.', 0, 4294967295, 0), defaultValue: [''], unsetWhenEmpty: true },
    { ...count('set-metric', 'Metric value.', 0, 4294967295, 0), defaultValue: [''], unsetWhenEmpty: true },
    { ...count('set-weight', 'BGP weight for routing table.', 0, 4294967295, 0), defaultValue: [''], unsetWhenEmpty: true },
  ],
};

const ASPATH_LIST_RULE: FortiTableSpec = {
  path: ['router', 'aspath-list', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'AS path list rule.',
  attributes: [
    { ...word('id', 'ID.'), readOnly: true },
    choice('action', 'Permit or deny route-based operations, based on the route\'s AS_PATH attribute.', [
      { keyword: 'deny', description: 'Deny route-based operations.' },
      { keyword: 'permit', description: 'Permit route-based operations.' },
    ], 'deny'),
    text('regexp', 'Regular-expression to match the Border Gateway Protocol (BGP) AS paths.'),
  ],
};

export const ROUTER_ASPATH_LIST: FortiTableSpec = {
  path: ['router', 'aspath-list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 230.2,
  help: 'Configure Autonomous System (AS) path lists.',
  attributes: [
    { ...word('name', 'AS path list name.'), readOnly: true },
  ],
  children: [ASPATH_LIST_RULE],
  onCommit(object, context) {
    context.device.applyAsPathList({
      name: object.key,
      rules: object.childEntries('rule').map(entry => ({
        id: Number.parseInt(entry.key, 10),
        action: entry.effective('action')[0] === 'permit' ? 'permit' as const : 'deny' as const,
        regexp: entry.effective('regexp')[0] ?? '',
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeAsPathList(key);
  },
};

const COMMUNITY_LIST_RULE: FortiTableSpec = {
  path: ['router', 'community-list', 'rule'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Community list rule.',
  attributes: [
    { ...word('id', 'ID.'), readOnly: true },
    choice('action', 'Permit or deny route-based operations, based on the route\'s COMMUNITY attribute.', [
      { keyword: 'deny', description: 'Deny route-based operations.' },
      { keyword: 'permit', description: 'Permit or allow route-based operations.' },
    ], 'deny'),
    { ...text('match', 'Community specifications for matching a reserved community.'), rejects: invalidCommunity },
    text('regexp', 'Ordered list of COMMUNITY attributes as a regular expression.'),
  ],
};

export const ROUTER_COMMUNITY_LIST: FortiTableSpec = {
  path: ['router', 'community-list'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 230.4,
  help: 'Configure community lists.',
  attributes: [
    { ...word('name', 'Community list name.'), readOnly: true },
    choice('type', 'Community list type (standard or expanded).', [
      { keyword: 'standard', description: 'Standard community list type.' },
      { keyword: 'expanded', description: 'Expanded community list type.' },
    ], 'standard'),
  ],
  children: [COMMUNITY_LIST_RULE],
  onCommit(object, context) {
    context.device.applyCommunityList({
      name: object.key,
      kind: object.effective('type')[0] === 'expanded' ? 'expanded' : 'standard',
      rules: object.childEntries('rule').map(entry => ({
        id: Number.parseInt(entry.key, 10),
        action: entry.effective('action')[0] === 'permit' ? 'permit' as const : 'deny' as const,
        communities: (entry.effective('match')[0] ?? '').split(/\s+/).filter(word => word !== ''),
        regexp: entry.effective('regexp')[0] ?? '',
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeCommunityList(key);
  },
};

const LIFETIME_CLOCK = /^([01]?\d|2[0-3]):([0-5]\d):([0-5]\d)$/;

function lifetimeMoment(clock: string, day: string, month: string, year: string): number | null {
  const time = LIFETIME_CLOCK.exec(clock);
  const [dayNumber, monthNumber, yearNumber] = [day, month, year].map(Number);
  if (time === null || !/^\d{4}$/.test(year) || !(monthNumber >= 1 && monthNumber <= 12) || !(dayNumber >= 1 && dayNumber <= 31)) return null;
  return Date.UTC(yearNumber, monthNumber - 1, dayNumber, Number(time[1]), Number(time[2]), Number(time[3]));
}

const twoDigits = (value: string): string => value.padStart(2, '0');

function readsKeyLifetime(name: string): (values: readonly string[]) => readonly string[] | FortiRejection {
  return (values) => {
    if (values.length > 0 && !LIFETIME_CLOCK.test(values[0])) return { lines: ['Invalid time values', `node_check_object fail! for ${name} ${values[0]}`], code: -134 };
    if (values.length < 5) return { lines: ['incomplete command in the end'], code: -160, bare: true };
    const [clock, day, month, year, ...end] = values;
    const bounded = end.length === 4 ? lifetimeMoment(end[0], end[1], end[2], end[3]) !== null
      : end.length === 1 && (end[0] === 'infinite' || /^\d+$/.test(end[0]));
    if (lifetimeMoment(clock, day, month, year) === null || !bounded) return { lines: ['Invalid time values', `node_check_object fail! for ${name} ${clock}`], code: -134 };
    const close = end.length === 4 ? [end[0], twoDigits(end[1]), twoDigits(end[2]), end[3]] : end;
    return [clock, twoDigits(day), twoDigits(month), year, ...close];
  };
}

function keyLifetime(values: readonly string[]): KeyLifetime | null {
  if (values.length < 5) return null;
  const fromMs = lifetimeMoment(values[0], values[1], values[2], values[3]);
  if (fromMs === null) return null;
  if (values.length === 5) return { fromMs, untilMs: values[4] === 'infinite' ? Number.POSITIVE_INFINITY : fromMs + Number(values[4]) * 1000 };
  const untilMs = lifetimeMoment(values[4], values[5], values[6], values[7]);
  return untilMs === null ? null : { fromMs, untilMs };
}

function displayedLifetime(values: readonly string[]): string {
  if (values.length < 5) return '';
  const end = values.slice(4);
  const close = end.length === 1 && end[0] !== 'infinite' ? `${end[0]} seconds` : end.join(' ');
  return `start: ${values.slice(0, 4).join(' ')} end: ${close}`;
}

const lifetimeAttribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false, defaultValue: [''], unsetWhenEmpty: true,
  parts: [{ name, type: 'WORD', description: help }],
  readsValues: readsKeyLifetime(name),
  getDisplayAll: displayedLifetime,
});

const ONLY_MD5_CHAINS = 'RIP and OSPF authenticate with keyed MD5 only here; the HMAC and CMAC digests of RFC 5310 are not built.';

const KEY_CHAIN_KEY: FortiTableSpec = {
  path: ['router', 'key-chain', 'key'],
  kind: 'table',
  keyType: 'integer',
  quotedKey: true,
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Configuration method to edit key settings.',
  attributes: [
    { ...word('id', 'Key ID (0 - 2147483647).'), readOnly: true },
    lifetimeAttribute('accept-lifetime', 'Lifetime of received authentication key (format: hh:mm:ss day month year).'),
    lifetimeAttribute('send-lifetime', 'Lifetime of sent authentication key (format: hh:mm:ss day month year).'),
    { ...text('key-string', 'Password for the key (maximum = 64 characters).'), secret: true, getDisplayAll: values => (values.every(value => value === '') ? '' : '***') },
    {
      ...choice('algorithm', 'Cryptographic algorithm.', [
        { keyword: 'md5', description: 'MD5.' }, { keyword: 'hmac-sha1', description: 'HMAC-SHA1.' },
        { keyword: 'hmac-sha256', description: 'HMAC-SHA256.' }, { keyword: 'hmac-sha384', description: 'HMAC-SHA384.' },
        { keyword: 'hmac-sha512', description: 'HMAC-SHA512.' }, { keyword: 'cmac-aes128', description: 'CMAC-AES128.' },
      ], 'md5'),
      unimplementedValues: { 'hmac-sha1': ONLY_MD5_CHAINS, 'hmac-sha256': ONLY_MD5_CHAINS, 'hmac-sha384': ONLY_MD5_CHAINS, 'hmac-sha512': ONLY_MD5_CHAINS, 'cmac-aes128': ONLY_MD5_CHAINS },
    },
  ],
  onCommit(object) {
    const missing = ['accept-lifetime', 'send-lifetime'].find(name => keyLifetime(object.effective(name)) === null);
    return missing === undefined ? undefined : `${missing} must be set\nobject set operator error, -56 discard the setting`;
  },
};

export const ROUTER_KEY_CHAIN: FortiTableSpec = {
  path: ['router', 'key-chain'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 244,
  help: 'Configure key-chain.',
  attributes: [
    { ...word('name', 'Key-chain name.'), readOnly: true },
  ],
  children: [KEY_CHAIN_KEY],
  onCommit(object, context) {
    context.device.applyKeyChain({
      name: object.key,
      keys: object.childEntries('key').map(entry => ({
        id: Number.parseInt(entry.key, 10),
        key: entry.effective('key-string')[0] ?? '',
        accept: keyLifetime(entry.effective('accept-lifetime')) ?? undefined,
        send: keyLifetime(entry.effective('send-lifetime')) ?? undefined,
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeKeyChain(key);
  },
};

export const ROUTER_ROUTE_MAP: FortiTableSpec = {
  path: ['router', 'route-map'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 235,
  help: 'Configure route maps.',
  attributes: [
    { ...word('name', 'Name.'), readOnly: true },
    text('comments', 'Optional comments.'),
  ],
  children: [ROUTE_MAP_RULE],
  onCommit(object, context) {
    for (const entry of object.childEntries('rule')) {
      if (entry.isExplicit('set-aspath') && asPathNumbers(entry.effective('set-aspath')) === null) {
        return `value parse error: set-aspath must list AS numbers between 0 and ${AS_NUMBER_MAX}`;
      }
    }
    context.device.applyRouteMap({
      name: object.key,
      rules: object.childEntries('rule').map(entry => ({
        id: Number.parseInt(entry.key, 10),
        action: entry.effective('action')[0] === 'deny' ? 'deny' as const : 'permit' as const,
        matchPrefixList: entry.effective('match-ip-address')[0] || undefined,
        matchAsPath: entry.effective('match-as-path')[0] || undefined,
        matchCommunity: entry.effective('match-community')[0] || undefined,
        setCommunity: entry.isExplicit('set-community') ? [...entry.effective('set-community')] : undefined,
        setCommunityAdditive: entry.effective('set-community-additive')[0] === 'enable',
        setAsPath: entry.isExplicit('set-aspath')
          ? {
            action: entry.effective('set-aspath-action')[0] === 'replace' ? 'replace' as const : 'prepend' as const,
            asns: asPathNumbers(entry.effective('set-aspath')) ?? [],
          }
          : undefined,
        setLocalPreference: entry.isExplicit('set-local-preference')
          ? Number.parseInt(entry.effective('set-local-preference')[0] ?? '0', 10) : undefined,
        setMetric: entry.isExplicit('set-metric')
          ? Number.parseInt(entry.effective('set-metric')[0] ?? '0', 10) : undefined,
        setWeight: entry.isExplicit('set-weight')
          ? Number.parseInt(entry.effective('set-weight')[0] ?? '0', 10) : undefined,
      })),
    });
  },
  onDelete(key, context) {
    context.device.removeRouteMap(key);
  },
};

const BFD_NEIGHBOR: FortiTableSpec = {
  path: ['router', 'bfd', 'neighbor'],
  kind: 'table',
  keyType: 'address',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Neighbor.',
  attributes: [
    { ...word('ip', 'Neighbor address.'), readOnly: true },
    reference('interface', 'Interface the neighbor is reached on.', ['system interface']),
  ],
};

export const ROUTER_MULTICAST: FortiTableSpec = {
  path: ['router', 'multicast'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 248,
  help: 'Configure router multicast.',
  attributes: [
    count('route-threshold', 'Generate warnings when the number of multicast routes exceeds this number, must not be greater than route-limit.', 1, 2147483647, 2147483647),
    count('route-limit', 'Maximum number of multicast routes.', 1, 2147483647, 2147483647),
    enable('multicast-routing', 'Enable/disable IP multicast routing.'),
  ],
  onCommit(object, context) {
    context.device.applyMulticastRouting(object.effective('multicast-routing')[0] === 'enable');
  },
};

export const ROUTER_BFD: FortiTableSpec = {
  path: ['router', 'bfd'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 246,
  help: 'Configure BFD.',
  attributes: [],
  children: [BFD_NEIGHBOR],
  onCommit(object, context) {
    const neighbours = object.childEntries('neighbor');
    for (const entry of neighbours) {
      if ((entry.effective('interface')[0] ?? '') === '') return `neighbor ${entry.key} has no interface.`;
    }
    return context.device.applyBfdNeighbors(neighbours.map(entry => ({
      ip: entry.key, interface: entry.effective('interface')[0] ?? '',
    })));
  },
};

export const ROUTER_DYNAMIC_SPECS: readonly FortiTableSpec[] =
  Object.freeze([
    ROUTER_ACCESS_LIST, ROUTER_PREFIX_LIST, ROUTER_ASPATH_LIST, ROUTER_COMMUNITY_LIST, ROUTER_KEY_CHAIN, ROUTER_ROUTE_MAP, ROUTER_RIP, ROUTER_OSPF, ROUTER_OSPF6, ROUTER_ISIS, ROUTER_BGP, ROUTER_BFD, ROUTER_MULTICAST,
  ]);
