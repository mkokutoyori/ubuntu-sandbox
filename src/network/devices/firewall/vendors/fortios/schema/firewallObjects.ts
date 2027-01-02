import * as rejections from './rejections';
import { ADDRESS_REFERENCE_ATTRIBUTES } from './firewallAddressReference';
import {
  PORTED_PROTOCOLS, ipProtocolService, makeService,
  type PortRange, type ServiceEntry, type ServiceProtocol,
} from '../../../model/ServiceObject';
import {
  address, addressMask, choice, clock, count, enable, moment, reference, refList, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';
import { PREDEFINED_SERVICE_NAMES } from './predefined';
import { FortiMessages } from '../FortiMessages';
import { parseIpv6Prefix } from './system';
import { prefixAddress6, rangeAddress6 } from '../../../model/AddressObject';

function isKind(kind: string) {
  return (object: FortiObjectView): boolean => object.effective('type')[0] === kind;
}

function parseRange(raw: string): PortRange {
  const [from, to = from] = raw.split('-').map(bound => Number.parseInt(bound, 10));
  return { from, to };
}

function portEntries(protocol: ServiceProtocol, tokens: readonly string[]): ServiceEntry[] {
  const typed = tokens.filter(token => token !== '');
  const anySource = typed.filter(token => !token.includes(':'));
  const entries: ServiceEntry[] = anySource.length === 0 ? [] : [{ protocol, destinationPorts: anySource.map(parseRange) }];
  for (const token of typed.filter(candidate => candidate.includes(':'))) {
    const [destination, source] = token.split(':');
    entries.push({ protocol, destinationPorts: [parseRange(destination)], sourcePorts: [parseRange(source)] });
  }
  return entries;
}

function explicitCount(object: FortiObjectView, attribute: string): number | undefined {
  const count = object.isExplicit(attribute) ? Number.parseInt(object.effective(attribute)[0] ?? '', 10) : Number.NaN;
  return Number.isFinite(count) ? count : undefined;
}

const NO_ADDRESS_CONNECTOR = 'a dynamic address is filled by an external connector, FortiClient EMS or a NAC, and none runs here.';

const ROUTING_FIRST = ['allow-routing', 'fabric-object'];

const FIREWALL_ADDRESS_TAGGING: FortiTableSpec = {
  path: ['tagging'],
  getAfter: 'color',
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 90.1,
  help: 'Config object tagging.',
  attributes: [
    { ...word('name', 'Tagging entry name.'), readOnly: true },
    { ...reference('category', 'Tag category.', ['system object-tagging']), datasourceReference: true },
    { ...refList('tags', 'Tags.', ['firewall address']), datasourceReference: true },
  ],
};

export const FIREWALL_ADDRESS: FortiTableSpec = {
  path: ['firewall', 'address'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 90,
  maxUserEntries(context) { return context.device.vdomCeiling('firewall-address'); },
  help: 'Configure IPv4 addresses.',
  predefined: ['all'],
  attributes: [
    { ...word('name', 'Address name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    { ...choice('type', 'Type of address.', [
      { keyword: 'ipmask', description: 'Standard IPv4 address with subnet mask.' },
      { keyword: 'iprange', description: 'Range of IPv4 addresses between two addresses.' },
      { keyword: 'fqdn', description: 'Fully Qualified Domain Name address.' },
      { keyword: 'geography', description: 'IP addresses from a specified country.' },
      { keyword: 'wildcard', description: 'IPv4 address and wildcard netmask.' },
      { keyword: 'dynamic', description: 'Dynamic address object.' },
      { keyword: 'interface-subnet', description: 'IP and subnet of interface.' },
      { keyword: 'mac', description: 'Range of MAC addresses.' },
    ], 'ipmask'), unimplementedValues: { dynamic: NO_ADDRESS_CONNECTOR } },
    ...ADDRESS_REFERENCE_ATTRIBUTES.filter(attribute => attribute.name === 'sub-type'),
    text('comment', 'Comment.'),
    { ...reference('associated-interface', 'Network interface associated with address.',
      ['system interface', 'system zone'], ''), acceptsEmptyValue: true, availableWhen: object => !isKind('dynamic')(object) },
    { ...reference('interface', 'Name of interface whose IP address is to be used.', ['system interface']), availableWhen: isKind('interface-subnet') },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    ...ADDRESS_REFERENCE_ATTRIBUTES.filter(attribute => ROUTING_FIRST.includes(attribute.name)),
    {
      ...addressMask('subnet', 'IP address and subnet mask of address.',
        ['0.0.0.0', '0.0.0.0']),
      anyNetmask: true,
      availableWhen: object => isKind('ipmask')(object) || isKind('interface-subnet')(object),
    },
    {
      ...address('start-ip', 'First IP address (inclusive) in the range.'),
      availableWhen: isKind('iprange'),
    },
    {
      ...address('end-ip', 'Final IP address (inclusive) in the range.'),
      availableWhen: isKind('iprange'),
    },
    {
      ...word('fqdn', 'Fully Qualified Domain Name address.'),
      rejects: rejections.invalidFqdn,
      availableWhen: isKind('fqdn'),
    },
    {
      ...word('country', 'IP addresses associated to a specific country.'),
      availableWhen: isKind('geography'),
    },
    {
      ...addressMask('wildcard', 'IP address and wildcard netmask.'),
      availableWhen: isKind('wildcard'),
    },
    ...ADDRESS_REFERENCE_ATTRIBUTES.filter(attribute => !ROUTING_FIRST.includes(attribute.name) && attribute.name !== 'sub-type'),
  ],
  children: [FIREWALL_ADDRESS_TAGGING],
  onCommit(object, context) {
    const kind = object.effective('type')[0];
    if (kind !== 'ipmask' && kind !== 'iprange' && kind !== 'fqdn'
      && kind !== 'wildcard' && kind !== 'geography' && kind !== 'mac' && kind !== 'interface-subnet') return;

    context.objects.removeAddress(object.key);
    if (kind === 'mac') {
      const ranges = [...object.effective('macaddr')];
      if (ranges.length === 0) return;
      context.objects.addAddress({
        name: object.key, kind: 'mac', family: 'ipv4',
        macRanges: ranges, predefined: false, tags: [],
      });
      return;
    }
    if (kind === 'geography') {
      const country = object.effective('country')[0] ?? '';
      if (country.length === 0) return;
      context.objects.addAddress({
        name: object.key, kind: 'geography', family: 'ipv4',
        value: '', countryCode: country.toUpperCase(),
        predefined: false, tags: [],
      });
      return;
    }
    if (kind === 'ipmask' || kind === 'wildcard' || kind === 'interface-subnet') {
      const parts = object.effective(kind === 'wildcard' ? 'wildcard' : 'subnet');
      if (parts.length < 2) return;
      context.objects.addAddress({
        name: object.key,
        kind: kind === 'wildcard' ? 'wildcard' : 'subnet',
        family: 'ipv4',
        value: parts[0],
        careMask: parts[1],
        predefined: false,
        tags: [],
      });
      return;
    }
    if (kind === 'iprange') {
      const from = object.effective('start-ip')[0];
      const to = object.effective('end-ip')[0];
      if (!from || !to) return;
      context.objects.addAddress({
        name: object.key, kind: 'range', family: 'ipv4',
        value: from, endValue: to, predefined: false, tags: [],
      });
      return;
    }
    const fqdn = object.effective('fqdn')[0];
    if (!fqdn) return;
    context.objects.addAddress({
      name: object.key, kind: 'fqdn', family: 'ipv4',
      fqdn, cacheTtlSec: Number.parseInt(object.effective('cache-ttl')[0] ?? '0', 10) || undefined,
      predefined: false, tags: [],
    });
    context.device.resolveFqdnNow(fqdn);
  },
  onDelete(key, context) {
    context.objects.removeAddress(key);
  },
};

const ANY_IPV6 = '::/0';
const FACTORY_ANY_IPV6: readonly string[] = ['all', 'all6'];

export const FIREWALL_ADDRESS6: FortiTableSpec = {
  path: ['firewall', 'address6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 95,
  help: 'Configure IPv6 firewall addresses.',
  predefined: ['all6'],
  confirmsOnLeave: (object) => (!FACTORY_ANY_IPV6.includes(object.key) && (object.effective('type')[0] ?? 'ipprefix') === 'ipprefix'
    && (object.effective('ip6')[0] ?? ANY_IPV6) === ANY_IPV6
    ? {
      lines: [`The IPv6 address is set to ${ANY_IPV6} which means all IPv6 addresses.`],
      otherwise: { refusal: 'object set operator error, -651 discard the setting' },
    }
    : null),
  attributes: [
    { ...word('name', 'Address name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    choice('type', 'Type of IPv6 address object.', [
      { keyword: 'ipprefix', description: 'IPv6 address prefix.' },
      { keyword: 'iprange', description: 'Range between two IPv6 addresses.' },
    ], 'ipprefix'),
    {
      name: 'ip6', help: 'IPv6 address prefix.', quoted: false,
      parts: [{
        name: 'prefix', type: 'WORD',
        description: 'IPv6 address and prefix length, <address>/<0-128>.',
      }],
      defaultValue: [ANY_IPV6],
      availableWhen: isKind('ipprefix'),
      rejects: rejections.invalidIpv6Prefix,
      acceptsValue: (value) => parseIpv6Prefix(value) !== null,
      expectedValue: 'an IPv6 prefix such as `2001:db8::/64`.',
    },
    {
      name: 'start-ip', help: 'First IPv6 address (inclusive) in the range.',
      quoted: false,
      parts: [{ name: 'start-ip', type: 'WORD', description: 'IPv6 address.' }],
      defaultValue: ['::'],
      availableWhen: isKind('iprange'),
      acceptsValue: (value) => parseIpv6Prefix(`${value}/128`) !== null,
      expectedValue: 'an IPv6 address such as `2001:db8::10`.',
    },
    {
      name: 'end-ip', help: 'Final IPv6 address (inclusive) in the range.',
      quoted: false,
      parts: [{ name: 'end-ip', type: 'WORD', description: 'IPv6 address.' }],
      defaultValue: ['::'],
      availableWhen: isKind('iprange'),
      acceptsValue: (value) => parseIpv6Prefix(`${value}/128`) !== null,
      expectedValue: 'an IPv6 address such as `2001:db8::20`.',
    },
    text('comment', 'Comment.'),
  ],
  onCommit(object, context) {
    const comment = object.effective('comment')[0] || undefined;
    if (object.effective('type')[0] === 'iprange') {
      context.objects.upsertAddress(rangeAddress6(object.key,
        object.effective('start-ip')[0] ?? '::',
        object.effective('end-ip')[0] ?? '::', { comment }));
      return;
    }
    const prefix = parseIpv6Prefix(object.effective('ip6')[0] ?? ANY_IPV6);
    if (!prefix) return FortiMessages.valueError(object.effective('ip6')[0] ?? '');
    context.objects.upsertAddress(prefixAddress6(
      object.key, prefix.address, prefix.prefixLength, { comment }));
  },
  onDelete(key, context) {
    context.objects.removeAddress(key);
  },
};

export const FIREWALL_ADDRGRP6: FortiTableSpec = {
  path: ['firewall', 'addrgrp6'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 105,
  help: 'Configure IPv6 address groups.',
  attributes: [
    { ...word('name', 'Address group name.'), readOnly: true },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    refList('member', 'Address objects contained within the group.',
      ['firewall address6', 'firewall addrgrp6']),
    count('color', 'Integer value to determine the color of the icon in the GUI (1 - 32, default = 0, which sets the value to 1).', 0, 32, 0),
    text('comment', 'Comment.'),
  ],
  onCommit(object, context) {
    context.objects.removeAddressGroup(object.key);
    const members = object.effective('member');
    if (members.length === 0) return;
    const excluding = object.effective('exclude')[0] === 'enable';
    context.objects.addAddressGroup(object.key, members,
      object.effective('comment')[0] || undefined,
      excluding ? [...object.effective('exclude-member')] : []);
  },
  onDelete(key, context) {
    context.objects.removeAddressGroup(key);
  },
};

export const FIREWALL_ADDRGRP: FortiTableSpec = {
  path: ['firewall', 'addrgrp'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 100,
  maxUserEntries(context) { return context.device.vdomCeiling('firewall-addrgrp'); },
  help: 'Configure IPv4 address groups.',
  attributes: [
    { ...word('name', 'Address group name.'), readOnly: true },
    refList('member', 'Address objects contained within the group.',
      ['firewall address', 'firewall addrgrp']),
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    enable('exclude', 'Enable/disable address exclusion.'),
    {
      ...refList('exclude-member', 'Address exclusion member.', ['firewall address']),
      availableWhen: (object) => object.effective('exclude')[0] === 'enable',
    },
    enable('allow-routing', 'Enable/disable use of this group in routing configurations.'),
    text('comment', 'Comment.'),
  ],
  onCommit(object, context) {
    context.objects.removeAddressGroup(object.key);
    const members = object.effective('member');
    if (members.length === 0) return;
    const excluding = object.effective('exclude')[0] === 'enable';
    context.objects.addAddressGroup(object.key, members,
      object.effective('comment')[0] || undefined,
      excluding ? [...object.effective('exclude-member')] : []);
  },
  onDelete(key, context) {
    context.objects.removeAddressGroup(key);
  },
};

const SERVICE_SESSION_TTL_MIN = 300;

export const FIREWALL_SERVICE_CUSTOM: FortiTableSpec = {
  path: ['firewall', 'service', 'custom'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 110,
  maxUserEntries(context) { return context.device.vdomCeiling('custom-service'); },
  help: 'Configure custom services.',
  predefined: PREDEFINED_SERVICE_NAMES,
  attributes: [
    { ...word('name', 'Custom service name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    enable('proxy', 'Enable/disable web proxy service.'),
    reference('category', 'Service category.', ['firewall service category']),
    choice('protocol', 'Protocol type based on IANA numbers.', [
      { keyword: 'TCP/UDP/UDP-Lite/SCTP', description: 'TCP, UDP, UDP-Lite and SCTP.' },
      { keyword: 'ICMP', description: 'ICMP.' },
      { keyword: 'ICMP6', description: 'ICMP6.' },
      { keyword: 'IP', description: 'Other IP protocol.' },
    ], 'TCP/UDP/UDP-Lite/SCTP'),
    word('helper', 'Helper name.', 'auto'),
    choice('check-reset-range', 'Configure the type of ICMP error message verification.', [
      { keyword: 'disable', description: 'Disable RST range check.' },
      { keyword: 'strict', description: 'Check RST range strictly.' },
      { keyword: 'default', description: 'Using system default setting.' },
    ], 'default'),
    text('comment', 'Comment.'),
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    enable('fabric-object', 'Security Fabric global object setting.'),
    address('iprange', 'Start and end of the IP range associated with service.', '0.0.0.0'),
    word('fqdn', 'Fully qualified domain name.'),
    {
      name: 'tcp-portrange', help: 'Multiple TCP port ranges.', quoted: false,
      multiValue: true,
      rejects: rejections.invalidServiceRange('tcp-portrange'),
      parts: [{
        name: 'tcp-portrange', type: 'WORD', literal: 'dst[-dst]:src[-src]',
        description: 'TCP port range.',
      }],
    },
    {
      name: 'udp-portrange', help: 'Multiple UDP port ranges.', quoted: false,
      multiValue: true,
      rejects: rejections.invalidServiceRange('udp-portrange'),
      parts: [{
        name: 'udp-portrange', type: 'WORD', literal: 'dst[-dst]:src[-src]',
        description: 'UDP port range.',
      }],
    },
    {
      name: 'udplite-portrange', help: 'Multiple UDP-Lite port ranges.', quoted: false,
      multiValue: true,
      rejects: rejections.invalidServiceRange('udplite-portrange'),
      parts: [{
        name: 'udplite-portrange', type: 'WORD', literal: 'dst[-dst]:src[-src]',
        description: 'UDP-Lite port range.',
      }],
    },
    {
      name: 'sctp-portrange', help: 'Multiple SCTP port ranges.', quoted: false,
      multiValue: true,
      rejects: rejections.invalidServiceRange('sctp-portrange'),
      parts: [{
        name: 'sctp-portrange', type: 'WORD', literal: 'dst[-dst]:src[-src]',
        description: 'SCTP port range.',
      }],
    },
    count('icmptype', 'ICMP type.', 0, 255, 0),
    count('icmpcode', 'ICMP code.', 0, 255, 0),
    count('protocol-number', 'IP protocol number.', 0, 254, 0),
    count('tcp-halfclose-timer', 'Wait time to close a TCP session waiting for an unanswered FIN packet (1 - 86400 sec, 0 = default).', 0, 86400, 0),
    count('tcp-halfopen-timer', 'Wait time to close a TCP session waiting for an unanswered open session packet (1 - 86400 sec, 0 = default).', 0, 86400, 0),
    count('tcp-timewait-timer', 'Set the length of the TCP TIME-WAIT state in seconds (1 - 300 sec, 0 = default).', 0, 300, 0),
    count('tcp-rst-timer', 'Set the length of the TCP CLOSE state in seconds (5 - 300 sec, 0 = default).', 0, 300, 0),
    count('udp-idle-timer', 'Number of seconds before an idle UDP connection times out (0 - 86400 sec, 0 = default).', 0, 86400, 0),
    {
      ...count('session-ttl',
        'Session TTL in seconds, 0 to use the policy or VDOM setting.',
        0, 2764800, 0),
      rejects: rejections.invalidSessionTtl,
      availableWhen: (object) =>
        (object.effective('protocol')[0] ?? 'TCP/UDP/UDP-Lite/SCTP') === 'TCP/UDP/UDP-Lite/SCTP',
    },
  ],
  onCommit(object, context) {
    const ttl = Number.parseInt(object.effective('session-ttl')[0] ?? '0', 10);
    if (ttl !== 0 && ttl < SERVICE_SESSION_TTL_MIN) {
      return `session-ttl must be 0 or at least ${SERVICE_SESSION_TTL_MIN} seconds.`;
    }

    const protocol = object.effective('protocol')[0];
    const options = { sessionTtlSec: ttl > 0 ? ttl : undefined };
    context.objects.removeService(object.key);

    if (protocol === 'ICMP' || protocol === 'ICMP6') {
      context.objects.addService(makeService(object.key, [{
        protocol: protocol === 'ICMP' ? 'icmp' : 'icmp6',
        icmpType: explicitCount(object, 'icmptype'),
        icmpCode: explicitCount(object, 'icmpcode'),
      }]));
      return;
    }
    if (protocol === 'IP') {
      const number = Number.parseInt(object.effective('protocol-number')[0] ?? '', 10);
      context.objects.addService(ipProtocolService(object.key,
        Number.isFinite(number) ? number : 0));
      return;
    }

    const entries = PORTED_PROTOCOLS.flatMap(ported => portEntries(ported, object.effective(`${ported}-portrange`)));
    if (entries.length === 0) return;
    context.objects.addService(makeService(object.key, entries, options));
  },
  onDelete(key, context) {
    context.objects.removeService(key);
  },
};

export const FIREWALL_SERVICE_CATEGORY: FortiTableSpec = {
  path: ['firewall', 'service', 'category'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 149,
  help: 'Configure service categories.',
  predefined: [
    'General', 'Web Access', 'File Access', 'Email', 'Network Services',
    'Authentication', 'Remote Access', 'Tunneling', 'VoIP, Messaging & Other Applications',
    'Web Proxy',
  ],
  attributes: [
    { ...word('name', 'Service category name.'), readOnly: true },
    text('comment', 'Comment.'),
  ],
  onCommit() {},
};

export const FIREWALL_SERVICE_GROUP: FortiTableSpec = {
  path: ['firewall', 'service', 'group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 120,
  maxUserEntries(context) { return context.device.vdomCeiling('service-group'); },
  help: 'Configure service groups.',
  attributes: [
    { ...word('name', 'Service group name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    refList('member', 'Service objects contained within the group.',
      ['firewall service custom', 'firewall service group']),
    text('comment', 'Comment.'),
  ],
  onCommit(object, context) {
    context.objects.removeServiceGroup(object.key);
    const members = object.effective('member');
    if (members.length === 0) return 'Service groups cannot be empty.\nobject check operator error, -56, discard the setting';
    context.objects.addServiceGroup(object.key, members,
      object.effective('comment')[0] || undefined);
  },
  onDelete(key, context) {
    context.objects.removeServiceGroup(key);
  },
};

const DAYS = [
  { keyword: 'sunday', description: 'Sunday.' },
  { keyword: 'monday', description: 'Monday.' },
  { keyword: 'tuesday', description: 'Tuesday.' },
  { keyword: 'wednesday', description: 'Wednesday.' },
  { keyword: 'thursday', description: 'Thursday.' },
  { keyword: 'friday', description: 'Friday.' },
  { keyword: 'saturday', description: 'Saturday.' },
  { keyword: 'none', description: 'No day.' },
];

export const FIREWALL_SCHEDULE_RECURRING: FortiTableSpec = {
  path: ['firewall', 'schedule', 'recurring'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 130,
  maxUserEntries(context) { return context.device.vdomCeiling('recurring-schedule'); },
  help: 'Recurring schedule configuration.',
  attributes: [
    { ...word('name', 'Recurring schedule name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    { ...clock('start', 'Time of day to start the schedule, format hh:mm.', '00:00'), rejects: rejections.invalidClock('start', false) },
    { ...clock('end', 'Time of day to end the schedule, format hh:mm.', '00:00'), rejects: rejections.invalidClock('end', false) },
    {
      name: 'day', help: 'One or more days of the week.', quoted: false,
      multiValue: true,
      parts: [{ name: 'day', type: 'ENUM', description: 'Day of the week.', values: DAYS }],
      defaultValue: ['none'],
    },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
  ],
  onCommit(object, context) {
    context.device.applySchedule({
      name: object.key,
      days: object.effective('day').filter(d => d !== 'none'),
      start: object.effective('start')[0] ?? '00:00',
      end: object.effective('end')[0] ?? '00:00',
      onetime: false,
    });
  },
  onDelete(key, context) {
    context.device.removeSchedule(key);
  },
};

export const FIREWALL_SCHEDULE_ONETIME: FortiTableSpec = {
  path: ['firewall', 'schedule', 'onetime'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 131,
  maxUserEntries(context) { return context.device.vdomCeiling('onetime-schedule'); },
  help: 'Onetime schedule configuration.',
  attributes: [
    { ...word('name', 'Onetime schedule name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    { ...moment('start', 'Schedule start date and time, format hh:mm yyyy/mm/dd.'), rejects: rejections.invalidClock('start', true) },
    { ...moment('end', 'Schedule end date and time, format hh:mm yyyy/mm/dd.'), rejects: rejections.invalidClock('end', true) },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    count('expiration-days', 'Write an event log message this many days before the schedule expires (0 - 100, 0 = never).', 0, 100, 3),
  ],
  onCommit(object, context) {
    const start = object.effective('start').join(' ');
    const end = object.effective('end').join(' ');
    return context.device.applyOnetimeSchedule({ name: object.key, start, end });
  },
  onDelete(key, context) {
    context.device.removeSchedule(key);
  },
};

export const FIREWALL_SCHEDULE_GROUP: FortiTableSpec = {
  path: ['firewall', 'schedule', 'group'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 132,
  help: 'Schedule group configuration.',
  attributes: [
    { ...word('name', 'Schedule group name.'), readOnly: true },
    refList('member', 'Schedules added to the schedule group.',
      ['firewall schedule recurring', 'firewall schedule onetime']),
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
  ],
  onCommit(object, context) {
    return context.device.applyScheduleGroup({
      name: object.key,
      members: [...object.effective('member')],
    });
  },
  onDelete(key, context) {
    context.device.removeSchedule(key);
  },
};
