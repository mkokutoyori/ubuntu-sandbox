import { IPAddress } from '../../../../../core/types';
import { addressMask, choice, count, enable, reference, refList, text, type FortiObjectView, type FortiTableSpec } from './types';

const INTERFACE_TARGETS = ['system interface'];
const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];

const when = (attribute: string, value: string) => (object: FortiObjectView): boolean => object.effective(attribute)[0] === value;
const withPort = (object: FortiObjectView): boolean => (object.effective('protocol')[0] ?? '0') !== '0';

const isRange = (object: FortiObjectView): boolean => (object.effective('type')[0] ?? 'multicastrange') === 'multicastrange';

export const FIREWALL_MULTICAST_ADDRESS: FortiTableSpec = {
  path: ['firewall', 'multicast-address'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 100.3,
  help: 'Configure multicast addresses.',
  attributes: [
    { name: 'name', help: 'Multicast address name.', quoted: true, readOnly: true, parts: [{ name: 'name', type: 'WORD', description: 'Name.' }] },
    choice('type', 'Type of address object: multicast IP address range or broadcast IP/mask to be treated as a multicast address.', [
      { keyword: 'multicastrange', description: 'Multicast range.' },
      { keyword: 'broadcastmask', description: 'Broadcast address and subnet.' },
    ], 'multicastrange'),
    { name: 'start-ip', help: 'First IPv4 address (inclusive) in the range for the address.', quoted: false, parts: [{ name: 'start-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], availableWhen: isRange },
    { name: 'end-ip', help: 'Final IPv4 address (inclusive) in the range for the address.', quoted: false, parts: [{ name: 'end-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], availableWhen: isRange },
    { ...addressMask('subnet', 'Broadcast address and subnet.', ['0.0.0.0', '0.0.0.0']), availableWhen: (object: FortiObjectView) => !isRange(object) },
    { ...text('comment', 'Comment.'), quoted: true },
    { ...reference('associated-interface', 'Interface associated with the address object. When setting up a policy, only addresses associated with this interface are available.', INTERFACE_TARGETS), quoted: true },
    count('color', 'Integer value to determine the color of the icon in the GUI (1 - 32, default = 0, which sets value to 1).', 0, 32, 0),
  ],
  onCommit(object, context) {
    if (isRange(object)) {
      const start = object.effective('start-ip')[0] ?? '0.0.0.0';
      const end = object.effective('end-ip')[0] ?? '0.0.0.0';
      if (new IPAddress(end).toUint32() < new IPAddress(start).toUint32()) return 'end-ip is smaller than start-ip.\nobject check operator error, -45, discard the setting';
      context.device.applyMulticastAddress(object.key, start, end);
      return undefined;
    }
    const [network = '0.0.0.0', mask = '0.0.0.0'] = object.effective('subnet');
    const low = (new IPAddress(network).toUint32() & new IPAddress(mask).toUint32()) >>> 0;
    const high = (low | (~new IPAddress(mask).toUint32() >>> 0)) >>> 0;
    context.device.applyMulticastAddress(object.key, IPAddress.fromUint32(low).toString(), IPAddress.fromUint32(high).toString());
    return undefined;
  },
  onDelete(key, context) {
    context.device.removeMulticastAddress(key);
  },
};

export const FIREWALL_MULTICAST_POLICY: FortiTableSpec = {
  path: ['firewall', 'multicast-policy'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 33.15,
  help: 'Configure multicast NAT policies.',
  attributes: [
    { name: 'id', help: 'Policy ID ((0 - 4294967295).', quoted: false, readOnly: true, parts: [{ name: 'id', type: 'INT', description: 'ID.', range: [0, 4294967295] }] },
    { name: 'uuid', help: 'Universally Unique Identifier (UUID; automatically assigned but can be manually reset).', quoted: false, parts: [{ name: 'uuid', type: 'WORD', description: 'UUID.' }] },
    { ...text('name', 'Policy name.'), quoted: true },
    { ...text('comments', 'Comment.'), quoted: true },
    enable('status', 'Enable/disable this policy.', true),
    reference('srcintf', 'Source interface name.', INTERFACE_TARGETS),
    reference('dstintf', 'Destination interface name.', INTERFACE_TARGETS),
    { ...refList('srcaddr', 'Source address objects.', ADDRESS_TARGETS) },
    { ...refList('dstaddr', 'Destination address objects.', ['firewall multicast-address']) },
    enable('snat', 'Enable/disable substitution of the outgoing interface IP address for the original source IP address (called source NAT or SNAT).'),
    { name: 'snat-ip', help: 'IPv4 address to be used as the source address for NATed traffic.', quoted: false, parts: [{ name: 'snat-ip', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'], availableWhen: when('snat', 'enable') },
    { name: 'dnat', help: 'IPv4 DNAT address used for multicast destination addresses.', quoted: false, parts: [{ name: 'dnat', type: 'IP_ADDR', description: 'IPv4 address.' }], defaultValue: ['0.0.0.0'] },
    choice('action', 'Accept or deny traffic matching the policy.', [
      { keyword: 'accept', description: 'Accept traffic matching the policy.' },
      { keyword: 'deny', description: 'Deny traffic matching the policy.' },
    ], 'accept'),
    count('protocol', 'Integer value for the protocol type as defined by IANA (0 - 255, default = 0).', 0, 255, 0),
    { ...count('start-port', 'Integer value for starting TCP/UDP/SCTP destination port in range (1 - 65535, default = 1).', 1, 65535, 1), availableWhen: withPort },
    { ...count('end-port', 'Integer value for ending TCP/UDP/SCTP destination port in range (1 - 65535, default = 1).', 1, 65535, 1), availableWhen: withPort },
    { ...enable('utm-status', 'Enable to add an IPS security profile to the policy.'), unimplemented: 'a multicast policy would hand its flows to an IPS sensor, and the multicast path here replicates frames without an inspection stage.' },
    {
      ...choice('logtraffic', 'Enable or disable logging. Log all sessions or security profile sessions.', [
        { keyword: 'all', description: 'Log all sessions accepted or denied by this policy.' },
        { keyword: 'utm', description: 'Log traffic that has a security profile applied to it.' },
        { keyword: 'disable', description: 'Disable all logging for this policy.' },
      ], 'utm'),
      unimplementedValues: { all: 'multicast flows keep no session, so there is no session log to write.' },
    },
    enable('auto-asic-offload', 'Enable/disable offloading policy traffic for hardware acceleration.', true),
  ],
  onCommit(object, context) {
    for (const required of ['srcintf', 'dstintf', 'srcaddr', 'dstaddr']) {
      if ((object.effective(required)[0] ?? '') === '') return `node_check_object fail! for ${required} \nAttribute '${required}' MUST be set.`;
    }
    const dnat = object.effective('dnat')[0] ?? '0.0.0.0';
    const snatIp = object.effective('snat-ip')[0] ?? '0.0.0.0';
    context.device.applyMulticastPolicy({
      id: Number(object.key),
      enabled: object.effective('status')[0] !== 'disable',
      srcIntf: object.effective('srcintf')[0] ?? '',
      dstIntf: object.effective('dstintf')[0] ?? '',
      srcAddr: [...object.effective('srcaddr')],
      dstAddr: [...object.effective('dstaddr')],
      snat: object.effective('snat')[0] === 'enable',
      snatIp: snatIp === '0.0.0.0' ? undefined : snatIp,
      dnat: dnat === '0.0.0.0' ? undefined : dnat,
      action: object.effective('action')[0] === 'deny' ? 'deny' : 'accept',
      protocol: Number(object.effective('protocol')[0] ?? 0),
      startPort: Number(object.effective('start-port')[0] ?? 1),
      endPort: Number(object.effective('end-port')[0] ?? 1),
    });
  },
  onDelete(key, context) {
    context.device.removeMulticastPolicy(Number(key));
  },
};
