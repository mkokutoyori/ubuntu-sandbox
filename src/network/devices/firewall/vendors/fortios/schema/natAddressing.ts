import { IPAddress } from '../../../../../core/types';
import { parseIpv6Prefix } from './system';
import {
  choice, count, enable, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiTableSpec,
} from './types';


const isIpv6 = (value: string): boolean => parseIpv6Prefix(`${value}/128`) !== null;

const ipv6Attribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: 'IPv6 address.' }],
  defaultValue: ['::'],
  acceptsValue: isIpv6,
  expectedValue: 'an IPv6 address such as `2001:db8::10`.',
});

const ipv4Attribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'IP_ADDR', description: 'IPv4 address.' }],
  defaultValue: ['0.0.0.0'],
});

const numeric = (address: string): number => new IPAddress(address).toUint32();

export const FIREWALL_IP_TRANSLATION: FortiTableSpec = {
  path: ['firewall', 'ip-translation'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 21.5,
  help: 'Configure firewall IP-translation.',
  attributes: [
    { name: 'transid', help: 'IP translation ID.', quoted: false, readOnly: true, parts: [{ name: 'transid', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    choice('type', 'IP translation type (option: SCTP).', [{ keyword: 'SCTP', description: 'SCTP.' }], 'SCTP'),
    ipv4Attribute('startip', 'First IPv4 address (inclusive) in the range of the addresses to be translated (format xxx.xxx.xxx.xxx, default: 0.0.0.0).'),
    ipv4Attribute('endip', 'Final IPv4 address (inclusive) in the range of the addresses to be translated (format xxx.xxx.xxx.xxx, default: 0.0.0.0).'),
    ipv4Attribute('map-startip', 'Address to be used as the starting point for translation in the range (format xxx.xxx.xxx.xxx, default: 0.0.0.0).'),
  ],
  onCommit(object, context) {
    const start = numeric(object.effective('startip')[0] ?? '0.0.0.0');
    const end = numeric(object.effective('endip')[0] ?? '0.0.0.0');
    if (end < start) return 'The endip is smaller than the startip\nobject check operator error, -73, discard the setting';
    for (const other of context.device.ipTranslations()) {
      if (other.id === object.key || (other.end === 0 && other.start === 0)) continue;
      if (start <= other.end && other.start <= end && !(start === 0 && end === 0)) {
        return `Overlapped IP translation with ID-${other.id}\nobject check operator error, -156, discard the setting`;
      }
    }
    context.device.applyIpTranslation({ id: object.key, start, end, mapStart: numeric(object.effective('map-startip')[0] ?? '0.0.0.0') });
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeIpTranslation(key);
  },
};

const overloaded = (object: FortiObjectView): boolean => object.effective('type')[0] !== 'nptv6';

export const FIREWALL_IPPOOL6: FortiTableSpec = {
  path: ['firewall', 'ippool6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 21.6,
  help: 'Configure IPv6 IP pools.',
  attributes: [
    { ...word('name', 'IPv6 IP pool name.'), readOnly: true },
    choice('type', 'Configure IPv6 pool type (overload or NPTv6).', [
      { keyword: 'overload', description: 'IP addresses in the IP pool can be shared.' },
      { keyword: 'nptv6', description: 'Use NPTv6.' },
    ], 'overload'),
    { ...ipv6Attribute('startip', 'First IPv6 address (inclusive) in the range for the address pool (format = xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx, default = ::).'), availableWhen: overloaded },
    { ...ipv6Attribute('endip', 'Final IPv6 address (inclusive) in the range for the address pool (format = xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx:xxxx, default = ::).'), availableWhen: overloaded },
    {
      name: 'internal-prefix', help: 'Internal NPTv6 prefix length (0 - 64).', quoted: false,
      parts: [{ name: 'internal-prefix', type: 'WORD', description: 'IPv6 prefix.' }], defaultValue: ['::/0'],
      acceptsValue: (value) => parseIpv6Prefix(value) !== null, expectedValue: 'an IPv6 prefix such as `2001:db8::/48`.',
      availableWhen: (object) => !overloaded(object),
    },
    {
      name: 'external-prefix', help: 'External NPTv6 prefix length (0 - 64).', quoted: false,
      parts: [{ name: 'external-prefix', type: 'WORD', description: 'IPv6 prefix.' }], defaultValue: ['::/0'],
      acceptsValue: (value) => parseIpv6Prefix(value) !== null, expectedValue: 'an IPv6 prefix such as `2001:db8::/48`.',
      availableWhen: (object) => !overloaded(object),
    },
    { ...text('comments', 'Comment.'), quoted: true },
    { ...enable('nat46', 'Enable/disable NAT46.'), availableWhen: overloaded },
  ],
  onCommit(object) {
    if (overloaded(object)) {
      const start = object.effective('startip')[0] ?? '::';
      const end = object.effective('endip')[0] ?? '::';
      if (start === '::') return 'Start ip must be set\nobject check operator error, -139, discard the setting';
      if (end === '::') return 'End ip must be set\nobject check operator error, -139, discard the setting';
      if (BigInt(`0x${expandIpv6(end)}`) < BigInt(`0x${expandIpv6(start)}`)) return 'The endip is smaller than the startip\nobject check operator error, -73, discard the setting';
      return undefined;
    }
    for (const prefix of ['internal-prefix', 'external-prefix']) {
      const value = object.effective(prefix)[0] ?? '::/0';
      if (value === '::/0') return `NPTv6 prefix must be set\nnode_check_object fail! for ${prefix} ${value}\nAttribute '${prefix}' value '${value}' checking fail -139`;
    }
    return undefined;
  },
};

function expandIpv6(address: string): string {
  const [head, tail = ''] = address.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === '' ? [] : tail.split(':');
  const missing = address.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  return [...headGroups, ...Array(missing).fill('0'), ...tailGroups].map(group => group.padStart(4, '0')).join('');
}

const forwarding = (object: FortiObjectView): boolean => object.effective('portforward')[0] === 'enable';
const portRange = (value: string): boolean => /^\d+(-\d+)?$/.test(value) && value.split('-').every(part => Number(part) <= 65535);

const portAttribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: 'Port or port range.' }],
  defaultValue: ['0'], availableWhen: forwarding,
  acceptsValue: portRange, expectedValue: 'a port number or range such as `80` or `8000-8010`.',
});

const VIP6_QUIC: FortiTableSpec = {
  path: ['firewall', 'vip6', 'quic'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 21.71,
  help: 'QUIC setting.',
  attributes: [
    count('max-idle-timeout', 'Maximum idle timeout milliseconds (1 - 60000, default = 30000).', 1, 60000, 30000),
    count('max-udp-payload-size', 'Maximum UDP payload size in bytes (1200 - 1500, default = 1500).', 1200, 1500, 1500),
    count('active-connection-id-limit', 'Active connection ID limit (1 - 8, default = 2).', 1, 8, 2),
    count('ack-delay-exponent', 'ACK delay exponent (1 - 20, default = 3).', 1, 20, 3),
    count('max-ack-delay', 'Maximum ACK delay in milliseconds (1 - 16383, default = 25).', 1, 16383, 25),
    count('max-datagram-frame-size', 'Maximum datagram frame size in bytes (1 - 1500, default = 1500).', 1, 1500, 1500),
    enable('active-migration', 'Enable/disable active migration (default = disable).'),
    enable('grease-quic-bit', 'Enable/disable grease QUIC bit (default = enable).', true),
  ],
};

export const FIREWALL_VIP6: FortiTableSpec = {
  path: ['firewall', 'vip6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 21.7,
  help: 'Configure virtual IP for IPv6.',
  attributes: [
    { ...word('name', 'Virtual ip6 name.'), readOnly: true },
    count('id', 'Custom defined ID.', 0, 65535, 0),
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    { ...text('comment', 'Comment.'), quoted: true },
    choice('type', 'Configure a static NAT server load balance VIP or access proxy.', [
      { keyword: 'static-nat', description: 'Static NAT.' },
      { keyword: 'server-load-balance', description: 'Server load balance.' },
      { keyword: 'access-proxy', description: 'Access proxy.' },
    ], 'static-nat'),
    { name: 'src-filter', help: 'Source IP6 filter (x:x:x:x:x:x:x:x/x). Separate addresses with spaces.', quoted: true, multiValue: true, parts: [{ name: 'src-filter', type: 'WORD', description: 'IPv6 prefix.' }] },
    ipv6Attribute('extip', 'IPv6 address or address range on the external interface that you want to map to an address or address range on the destination network.'),
    enable('nat-source-vip', 'Enable to perform SNAT on traffic from mappedip to the extip for all egress interfaces.'),
    enable('ndp-reply', "Enable/disable this FortiGate unit's ability to respond to NDP requests for this virtual IP address (default = enable).", true),
    enable('portforward', 'Enable port forwarding.'),
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    enable('nat66', 'Enable/disable DNAT66.', true),
    enable('nat64', 'Enable/disable DNAT64.'),
    count('ssl-client-rekey-count', 'Maximum length of data in MB before triggering a client rekey (0 = disable).', 0, 1048576, 0),
    ipv6Attribute('mappedip', 'Mapped IPv6 address range in the format startIP-endIP.'),
    {
      ...choice('protocol', 'Protocol to use when forwarding packets.', [
        { keyword: 'tcp', description: 'TCP.' }, { keyword: 'udp', description: 'UDP.' }, { keyword: 'sctp', description: 'SCTP.' },
      ], 'tcp'),
      availableWhen: forwarding,
    },
    portAttribute('extport', 'Incoming port number range that you want to map to a port number range on the destination network.'),
    portAttribute('mappedport', 'Port number range on the destination network to which the external port number range is mapped.'),
  ],
  children: [VIP6_QUIC],
  onCommit(object) {
    const mapped = object.effective('mappedip')[0] ?? '::';
    if (mapped === '::') return `start-mapped-IP cannot be :: or FF:FF:FF:FF:FF:FF:FF:FF\nnode_check_object fail! for mappedip ${mapped}\nAttribute 'mappedip' value '${mapped}' checking fail -651`;
    return undefined;
  },
};

export const NAT_ADDRESSING_SPECS: readonly FortiTableSpec[] = [FIREWALL_IP_TRANSLATION, FIREWALL_IPPOOL6, FIREWALL_VIP6];
