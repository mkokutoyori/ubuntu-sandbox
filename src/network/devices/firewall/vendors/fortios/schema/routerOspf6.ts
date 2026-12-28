import {
  address, choice, count, enable, reference, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';
import type { Ospf6Area, Ospf6Protection, Ospf6Timers } from '../../../routing/DynamicRoutingTypes';
import type { Ospfv3Cipher, Ospfv3Digest } from '../../../../../ospf/Ospfv3Authentication';
import { invalidAddressKey, invalidAddressValue } from './rejections';
import { isValidIPv6 } from '../../../../../core/ip';
import { parseIpv6Prefix } from '../../../../../core/Ipv6Arithmetic';
import { ospfRedistribute } from './ospfRedistribute';
import { ospfRestartOf, ospfRestartTuning } from './ospfRestart';
import { bytesToHex, utf8ToBytes } from '@/crypto/encoding';

const HELLO_SECONDS = 10;
const DEAD_SECONDS = 40;
const EVERYWHERE = '::/0';
const UNSET_ADDRESS = '0.0.0.0';
const HEX_KEY = /^(?:[0-9a-f]{2})+$/i;
const CIPHER_KEY_DIGITS: Readonly<Record<Exclude<Ospfv3Cipher, 'null'>, number>> = {
  des: 16, '3des': 48, aes128: 32, aes192: 48, aes256: 64,
};

const AUTHENTICATION_MODES = [
  { keyword: 'none', description: 'Disable authentication.' },
  { keyword: 'ah', description: 'Authentication Header.' },
  { keyword: 'esp', description: 'Encapsulating Security Payload.' },
];
const FROM_AREA = { keyword: 'area', description: "Use the routing area's authentication configuration." };

const isProtected = (view: FortiObjectView): boolean => ['ah', 'esp'].includes(view.effective('authentication')[0] ?? '');

const protectionAttributes = (): FortiAttributeSpec[] => [
  {
    ...choice('ipsec-auth-alg', 'Authentication algorithm.', [
      { keyword: 'md5', description: 'MD5.' },
      { keyword: 'sha1', description: 'SHA1.' },
      { keyword: 'sha256', description: 'SHA256.' },
      { keyword: 'sha384', description: 'SHA384.' },
      { keyword: 'sha512', description: 'SHA512.' },
    ], 'md5'),
    availableWhen: isProtected,
  },
  {
    ...choice('ipsec-enc-alg', 'Encryption algorithm.', [
      { keyword: 'null', description: 'No encryption.' },
      { keyword: 'des', description: 'DES.' },
      { keyword: '3des', description: '3DES.' },
      { keyword: 'aes128', description: 'AES128.' },
      { keyword: 'aes192', description: 'AES192.' },
      { keyword: 'aes256', description: 'AES256.' },
    ], 'null'),
    availableWhen: (view) => view.effective('authentication')[0] === 'esp',
  },
];

const IPSEC_KEYS: FortiTableSpec = {
  path: ['ipsec-keys'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 9,
  help: 'IPsec authentication and encryption keys.',
  attributes: [
    { ...word('spi', 'Security Parameters Index.'), readOnly: true },
    { ...text('auth-key', 'Authentication key.'), quoted: true, secret: true },
    { ...text('enc-key', 'Encryption key.'), quoted: true, secret: true },
  ],
};

const prefixAttribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name: 'prefix', type: 'WORD', description: 'IPv6 address and prefix length, <address>/<0-128>.' }],
  defaultValue: [EVERYWHERE],
  acceptsValue: (value) => parseIpv6Prefix(value) !== null,
  expectedValue: 'an IPv6 prefix such as `2001:db8::/64`.',
});

const AREA_RANGE: FortiTableSpec = {
  path: ['range'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 10,
  help: 'OSPF6 area range configuration.',
  attributes: [
    { ...word('id', 'Range entry ID.'), readOnly: true },
    prefixAttribute('prefix6', 'IPv6 prefix.'),
    enable('advertise', 'Enable/disable advertise status.', true),
  ],
};

const VIRTUAL_LINK: FortiTableSpec = {
  path: ['virtual-link'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 11,
  help: 'OSPF6 virtual link configuration.',
  attributes: [
    { ...word('name', 'Virtual link entry name.'), readOnly: true },
    { ...address('peer', 'A.B.C.D, peer router ID.', UNSET_ADDRESS), rejects: invalidAddressValue('peer') },
    count('dead-interval', 'Dead interval.', 1, 65535, DEAD_SECONDS),
    count('hello-interval', 'Hello interval.', 1, 65535, HELLO_SECONDS),
    count('retransmit-interval', 'Retransmit interval.', 1, 65535, 5),
    count('transmit-delay', 'Transmit delay.', 1, 65535, 1),
    choice('authentication', 'Authentication mode.', [...AUTHENTICATION_MODES, FROM_AREA], 'area'),
    ...protectionAttributes(),
  ],
  children: [IPSEC_KEYS],
};

const whenNssa = (view: FortiObjectView): boolean => view.effective('type')[0] === 'nssa';
const originatesNssaDefault = (view: FortiObjectView): boolean =>
  whenNssa(view) && view.effective('nssa-default-information-originate')[0] === 'enable';

const AREA: FortiTableSpec = {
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
    choice('type', 'Area type setting.', [
      { keyword: 'regular', description: 'Regular.' },
      { keyword: 'nssa', description: 'NSSA.' },
      { keyword: 'stub', description: 'Stub.' },
    ], 'regular'),
    {
      ...choice('stub-type', 'Stub summary setting.', [
        { keyword: 'no-summary', description: 'No summary.' },
        { keyword: 'summary', description: 'Summary.' },
      ], 'summary'),
      availableWhen: (view) => view.effective('type')[0] !== 'regular',
    },
    {
      ...count('default-cost', 'Summary default cost of stub or NSSA area.', 0, 16777215, 10),
      availableWhen: (view) => view.effective('type')[0] !== 'regular',
    },
    { ...enable('nssa-default-information-originate', 'Enable/disable originate type 7 default into NSSA area.'), availableWhen: whenNssa },
    { ...count('nssa-default-information-originate-metric', 'OSPFv3 default metric.', 0, 16777214, 10), availableWhen: originatesNssaDefault },
    {
      ...choice('nssa-default-information-originate-metric-type', 'OSPFv3 metric type for default routes.', [
        { keyword: '1', description: 'Type 1.' },
        { keyword: '2', description: 'Type 2.' },
      ], '2'),
      availableWhen: originatesNssaDefault,
    },
    { ...enable('nssa-redistribution', 'Enable/disable redistribute into NSSA area.', true), availableWhen: whenNssa },
    choice('authentication', 'Authentication mode.', AUTHENTICATION_MODES, 'none'),
    ...protectionAttributes(),
  ],
  children: [IPSEC_KEYS, AREA_RANGE, VIRTUAL_LINK],
};

const NEIGHBOR: FortiTableSpec = {
  path: ['neighbor'],
  kind: 'table',
  keyType: 'name',
  quotedKey: false,
  keyRejects: (value) => (isValidIPv6(value) ? null : invalidAddressKey('ip6', 'Invalid ip address', -8, false)(value)),
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 10,
  help: 'OSPFv3 neighbors are used when OSPFv3 runs on non-broadcast media.',
  attributes: [
    { ...word('ip6', 'IPv6 link local address of the neighbor.'), readOnly: true },
    count('poll-interval', 'Poll interval time in seconds.', 1, 65535, 10),
    count('cost', 'Cost of the interface, value range from 0 to 65535, 0 means auto-cost.', 0, 65535, 0),
    count('priority', 'Priority.', 0, 255, 1),
  ],
};

const INTERFACE: FortiTableSpec = {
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
    { ...address('area-id', 'A.B.C.D, in IPv4 address format.', UNSET_ADDRESS), rejects: invalidAddressValue('area-id') },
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
    choice('authentication', 'Authentication mode.', [...AUTHENTICATION_MODES, FROM_AREA], 'area'),
    ...protectionAttributes(),
  ],
  children: [IPSEC_KEYS, NEIGHBOR],
};

const SUMMARY_ADDRESS: FortiTableSpec = {
  path: ['router', 'ospf6', 'summary-address'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 4,
  help: 'IPv6 address summary configuration.',
  attributes: [
    { ...word('id', 'Summary address entry ID.'), readOnly: true },
    prefixAttribute('prefix6', 'IPv6 prefix.'),
    enable('advertise', 'Enable/disable advertise status.', true),
    count('tag', 'Tag value.', 0, 4294967295, 0),
  ],
};

const numberOf = (view: FortiObjectView, name: string): number => Number.parseInt(view.effective(name)[0] ?? '0', 10);
const metricTypeOf = (view: FortiObjectView, name: string): 1 | 2 => (view.effective(name)[0] === '1' ? 1 : 2);
const keyDigits = (typed: string): string => (HEX_KEY.test(typed) ? typed.toLowerCase() : bytesToHex(utf8ToBytes(typed)));

function protectionOf(view: FortiObjectView, area: FortiObjectView | undefined): Ospf6Protection | undefined {
  const mode = view.effective('authentication')[0];
  if (mode === 'area') return area === undefined ? undefined : protectionOf(area, undefined);
  if (mode !== 'ah' && mode !== 'esp') return undefined;
  const keys = view.childEntries('ipsec-keys')[0];
  return {
    spi: Number.parseInt(keys?.key ?? '0', 10),
    algorithm: (view.effective('ipsec-auth-alg')[0] ?? 'md5') as Ospfv3Digest,
    key: keyDigits(keys?.effective('auth-key')[0] ?? ''),
    ...(mode === 'esp' ? {
      encryption: {
        algorithm: (view.effective('ipsec-enc-alg')[0] ?? 'null') as Ospfv3Cipher,
        key: keyDigits(keys?.effective('enc-key')[0] ?? ''),
      },
    } : {}),
  };
}

function wrongCipherKey(view: FortiObjectView): string | null {
  const protection = isProtected(view) ? protectionOf(view, undefined) : undefined;
  const encryption = protection?.encryption;
  if (!encryption || encryption.algorithm === 'null') return null;
  const digits = CIPHER_KEY_DIGITS[encryption.algorithm];
  return encryption.key.length === digits ? null : `enc-key of ${view.key} must hold ${digits} hexadecimal digits for ${encryption.algorithm}.`;
}

function timersOf(view: FortiObjectView): Ospf6Timers {
  return {
    helloIntervalSec: numberOf(view, 'hello-interval') || HELLO_SECONDS,
    deadIntervalSec: numberOf(view, 'dead-interval') || DEAD_SECONDS,
    retransmitIntervalSec: numberOf(view, 'retransmit-interval'),
    transmitDelaySec: numberOf(view, 'transmit-delay'),
  };
}

function prefixOf(view: FortiObjectView): { network: string; prefixLength: number } {
  const prefix = parseIpv6Prefix(view.effective('prefix6')[0] ?? EVERYWHERE);
  return { network: prefix?.address ?? '::', prefixLength: prefix?.prefixLength ?? 0 };
}

const advertised = (view: FortiObjectView): boolean => view.effective('advertise')[0] !== 'disable';

function areaOf(entry: FortiObjectView): Ospf6Area {
  return {
    id: entry.key,
    type: entry.effective('type')[0] ?? 'regular',
    summary: entry.effective('stub-type')[0] !== 'no-summary',
    defaultCost: numberOf(entry, 'default-cost'),
    nssaDefault: entry.effective('nssa-default-information-originate')[0] === 'enable' ? {
      metric: numberOf(entry, 'nssa-default-information-originate-metric'),
      metricType: metricTypeOf(entry, 'nssa-default-information-originate-metric-type'),
    } : undefined,
    nssaRedistributes: entry.effective('nssa-redistribution')[0] !== 'disable',
    ranges: entry.childEntries('range').map((range) => ({ ...prefixOf(range), advertise: advertised(range) })),
    virtualLinks: entry.childEntries('virtual-link').map((link) => ({
      name: link.key, peer: link.effective('peer')[0] ?? UNSET_ADDRESS, ...timersOf(link), protection: protectionOf(link, entry),
    })),
  };
}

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
    choice('default-information-originate', 'Enable/disable generation of default route.', [
      { keyword: 'enable', description: 'Enable setting.' },
      { keyword: 'always', description: 'Always advertise the default router.' },
      { keyword: 'disable', description: 'Disable setting.' },
    ], 'disable'),
    enable('log-neighbour-changes', 'Log OSPFv3 neighbor changes.', true),
    count('default-information-metric', 'Default information metric.', 1, 16777214, 10),
    choice('default-information-metric-type', 'Default information metric type.', [
      { keyword: '1', description: 'Type 1.' },
      { keyword: '2', description: 'Type 2.' },
    ], '2'),
    { ...reference('default-information-route-map', 'Default information route map.', ['router route-map']), datasourceReference: true },
    count('default-metric', 'Default metric of redistribute routes.', 1, 16777214, 10),
    { ...address('router-id', 'A.B.C.D, in IPv4 address format.', UNSET_ADDRESS), rejects: invalidAddressValue('router-id') },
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
    ...ospfRestartTuning(),
    { ...text('passive-interface', 'Passive interface configuration.'), multiValue: true, quoted: true },
  ],
  children: [AREA, INTERFACE, ospfRedistribute('ospf6'), SUMMARY_ADDRESS],
  onCommit(object, context) {
    const areas = object.childEntries('area');
    const interfaces = object.childEntries('ospf6-interface');
    const secured = [...areas, ...areas.flatMap((area) => area.childEntries('virtual-link')), ...interfaces];
    const refusal = secured.map(wrongCipherKey).find((message) => message !== null);
    if (refusal) return refusal;
    const [delay, hold] = object.effective('spf-timers').map(Number);
    return context.device.applyOspf6({
      routerId: object.effective('router-id')[0] ?? UNSET_ADDRESS,
      abrType: object.effective('abr-type')[0] ?? 'standard',
      referenceBandwidthMbit: numberOf(object, 'auto-cost-ref-bandwidth'),
      spfDelaySec: delay,
      spfHoldSec: hold ?? delay,
      bfd: object.effective('bfd')[0] === 'enable',
      restart: ospfRestartOf(object),
      logNeighbourChanges: object.effective('log-neighbour-changes')[0] !== 'disable',
      areas: areas.map(areaOf),
      interfaces: interfaces.map((entry) => ({
        name: entry.key,
        iface: entry.effective('interface')[0] ?? '',
        area: entry.effective('area-id')[0] ?? UNSET_ADDRESS,
        enabled: entry.effective('status')[0] !== 'disable',
        cost: numberOf(entry, 'cost'),
        priority: numberOf(entry, 'priority'),
        networkType: entry.effective('network-type')[0] ?? 'broadcast',
        mtu: numberOf(entry, 'mtu'),
        mtuIgnore: entry.effective('mtu-ignore')[0] === 'enable',
        bfd: (entry.effective('bfd')[0] ?? 'global') as 'global' | 'enable' | 'disable',
        ...timersOf(entry),
        protection: protectionOf(entry, areas.find((area) => area.key === (entry.effective('area-id')[0] ?? UNSET_ADDRESS))),
        neighbors: entry.childEntries('neighbor').map((neighbor) => ({
          address: neighbor.key, pollIntervalSec: numberOf(neighbor, 'poll-interval'),
          cost: numberOf(neighbor, 'cost'), priority: numberOf(neighbor, 'priority'),
        })),
      })),
      passiveInterfaces: [...object.effective('passive-interface')],
      defaultInformation: {
        mode: (object.effective('default-information-originate')[0] ?? 'disable') as 'enable' | 'always' | 'disable',
        metric: numberOf(object, 'default-information-metric'),
        metricType: metricTypeOf(object, 'default-information-metric-type'),
        routeMap: object.effective('default-information-route-map')[0] || undefined,
      },
      defaultMetric: numberOf(object, 'default-metric'),
      redistribute: object.childEntries('redistribute')
        .filter((entry) => entry.effective('status')[0] === 'enable')
        .map((entry) => ({
          source: entry.key, metric: numberOf(entry, 'metric'), metricType: metricTypeOf(entry, 'metric-type'),
          routeMap: entry.effective('routemap')[0] || undefined,
        })),
      summaries: object.childEntries('summary-address').map((entry) => ({
        ...prefixOf(entry), advertise: advertised(entry), tag: numberOf(entry, 'tag'),
      })),
    });
  },
};
