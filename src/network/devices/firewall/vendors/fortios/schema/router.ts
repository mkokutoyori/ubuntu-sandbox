import { BLACKHOLE_INTERFACE } from '../../../l3/RouteTable';
import * as rejections from './rejections';
import {
  address, addressMask, choice, count, enable, reference, refList, text, word,
  type FortiCommitContext, type FortiObjectView, type FortiTableSpec,
} from './types';
import { FortiMessages } from '../FortiMessages';
import { parseIpv6Prefix } from './system';

const isAnyNetwork = (destination: readonly string[]): boolean => destination.length === 0 || destination.every(part => part === '0.0.0.0');

function everyDestinationNotice(
  coversAll: (route: FortiObjectView) => boolean, destination: string,
): NonNullable<FortiTableSpec['noticeOnLeave']> {
  return (route, change) => ((change.created || change.attributes.includes('dst')) && coversAll(route)
    ? `The destination is set to ${destination} which means all IP addresses.` : undefined);
}

export const ROUTER_STATIC6: FortiTableSpec = {
  path: ['router', 'static6'],
  noticeOnLeave: everyDestinationNotice(route => (route.effective('dst')[0] ?? '::/0') === '::/0', '::/0'),
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 221,
  help: 'Configure IPv6 static routing tables.',
  attributes: [
    {
      name: 'seq-num', help: 'Sequence number.', readOnly: true, quoted: false,
      parts: [{ name: 'seq-num', type: 'INT', description: 'Sequence number.' }],
    },
    enable('status', 'Enable/disable this static route.', true),
    {
      name: 'dst', help: 'Destination IPv6 prefix.', quoted: false,
      parts: [{
        name: 'prefix', type: 'WORD',
        description: 'IPv6 address and prefix length, <address>/<0-128>.',
      }],
      defaultValue: ['::/0'],
      acceptsValue: (value) => parseIpv6Prefix(value) !== null,
      expectedValue: 'an IPv6 prefix such as `2001:db8::/64`.',
    },
    {
      name: 'gateway', help: 'IPv6 address of the gateway.', quoted: false,
      parts: [{ name: 'gateway', type: 'WORD', description: 'IPv6 address.' }],
      defaultValue: ['::'],
      acceptsValue: (value) => parseIpv6Prefix(`${value}/128`) !== null,
      expectedValue: 'an IPv6 address such as `2001:db8::254`.',
    },
    reference('device', 'Gateway out interface or tunnel.', ['system interface']),
    count('distance', 'Administrative distance.', 1, 255, 10),
    count('weight', 'Administrative weight (0 - 255).', 0, 255, 0),
    count('priority', 'Administrative priority (1 - 65535).', 1, 65535, 1024),
    text('comment', 'Optional comments.'),
    enable('blackhole', 'Enable/disable black hole.'),
    enable('dynamic-gateway', 'Enable use of dynamic gateway retrieved from a DHCP or PPP server.'),
    reference('sdwan-zone', 'Choose SD-WAN Zone.', ['system sdwan zone']),
    reference('dstaddr', 'Name of firewall address or address group.', ['firewall address6', 'firewall addrgrp6']),
    enable('link-monitor-exempt', 'Enable/disable withdrawal of this static route when link monitor or health check is down.'),
    enable('bfd', 'Enable/disable Bidirectional Forwarding Detection (BFD).'),
    count('tag', 'Route tag.', 0, 4294967295, 0),
  ],
  onCommit(object, context) {
    if ((object.effective('device')[0] ?? '') === '' && object.effective('blackhole')[0] !== 'enable') return "Attribute 'device' MUST be set.";
    const destination = parseIpv6Prefix(object.effective('dst')[0] ?? '::/0');
    if (!destination) return FortiMessages.valueError(object.effective('dst')[0] ?? '');
    context.device.applyIpv6StaticRoute({
      id: object.key,
      destination: destination.address,
      prefixLength: destination.prefixLength,
      gateway: object.effective('gateway')[0] ?? '::',
      iface: object.effective('blackhole')[0] === 'enable' ? BLACKHOLE_INTERFACE : object.effective('device')[0] ?? '',
      distance: Number.parseInt(object.effective('distance')[0] ?? '10', 10) || 10,
      priority: Number.parseInt(object.effective('priority')[0] ?? '1024', 10),
      enabled: object.effective('status')[0] !== 'disable',
    });
  },
  onDelete(key, context) {
    context.device.removeIpv6StaticRoute(key);
  },
};

const SDWAN_ROUTE_DISTANCE = '1';

function sdwanRouteDefaults(route: FortiObjectView, context: FortiCommitContext): Readonly<Record<string, readonly string[]>> {
  const leavesThroughZone = route.effective('sdwan-zone').some(name => name !== '')
    || context.device.isSdwanZone(route.effective('device')[0] ?? '');
  return leavesThroughZone ? { distance: [SDWAN_ROUTE_DISTANCE] } : {};
}

function staticRouteDistance(route: FortiObjectView, context: FortiCommitContext): number {
  const values = route.isExplicit('distance') ? route.effective('distance') : sdwanRouteDefaults(route, context).distance ?? route.effective('distance');
  return Number.parseInt(values[0] ?? '10', 10);
}

export const ROUTER_STATIC: FortiTableSpec = {
  path: ['router', 'static'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 220,
  help: 'Configure IPv4 static routing tables.',
  attributes: [
    {
      name: 'seq-num', help: 'Sequence number.', readOnly: true, quoted: false,
      parts: [{ name: 'seq-num', type: 'INT', description: 'Sequence number.' }],
    },
    enable('status', 'Enable/disable this static route.', true),
    addressMask('dst', 'Destination IP and mask for this route.', ['0.0.0.0', '0.0.0.0']),
    { ...address('gateway', 'Gateway IP for this route.', '0.0.0.0'), rejects: rejections.invalidGateway },
    address('preferred-source', 'Preferred source IP for this route.', '0.0.0.0'),
    count('distance', 'Administrative distance.', 1, 255, 10),
    count('weight', 'Administrative weight.', 0, 255, 0),
    count('priority', 'Administrative priority.', 1, 65535, 1),
    reference('device', 'Gateway out interface, tunnel, or SD-WAN zone.',
      ['system interface', 'system sdwan zone']),
    text('comment', 'Optional comments.'),
    enable('blackhole', 'Enable/disable black hole.'),
    enable('dynamic-gateway', 'Enable use of dynamic gateway retrieved from a DHCP or PPP server.'),
    refList('sdwan-zone', 'Choose SD-WAN Zone.', ['system sdwan zone']),
    reference('dstaddr', 'Name of firewall address or address group.', ['firewall address', 'firewall addrgrp']),
    count('internet-service', 'Application ID in the Internet service database.', 0, 4294967295, 0),
    word('internet-service-custom', 'Application name in the Internet service custom database.'),
    enable('link-monitor-exempt', 'Enable/disable withdrawal of this static route when link monitor or health check is down.'),
    count('tag', 'Route tag.', 0, 4294967295, 0),
    {
      ...count('vrf', 'Virtual Routing Forwarding ID.', 0, 251, 0),
      defaultValue: ['unspecified'],
      availableWhen: (object) => object.effective('blackhole')[0] === 'enable',
    },
    enable('bfd', 'Enable/disable Bidirectional Forwarding Detection (BFD).'),
  ],
  commitDefaultsFrom: sdwanRouteDefaults,
  noticeOnLeave: everyDestinationNotice(route => isAnyNetwork(route.effective('dst')), '0.0.0.0/0'),
  onCommit(object, context) {
    const destination = object.effective('dst');
    const zones = object.effective('sdwan-zone').filter(name => name !== '');
    if (object.effective('blackhole')[0] !== 'enable' && zones.length === 0 && (object.effective('device')[0] ?? '') === '') {
      return "node_check_object fail! for device\nAttribute 'device' MUST be set.";
    }
    context.device.applyStaticRoute({
      bfd: object.effective('bfd')[0] === 'enable',
      vrf: Number.parseInt(object.effective('vrf')[0] ?? '0', 10) || 0,
      id: object.key,
      destination: destination[0] ?? '0.0.0.0',
      mask: destination[1] ?? '0.0.0.0',
      gateway: object.effective('gateway')[0] ?? '0.0.0.0',
      iface: object.effective('device')[0] ?? '',
      sdwanZones: zones,
      distance: staticRouteDistance(object, context),
      priority: Number.parseInt(object.effective('priority')[0] ?? '0', 10),
      weight: Number.parseInt(object.effective('weight')[0] ?? '0', 10),
      blackhole: object.effective('blackhole')[0] === 'enable',
      enabled: object.effective('status')[0] !== 'disable',
    });
  },
  onDelete(key, context) {
    context.device.removeStaticRoute(key);
  },
};

const PREFIX_PART = {
  type: 'WORD' as const,
  literal: 'A.B.C.D/M',
  description: 'IPv4 prefix.',
};

const carriesPorts = (object: FortiObjectView): boolean => ['6', '17', '132'].includes(object.effective('protocol')[0] ?? '0');

export const ROUTER_POLICY: FortiTableSpec = {
  path: ['router', 'policy'],
  fullShowsEmpty: true,
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 230,
  help: 'Configure IPv4 routing policies.',
  attributes: [
    {
      name: 'seq-num', help: 'Sequence number.', readOnly: true, quoted: false,
      parts: [{ name: 'seq-num', type: 'INT', description: 'Sequence number.' }],
    },
    { ...refList('input-device', 'Incoming interface name.', ['system interface']), datasourceReference: true, omittedWhenEmpty: true },
    enable('input-device-negate', 'Enable/disable negation of input device match.'),
    {
      name: 'src', help: 'Source IP and mask.', quoted: true, multiValue: true, omittedWhenEmpty: true,
      parts: [{ ...PREFIX_PART, name: 'src' }], rejects: rejections.invalidIpv4Subnet,
      defaultValue: [],
    },
    enable('src-negate', 'Enable/disable negating source address match.'),
    {
      name: 'dst', help: 'Destination IP and mask.', quoted: true, multiValue: true, omittedWhenEmpty: true,
      parts: [{ ...PREFIX_PART, name: 'dst' }], rejects: rejections.invalidIpv4Subnet,
      defaultValue: [],
    },
    enable('dst-negate', 'Enable/disable negating destination address match.'),
    choice('action', 'Action of the policy route.', [
      { keyword: 'deny', description: 'Deny policy routing, use the routing table.' },
      { keyword: 'permit', description: 'Permit policy routing.' },
    ], 'permit'),
    count('protocol', 'Protocol number (0 - 255).', 0, 255, 0),
    { ...count('start-port', 'Start destination port number (0 - 65535).', 0, 65535, 0), availableWhen: carriesPorts },
    { ...count('end-port', 'End destination port number (0 - 65535).', 0, 65535, 65535), availableWhen: carriesPorts },
    { ...count('start-source-port', 'Start source port number (0 - 65535).', 0, 65535, 0), availableWhen: carriesPorts },
    { ...count('end-source-port', 'End source port number (0 - 65535).', 0, 65535, 65535), availableWhen: carriesPorts },
    { ...refList('internet-service-id', 'Destination Internet Service ID.', ['firewall internet-service']), datasourceReference: true, unimplemented: 'the Internet Service Database is not shipped here.' },
    address('gateway', 'IP address of the gateway.', '0.0.0.0'),
    reference('output-device', 'Outgoing interface name.', ['system interface']),
    { ...text('tos', 'Type of service bit pattern.'), quoted: false, defaultValue: ['0x00'], rejects: rejections.invalidHexByte('tos') },
    { ...text('tos-mask', 'Type of service evaluated bits.'), quoted: false, defaultValue: ['0x00'], rejects: rejections.invalidHexByte('tos-mask') },
    enable('status', 'Enable/disable this policy route.', true),
    text('comments', 'Optional comments.'),
  ],
  onCommit(object, context) {
    const gateway = object.effective('gateway')[0];
    const device = object.effective('output-device')[0];
    if (object.effective('action')[0] !== 'deny' && !device && (!gateway || gateway === '0.0.0.0')) {
      return 'Both gateway and output-device are null.\nPlease assign at least one of them.\nobject set operator error, -103 discard the setting\n@end -103';
    }

    context.device.applyPolicyRoute({
      id: object.key,
      position: context.position,
      enabled: object.effective('status')[0] !== 'disable',
      action: object.effective('action')[0] === 'deny' ? 'deny' : 'permit',
      inputDevices: [...object.effective('input-device')],
      sources: [...object.effective('src')],
      destinations: [...object.effective('dst')],
      inputDeviceNegate: object.effective('input-device-negate')[0] === 'enable',
      sourceNegate: object.effective('src-negate')[0] === 'enable',
      destinationNegate: object.effective('dst-negate')[0] === 'enable',
      outputDevice: device || undefined,
      gateway: gateway && gateway !== '0.0.0.0' ? gateway : undefined,
      protocol: integer(object.effective('protocol')[0], 0),
      startPort: integer(object.effective('start-port')[0], 0),
      endPort: integer(object.effective('end-port')[0], 65535),
      startSourcePort: integer(object.effective('start-source-port')[0], 0),
      endSourcePort: integer(object.effective('end-source-port')[0], 65535),
      tos: rejections.hexByteValue(object.effective('tos')[0] ?? '0x00') ?? 0,
      tosMask: rejections.hexByteValue(object.effective('tos-mask')[0] ?? '0x00') ?? 0,
      comment: object.effective('comments')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removePolicyRoute(key);
  },
};

function integer(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const ROUTER_SPECS: readonly FortiTableSpec[] = Object.freeze([
  ROUTER_STATIC, ROUTER_STATIC6, ROUTER_POLICY,
]);
