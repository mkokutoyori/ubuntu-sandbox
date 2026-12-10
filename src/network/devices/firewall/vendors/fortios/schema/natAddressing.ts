import { IPAddress, IPv6Address } from '../../../../../core/types';
import { parseIpv6Prefix } from './system';
import * as rejections from './rejections';
import { isValidIPv4 } from '../../../../../core/ip';
import {
  choice, count, enable, refList, text, word,
  type FortiAttributeSpec, type FortiObjectView, type FortiRejection, type FortiVip6Patch, type FortiTableSpec,
} from './types';


const ipv6Attribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: 'IPv6 address.' }],
  defaultValue: ['::'],
  rejects: rejections.invalidIpv6Address,
  canonical: value => new IPv6Address(value).toString(),
});

const ipv6RangeAttribute = (name: string, help: string, startLabel: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: 'IPv6 address or range.' }],
  defaultValue: ['::'],
  rejects: rejections.invalidIpv6Range(name, startLabel),
  canonical: value => value.split('-').map(part => new IPv6Address(part).toString()).join('-'),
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

const NPTV6_MAXIMUM_PREFIX = 64;

const nptv6PrefixLimit = (attribute: string) => (value: string): FortiRejection | null => {
  const length = Number(value.split('/')[1]);
  if (!(length > NPTV6_MAXIMUM_PREFIX)) return null;
  return { lines: [`Maximum NPTv6 prefix length is ${NPTV6_MAXIMUM_PREFIX}`, `node_check_object fail! for ${attribute} ${value}`], code: -139 };
};

const overloaded = (object: FortiObjectView): boolean => object.effective('type')[0] !== 'nptv6';

export const FIREWALL_IPPOOL6: FortiTableSpec = {
  path: ['firewall', 'ippool6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  omitDefaultsInShow: true,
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
      rejects: nptv6PrefixLimit('internal-prefix'),
      acceptsValue: (value) => parseIpv6Prefix(value) !== null, expectedValue: 'an IPv6 prefix such as `2001:db8::/48`.',
      availableWhen: (object) => !overloaded(object),
    },
    {
      name: 'external-prefix', help: 'External NPTv6 prefix length (0 - 64).', quoted: false,
      parts: [{ name: 'external-prefix', type: 'WORD', description: 'IPv6 prefix.' }], defaultValue: ['::/0'],
      rejects: nptv6PrefixLimit('external-prefix'),
      acceptsValue: (value) => parseIpv6Prefix(value) !== null, expectedValue: 'an IPv6 prefix such as `2001:db8::/48`.',
      availableWhen: (object) => !overloaded(object),
    },
    { ...text('comments', 'Comment.'), quoted: true },
    { ...enable('nat46', 'Enable/disable NAT46.'), availableWhen: overloaded },
    { ...enable('add-nat46-route', 'Enable/disable adding NAT46 route.', true), availableWhen: (object) => overloaded(object) && object.effective('nat46')[0] === 'enable' },
  ],
  onCommit(object, context) {
    if (overloaded(object)) {
      const start = object.effective('startip')[0] ?? '::';
      const end = object.effective('endip')[0] ?? '::';
      if (start === '::') return 'Start ip must be set\nobject check operator error, -139, discard the setting\n@end -139';
      if (end === '::') return 'End ip must be set\nobject check operator error, -139, discard the setting\n@end -139';
      const low = BigInt(`0x${expandIpv6(start)}`);
      const high = BigInt(`0x${expandIpv6(end)}`);
      if (high < low) return 'The endip is smaller than the startip\nobject check operator error, -73, discard the setting\n@end -73';
      if (object.effective('nat46')[0] === 'enable' && !isSubnetRange(low, high)) return 'IP range must be a subnet for NAT46\nobject check operator error, -139, discard the setting\n@end -139';
      context.device.applyIpPool6({ name: object.key, type: 'overload', startIP: start, endIP: end });
      return undefined;
    }
    for (const prefix of ['internal-prefix', 'external-prefix']) {
      const value = object.effective(prefix)[0] ?? '::/0';
      if (value === '::/0') return `NPTv6 prefix must be set\nnode_check_object fail! for ${prefix} ${value}\nAttribute '${prefix}' value '${value}' checking fail -139\n@end -139`;
    }
    context.device.applyIpPool6({
      name: object.key, type: 'nptv6',
      internalPrefix: object.effective('internal-prefix')[0] ?? '::/0',
      externalPrefix: object.effective('external-prefix')[0] ?? '::/0',
    });
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeIpPool6(key);
  },
};

function isSubnetRange(low: bigint, high: bigint): boolean {
  const size = high - low + 1n;
  return (size & (size - 1n)) === 0n && low % size === 0n;
}

function expandIpv6(address: string): string {
  const [head, tail = ''] = address.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === '' ? [] : tail.split(':');
  const missing = address.includes('::') ? 8 - headGroups.length - tailGroups.length : 0;
  return [...headGroups, ...Array(missing).fill('0'), ...tailGroups].map(group => group.padStart(4, '0')).join('');
}

const portForwardOf = (object: FortiObjectView): FortiVip6Patch['portForward'] => {
  const [externalFrom, externalTo = externalFrom] = (object.effective('extport')[0] ?? '0').split('-').map(Number);
  return {
    protocol: (object.effective('protocol')[0] ?? 'tcp') as 'tcp' | 'udp' | 'sctp',
    externalFrom, externalTo, mappedFrom: Number((object.effective('mappedport')[0] ?? '0').split('-')[0]),
  };
};

const forwarding = (object: FortiObjectView): boolean => object.effective('portforward')[0] === 'enable';

const portAttribute = (name: string, help: string): FortiAttributeSpec => ({
  name, help, quoted: false,
  parts: [{ name, type: 'WORD', description: 'Port or port range.' }],
  defaultValue: ['0'], availableWhen: forwarding,
  rejects: rejections.invalidPortRange(name),
});

const balanced = (object: FortiObjectView): boolean => object.effective('type')[0] === 'server-load-balance';
const staticNat = (object: FortiObjectView): boolean => !balanced(object) && object.effective('type')[0] !== 'access-proxy';

const VIP6_REALSERVERS: FortiTableSpec = {
  path: ['realservers'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 21.72,
  help: 'Select the real servers that this server load balancing VIP will distribute traffic to.',
  availableWhen: balanced,
  omitDefaultsInShow: true,
  attributes: [
    { name: 'id', help: 'Server ID.', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'Server ID.', range: [0, 4294967295] }] },
    { ...ipv6Attribute('ip', 'IP address of the real server.') },
    count('port', 'Port for communicating with the real server. Required if port forwarding is enabled.', 0, 65535, 0),
    choice('status', 'Set the status of the real server to active so that it can accept traffic, or on standby or disabled so no traffic is sent.', [
      { keyword: 'active', description: 'Server status active.' },
      { keyword: 'standby', description: 'Server status standby.' },
      { keyword: 'disable', description: 'Server status disable.' },
    ], 'active'),
    count('holddown-interval', 'Time in seconds that the system waits before re-activating a previously down active server in the active-standby mode.', 30, 65535, 300),
    choice('healthcheck', 'Enable to check the responsiveness of the real server before forwarding traffic.', [
      { keyword: 'disable', description: 'Disable per server health check.' },
      { keyword: 'enable', description: 'Enable per server health check.' },
      { keyword: 'vip', description: 'Use health check defined in VIP.' },
    ], 'vip'),
    enable('translate-host', 'Enable/disable translation of hostname/IP from virtual server to real server.', true),
    count('max-connections', 'Max number of active connections that can directed to the real server. When reached, sessions are sent to other real servers.', 0, 2147483647, 0),
    { name: 'client-ip', help: 'Only clients in this IP range can connect to this real server.', quoted: false, multiValue: true, parts: [{ name: 'client-ip', type: 'WORD', description: 'IP range.' }], unsetWhenEmpty: true },
  ],
  onCommit(object) {
    if ((object.effective('ip')[0] ?? '::') === '::') return "Realserver IP cannot be any or multicast.\nnode_check_object fail! for ip ::\nAttribute 'ip' value '::' checking fail -651\n@end -651";
    return undefined;
  },
};

const VIP6_QUIC: FortiTableSpec = {
  path: ['firewall', 'vip6', 'quic'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'fwgrp',
  getAfter: 'color',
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
  omitDefaultsInShow: true,
  renderOrder: 21.7,
  help: 'Configure virtual IP for IPv6.',
  attributes: [
    { ...word('name', 'Virtual ip6 name.'), readOnly: true },
    count('id', 'Custom defined ID.', 0, 65535, 0),
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }], rejects: rejections.invalidUuid },
    { ...text('comment', 'Comment.'), quoted: true },
    choice('type', 'Configure a static NAT server load balance VIP or access proxy.', [
      { keyword: 'static-nat', description: 'Static NAT.' },
      { keyword: 'server-load-balance', description: 'Server load balance.' },
      { keyword: 'access-proxy', description: 'Access proxy.' },
    ], 'static-nat'),
    { name: 'src-filter', help: 'Source IP6 filter (x:x:x:x:x:x:x:x/x). Separate addresses with spaces.', quoted: true, multiValue: true, parts: [{ name: 'src-filter', type: 'WORD', description: 'IPv6 prefix.' }], rejects: rejections.invalidIpv6SourceFilter },
    ipv6RangeAttribute('extip', 'IPv6 address or address range on the external interface that you want to map to an address or address range on the destination network.', 'start-external-IP'),
    enable('nat-source-vip', 'Enable to perform SNAT on traffic from mappedip to the extip for all egress interfaces.'),
    { ...choice('ldb-method', 'Method used to distribute sessions to real servers.', [
      { keyword: 'static', description: 'Distribute sessions based on source IP.' },
      { keyword: 'round-robin', description: 'Distribute sessions based round robin order.' },
      { keyword: 'weighted', description: 'Distribute sessions based on weight.' },
      { keyword: 'least-session', description: 'Sends new sessions to the server with the lowest session count.' },
      { keyword: 'least-rtt', description: 'Distribute new sessions to the server with lowest Round-Trip-Time.' },
      { keyword: 'first-alive', description: 'Distribute sessions to the first server that is alive.' },
      { keyword: 'http-host', description: 'Distribute sessions to servers based on host field in HTTP header.' },
    ], 'static'), availableWhen: balanced },
    { ...choice('server-type', 'Protocol to be load balanced by the virtual server (also called the server load balance virtual IP).', [
      { keyword: 'http', description: 'HTTP.' }, { keyword: 'https', description: 'HTTPS.' }, { keyword: 'imaps', description: 'IMAPS.' },
      { keyword: 'pop3s', description: 'POP3S.' }, { keyword: 'smtps', description: 'SMTPS.' }, { keyword: 'ssl', description: 'SSL.' },
      { keyword: 'tcp', description: 'TCP.' }, { keyword: 'udp', description: 'UDP.' }, { keyword: 'ip', description: 'IP.' },
    ], ''), defaultValue: [''], unsetWhenEmpty: true, availableWhen: balanced },
    { ...refList('monitor', "Name of the health check monitor to use when polling to determine a virtual server's connectivity status.", ['firewall ldb-monitor']), availableWhen: balanced },
    enable('ndp-reply', "Enable/disable this FortiGate unit's ability to respond to NDP requests for this virtual IP address (default = enable).", true),
    { ...enable('portforward', 'Enable port forwarding.'), availableWhen: staticNat },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    { ...enable('nat66', 'Enable/disable DNAT66.', true), availableWhen: staticNat },
    enable('nat64', 'Enable/disable DNAT64.'),
    count('ssl-client-rekey-count', 'Maximum length of data in MB before triggering a client rekey (0 = disable).', 0, 1048576, 0),
    { ...ipv6RangeAttribute('mappedip', 'Mapped IPv6 address range in the format startIP-endIP.', 'start-mapped-IP'), availableWhen: staticNat },
    {
      ...choice('protocol', 'Protocol to use when forwarding packets.', [
        { keyword: 'tcp', description: 'TCP.' }, { keyword: 'udp', description: 'UDP.' }, { keyword: 'sctp', description: 'SCTP.' },
      ], 'tcp'),
      availableWhen: forwarding,
    },
    { ...portAttribute('extport', 'Incoming port number range that you want to map to a port number range on the destination network.'), availableWhen: object => forwarding(object) || balanced(object) },
    portAttribute('mappedport', 'Port number range on the destination network to which the external port number range is mapped.'),
  ],
  children: [VIP6_QUIC, VIP6_REALSERVERS],
  onCommit(object, context) {
    if (balanced(object)) {
      context.device.removeVip6(object.key);
      if ((object.effective('server-type')[0] ?? '') === '') return "Attribute 'server-type' MUST be set.";
      const external = object.effective('extport')[0] ?? '0';
      if (rejections.invalidPortRange('extport')(external) !== null) return `The port value should be in the range of 1-65535. Or the ending port value should be greater than the starting port value.\nnode_check_object fail! for extport ${external}\nAttribute 'extport' value '${external}' checking fail -650\n@end -650`;
      return undefined;
    }
    const mapped = object.effective('mappedip')[0] ?? '::';
    if (mapped === '::') return `start-mapped-IP cannot be :: or FF:FF:FF:FF:FF:FF:FF:FF\nnode_check_object fail! for mappedip ${mapped}\nAttribute 'mappedip' value '${mapped}' checking fail -651\n@end -651`;
    if (object.effective('nat66')[0] !== 'enable' && object.effective('nat64')[0] !== 'enable') return "Cannot disable both 'nat66' and 'nat64'\nobject check operator error, -651, discard the setting\n@end -651";
    if (object.effective('nat64')[0] === 'enable' && !isValidIPv4(mapped.split('-')[0])) return 'IPv4 mapped ip must be specified.\nobject check operator error, -8, discard the setting\n@end -8';
    if (forwarding(object)) {
      const external = object.effective('extport')[0] ?? '0';
      if (rejections.invalidPortRange('extport')(external) !== null) return `The port value should be in the range of 1-65535. Or the ending port value should be greater than the starting port value.\nnode_check_object fail! for extport ${external}\nAttribute 'extport' value '${external}' checking fail -650\n@end -650`;
      const mappedPort = object.effective('mappedport')[0] ?? '0';
      if (rejections.invalidPortRange('mappedport')(mappedPort) !== null) return `The port value should be in the range of 1-65535. Or the ending port value should be greater than the starting port value.\nnode_check_object fail! for mappedport ${mappedPort}\nAttribute 'mappedport' value '${mappedPort}' checking fail -650\n@end -650`;
      const span = (range: string): number => { const [low, high = low] = range.split('-').map(Number); return high - low + 1; };
      if (span(mappedPort) !== 1 && span(mappedPort) !== span(external)) return 'invalid range for mappedport!\nobject check operator error, -651, discard the setting\n@end -651';
    }
    if (object.effective('nat66')[0] !== 'enable' || (object.effective('type')[0] ?? 'static-nat') !== 'static-nat') {
      context.device.removeVip6(object.key);
      return undefined;
    }
    const [externalFrom, externalTo = externalFrom] = (object.effective('extip')[0] ?? '::').split('-');
    context.device.applyVip6({
      name: object.key, externalFrom, externalTo, mappedFrom: mapped.split('-')[0],
      sources: [...object.effective('src-filter')],
      portForward: forwarding(object) ? portForwardOf(object) : undefined,
    });
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeVip6(key);
  },
};

export const NAT_ADDRESSING_SPECS: readonly FortiTableSpec[] = [FIREWALL_IP_TRANSLATION, FIREWALL_IPPOOL6, FIREWALL_VIP6];
