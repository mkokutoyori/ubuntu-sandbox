import * as rejections from './rejections';
import { subnetSpanning } from '@/network/core/SubnetRange';
import { nat46PoolOnly } from './crossFamilyDatasource';
import { forwardedPortsRefusal, ipv6RangeAttribute, portAttribute, portForwardOf } from './natAddressing';
import { forwardsVipPorts, isServerBalancedVip, isStaticNatVip, VIP_REFERENCE_ATTRIBUTES, vipQuicSettings } from './firewallVipReference';
import { ipToUint32 as ipv4Number } from '../../../../../core/ip';
import {
  address, choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiBalancedVipPatch, type FortiNat46VipPatch, type FortiObjectView, type FortiTableSpec,
} from './types';

const INTERFACE_TARGETS = ['system interface', 'system zone', 'system sdwan zone'];
const ADDRESS_TARGETS = ['firewall address', 'firewall addrgrp'];

const NO_APPLICATION_MONITOR = 'this build probes a real server with an ICMP echo or a '
  + 'TCP connection, which the firewall itself can do. An application probe would have '
  + 'to speak the protocol from the firewall and read the answer, and nothing here does '
  + 'that yet — accepting the type would mark every server alive without asking it.';

const NO_SIP_MONITOR = 'there is no SIP anywhere in this simulator, so a passive-sip '
  + 'monitor would have no traffic to watch.';

const NO_RTT = 'frames are delivered synchronously here, with no wire clock, so every '
  + 'real server answers in the same zero time. There is no round-trip time to compare, '
  + 'and a method that always returned the first server would not be least-rtt.';

const NO_HTTP_HOST = 'the real server is chosen when the destination is translated, '
  + 'which happens before any HTTP payload has been read — the Host header does not '
  + 'exist yet at that point in the pipeline.';

const NO_DNS_ALG = 'a dns-translation VIP rewrites the address inside a DNS reply '
  + 'crossing the firewall, which needs a DNS application-level gateway on the '
  + 'transit path. None exists here, so the type would be accepted and translate '
  + 'nothing.';

function vipIngressInterfaces(object: FortiObjectView): string[] {
  const bound = [...object.effective('extintf')].filter(name => name !== 'any');
  const filtered = [...object.effective('srcintf-filter')].filter(name => name !== 'any');
  if (bound.length === 0) return filtered;
  if (filtered.length === 0) return bound;
  return bound.filter(name => filtered.includes(name));
}

const REALSERVERS: FortiTableSpec = {
  path: ['realservers'],
  kind: 'table',
  keyType: 'integer',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 151,
  help: 'Configure the real servers behind a load-balancing virtual IP.',
  availableWhen: isServerBalancedVip,
  getAfter: 'extport',
  attributes: [
    address('ip', 'Real server address.'),
    count('port', 'Real server port. 0 keeps the port the client dialled.',
      0, 65535, 0),
    count('weight', 'Share of sessions under the `weighted` method.', 1, 255, 1),
    count('max-connections', 'Maximum concurrent sessions. 0 means unlimited.',
      0, 2147483647, 0),
    choice('status', 'Real server status.', [
      { keyword: 'active', description: 'Take new sessions.' },
      { keyword: 'standby', description: 'Take sessions only if no active server is up.' },
      { keyword: 'disable', description: 'Take no session.' },
    ], 'active'),
  ],
  onCommit() {},
};

export const LDB_MONITOR: FortiTableSpec = {
  path: ['firewall', 'ldb-monitor'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 148,
  help: 'Configure server load balancing health monitors.',
  attributes: [
    { ...word('name', 'Monitor name.'), readOnly: true },
    {
      ...choice('type', 'Select the protocol used to test the real server.', [
        { keyword: 'ping', description: 'ICMP echo.' },
        { keyword: 'tcp', description: 'TCP connection to the server port.' },
        { keyword: 'http', description: 'HTTP request.' },
        { keyword: 'https', description: 'HTTPS request.' },
        { keyword: 'dns', description: 'DNS query.' },
        { keyword: 'passive-sip', description: 'Passive SIP.' },
      ], 'ping'),
      unimplementedValues: {
        http: NO_APPLICATION_MONITOR, https: NO_APPLICATION_MONITOR,
        dns: NO_APPLICATION_MONITOR, 'passive-sip': NO_SIP_MONITOR,
      },
    },
    count('interval', 'Time between health checks, in seconds.', 5, 65535, 10),
    count('timeout', 'Time to wait for an answer, in seconds.', 1, 255, 2),
    count('retry', 'Consecutive failures before the server is declared dead.',
      1, 255, 3),
    count('port', 'Port to probe. 0 uses the real server port.', 0, 65535, 0),
  ],
  onCommit(object, context) {
    context.device.applyLdbMonitor({
      name: object.key,
      type: (object.effective('type')[0] ?? 'ping') as never,
      intervalSec: Number.parseInt(object.effective('interval')[0] ?? '10', 10) || 10,
      timeoutSec: Number.parseInt(object.effective('timeout')[0] ?? '2', 10) || 2,
      retry: Number.parseInt(object.effective('retry')[0] ?? '3', 10) || 3,
      port: Number.parseInt(object.effective('port')[0] ?? '0', 10) || 0,
    });
  },
  onDelete(key, context) {
    context.device.removeLdbMonitor(key);
  },
};

function isAccessProxyVip(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'access-proxy';
}

function servesTls(object: FortiObjectView): boolean {
  return isServerBalancedVip(object) || isAccessProxyVip(object);
}

function isFqdnVip(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'fqdn';
}

function hasExternalPort(object: FortiObjectView): boolean {
  if (isServerBalancedVip(object)) return (object.effective('server-type')[0] ?? '') !== '';
  return forwardsVipPorts(object) || isAccessProxyVip(object);
}

function servesNat64(object: FortiObjectView): boolean {
  return object.effective('nat64')[0] === 'enable';
}

function isBlockPool(object: FortiObjectView): boolean {
  return object.effective('type')[0] === 'port-block-allocation';
}

function hasSourceRange(object: FortiObjectView): boolean {
  const type = object.effective('type')[0];
  return type === 'fixed-port-range' || type === 'one-to-one'
    || (type === 'port-block-allocation' && !servesNat64(object));
}

function portNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function protocolNumber(name: string | undefined): number {
  if (name === 'tcp') return 6;
  if (name === 'udp') return 17;
  if (name === 'sctp') return 132;
  if (name === 'icmp') return 1;
  return 0;
}

const SESSION_QUOTAS = [['tcp-session-quota', 'TCP', 6], ['udp-session-quota', 'UDP', 17], ['icmp-session-quota', 'ICMP', 1]] as const;

export const FIREWALL_IPPOOL: FortiTableSpec = {
  path: ['firewall', 'ippool'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 140,
  help: 'Configure IPv4 IP pools.',
  attributes: [
    { ...word('name', 'IP pool name.'), readOnly: true },
    choice('type', 'IP pool type.', [
      { keyword: 'overload', description: 'Many-to-few with port translation.' },
      { keyword: 'one-to-one', description: 'One-to-one without port translation.' },
      { keyword: 'fixed-port-range', description: 'Fixed port range per internal address.' },
      {
        keyword: 'port-block-allocation',
        description: 'Port block allocation for carrier grade NAT.',
      },
    ], 'overload'),
    address('startip', 'First IPv4 address (inclusive) in the range.', '0.0.0.0'),
    address('endip', 'Final IPv4 address (inclusive) in the range.', '0.0.0.0'),
    {
      ...address('source-startip', 'First IPv4 address (inclusive) in the source range.',
        '0.0.0.0'),
      availableWhen: hasSourceRange,
    },
    {
      ...address('source-endip', 'Final IPv4 address (inclusive) in the source range.',
        '0.0.0.0'),
      availableWhen: hasSourceRange,
    },
    { ...count('startport', 'First port number (inclusive) in the range for the address pool.', 1024, 65535, 5117), availableWhen: isBlockPool },
    { ...count('endport', 'Final port number (inclusive) in the range for the address pool.', 1024, 65535, 65533), availableWhen: isBlockPool },
    {
      ...count('block-size', 'Number of addresses in a block.', 64, 4096, 128),
      availableWhen: isBlockPool,
    },
    {
      ...count('num-blocks-per-user', 'Number of blocks a user can use.', 1, 128, 8),
      availableWhen: isBlockPool,
    },
    {
      ...count('pba-timeout', 'Port block allocation timeout in seconds.', 3, 300, 30),
      availableWhen: isBlockPool,
    },
    enable('permit-any-host', 'Enable/disable full cone NAT.'),
    enable('arp-reply', 'Enable/disable replying to ARP requests when an IP pool '
      + 'is added to a policy.', true),
    reference('arp-intf', 'Select an interface from available options that will reply '
      + 'to ARP requests.', INTERFACE_TARGETS),
    { ...reference('associated-interface', 'Associated interface name.', INTERFACE_TARGETS), availableWhen: (object) => !servesNat64(object) },
    text('comments', 'Comment.'),
    { ...enable('nat64', 'Enable/disable NAT64.'), availableWhen: (object) => isBlockPool(object) || object.effective('type')[0] === 'overload' },
    { ...enable('add-nat64-route', 'Enable/disable adding NAT64 route.', true), availableWhen: servesNat64 },
    ...SESSION_QUOTAS.map(([name, label]) => (
      { ...count(name, `Maximum number of concurrent ${label} sessions allowed per client.`, 0, 2097000, 0), availableWhen: isBlockPool })),
    {
      ...choice('subnet-broadcast-in-ippool', 'Enable/disable inclusion of the subnetwork address and broadcast IP address in the NAT64 IP pool.', [
        { keyword: 'disable', description: 'Do not include the subnetwork address and broadcast IP address in the NAT64 IP pool.' },
      ], ''),
      defaultValue: [''], unsetWhenEmpty: true, availableWhen: servesNat64,
    },
  ],
  onCommit(object, context) {
    const start = object.effective('startip')[0] ?? '0.0.0.0';
    if (start === '0.0.0.0') return 'The startip is not set\nobject check operator error, -16, discard the setting';

    const end = object.effective('endip')[0] ?? start;
    if (end !== '0.0.0.0' && ipv4Number(end) < ipv4Number(start)) {
      return 'The endip is smaller than the startip\nobject check operator error, -73, discard the setting';
    }
    if (servesNat64(object) && subnetSpanning(start, end === '0.0.0.0' ? start : end) === null) {
      return 'IP range must be a subnet for NAT64\nobject check operator error, -139, discard the setting';
    }
    const ranged = hasSourceRange(object);
    const sourceStart = object.effective('source-startip')[0];
    const sourceEnd = object.effective('source-endip')[0];

    context.device.applyIpPool({
      name: object.key,
      type: object.effective('type')[0] ?? 'overload',
      startIP: start,
      endIP: end === '0.0.0.0' ? start : end,
      sourceStartIP: ranged && sourceStart !== '0.0.0.0' ? sourceStart : undefined,
      sourceEndIP: ranged && sourceEnd !== '0.0.0.0' ? sourceEnd : undefined,
      blockSize: portNumber(object.effective('block-size')[0], 128),
      blocksPerUser: portNumber(object.effective('num-blocks-per-user')[0], 8),
      pbaTimeout: portNumber(object.effective('pba-timeout')[0], 30),
      permitAnyHost: object.effective('permit-any-host')[0] === 'enable',
      arpReply: object.effective('arp-reply')[0] !== 'disable',
      nat64: servesNat64(object),
      excludesSubnetEnds: servesNat64(object) && object.effective('subnet-broadcast-in-ippool')[0] === 'disable',
      startPort: portNumber(object.effective('startport')[0], 5117),
      endPort: portNumber(object.effective('endport')[0], 65533),
      sessionQuotas: new Map(SESSION_QUOTAS.map(([name, , protocol]) => [protocol, portNumber(object.effective(name)[0], 0)])),
      addNat64Route: object.effective('add-nat64-route')[0] !== 'disable',
      arpInterface: object.effective('arp-intf')[0] || undefined,
      associatedInterface: object.effective('associated-interface')[0] || undefined,
      comment: object.effective('comments')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeIpPool(key);
  },
};

function sslOffloadOf(object: FortiObjectView): FortiBalancedVipPatch['sslOffload'] {
  const certificate = object.effective('ssl-certificate')[0];
  if (object.effective('server-type')[0] !== 'https' || certificate === undefined) return undefined;
  return {
    mode: object.effective('ssl-mode')[0] === 'full' ? 'full' : 'half',
    certificate,
  };
}

const UNSET_IPV6 = '::';

function translatesNat44(object: FortiObjectView): boolean { return object.effective('nat44')[0] !== 'disable'; }

function translatesNat46(object: FortiObjectView): boolean { return isStaticNatVip(object) && object.effective('nat46')[0] === 'enable'; }

function nat46Refusal(object: FortiObjectView, external: { from: string; to?: string }): string | undefined {
  if (!translatesNat44(object) && !translatesNat46(object)) return "Cannot disable both 'nat44' and 'nat46'\nobject check operator error, -651, discard the setting";
  if (!translatesNat46(object)) return undefined;
  const mapped = object.effective('ipv6-mappedip')[0] ?? UNSET_IPV6;
  if (mapped === UNSET_IPV6) {
    return `start-mapped-IP cannot be :: or FF:FF:FF:FF:FF:FF:FF:FF\nnode_check_object fail! for ipv6-mappedip ${mapped}\nAttribute 'ipv6-mappedip' value '${mapped}' checking fail -651`;
  }
  if (object.effective('add-nat46-route')[0] !== 'disable' && subnetSpanning(external.from, external.to ?? external.from) === null) {
    return 'extip must be a subnet in order to add NAT46 route\nobject check operator error, -139, discard the setting';
  }
  return forwardsVipPorts(object) ? forwardedPortsRefusal(object, 'ipv6-mappedport')?.replace(/\n@end .*$/, '') : undefined;
}

function applyNat46(object: FortiObjectView, context: { readonly device: { applyNat46Vip(vip: FortiNat46VipPatch): void } }, external: { from: string; to?: string }): void {
  const followsNat44 = translatesNat44(object);
  const reached = followsNat44 ? splitRange(object.effective('mappedip')[0] ?? '') : external;
  if (reached.from === '') return;
  const forwards = forwardsVipPorts(object);
  const throughPort = followsNat44 && (object.effective('mappedport')[0] ?? '0') !== '0' ? 'mappedport' : 'extport';
  context.device.applyNat46Vip({
    name: object.key, externalFrom: reached.from, externalTo: reached.to ?? reached.from,
    mappedFrom: (object.effective('ipv6-mappedip')[0] ?? UNSET_IPV6).split('-')[0],
    externalInterfaces: vipIngressInterfaces(object),
    sourceFilters: [...object.effective('src-filter')],
    arpReply: object.effective('arp-reply')[0] !== 'disable',
    addRoute: object.effective('add-nat46-route')[0] !== 'disable',
    followsNat44,
    portForward: forwards ? portForwardOf(object, 'ipv6-mappedport', throughPort) : undefined,
  });
}

const VIP_ORDER: readonly string[] = [
  'name', 'id', 'uuid', 'comment', 'type', 'server-type', 'src-filter', 'service', 'extip', 'h3-support', 'nat44', 'nat46', 'add-nat46-route', 'mappedip',
  'mapped-addr', 'extintf', 'arp-reply', 'nat-source-vip', 'portforward', 'gratuitous-arp-interval', 'srcintf-filter', 'http-ip-header',
  'ssl-client-rekey-count', 'monitor', 'color', 'ipv6-mappedip', 'one-click-gslb-server', 'ldb-method', 'h2-support', 'http-redirect', 'persistence',
  'protocol', 'extport', 'mappedport', 'portmapping-type', 'ipv6-mappedport', 'http-multiplex', 'max-embryonic-connections',
];

function inVipOrder(attributes: readonly FortiAttributeSpec[]): readonly FortiAttributeSpec[] {
  const rank = (name: string): number => {
    const at = VIP_ORDER.indexOf(name);
    return at < 0 ? VIP_ORDER.length : at;
  };
  return [...attributes].sort((left, right) => rank(left.name) - rank(right.name));
}

export const FIREWALL_VIP: FortiTableSpec = {
  path: ['firewall', 'vip'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 150,
  help: 'Configure virtual IP for IPv4.',
  attributes: inVipOrder([
    { ...word('name', 'Virtual IP name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    text('comment', 'Comment.'),
    {
      ...choice('type', 'Configure a static NAT or server load balance VIP.', [
        { keyword: 'static-nat', description: 'Static NAT.' },
        { keyword: 'dns-translation', description: 'DNS translation.' },
        { keyword: 'fqdn', description: 'FQDN translation.' },
        {
          keyword: 'server-load-balance',
          description: 'Distribute sessions across a pool of real servers.',
        },
        { keyword: 'access-proxy', description: 'Zero trust access proxy.' },
      ], 'static-nat'),
      unimplementedValues: { 'dns-translation': NO_DNS_ALG },
    },
    {
      ...choice('server-type', 'Protocol the load-balanced servers speak.', [
        { keyword: 'http', description: 'HTTP.' },
        { keyword: 'https', description: 'HTTPS.' },
        { keyword: 'tcp', description: 'Plain TCP.' },
        { keyword: 'udp', description: 'Plain UDP.' },
        { keyword: 'ip', description: 'Any IP protocol.' },
      ], ''),
      defaultValue: [''],
      impliesOnSet: (values) => (values[0] === 'http' ? { extport: ['80'] } : {}),
      availableWhen: servesTls,
    },
    {
      ...choice('ldb-method', 'How a new session picks a real server.', [
        { keyword: 'static', description: 'Always the first live server.' },
        { keyword: 'round-robin', description: 'Each new session takes the next.' },
        { keyword: 'weighted', description: 'In proportion to each weight.' },
        { keyword: 'least-session', description: 'The server holding the fewest.' },
        { keyword: 'least-rtt', description: 'The server answering fastest.' },
        { keyword: 'first-alive', description: 'The first live server, and it stays.' },
        { keyword: 'http-host', description: 'By the HTTP Host header.' },
      ], 'static'),
      availableWhen: isServerBalancedVip,
      unimplementedValues: { 'least-rtt': NO_RTT, 'http-host': NO_HTTP_HOST },
    },
    {
      ...refList('monitor', 'Health-check monitors a real server must pass.',
        ['firewall ldb-monitor']),
      availableWhen: isServerBalancedVip,
    },
    {
      name: 'extip', help: 'IP address or address range on the external interface.',
      quoted: false,
      parts: [{
        name: 'extip', type: 'WORD', literal: 'A.B.C.D[-A.B.C.D]',
        description: 'External IP address or range.',
      }],
      defaultValue: ['0.0.0.0'],
    },
    {
      name: 'mappedip', help: 'IP address or address range on the destination network '
        + 'to which the external IP address is mapped.',
      quoted: true, multiValue: true,
      availableWhen: object => !isServerBalancedVip(object) && translatesNat44(object),
      rejects: rejections.invalidMappedRange,
      parts: [{
        name: 'mappedip', type: 'WORD', literal: 'A.B.C.D[-A.B.C.D]',
        description: 'Mapped IP address or range.',
      }],
      defaultValue: [],
    },
    {
      ...reference('mapped-addr', 'Mapped FQDN address object.', ADDRESS_TARGETS),
      availableWhen: isFqdnVip,
    },
    { ...refList('extintf', 'Interface connected to the source network that receives the '
      + 'packets that will be forwarded to the destination network.', INTERFACE_TARGETS), defaultValue: [''], getDisplayAll: values => values.join(' ') },
    refList('srcintf-filter', 'Interfaces to which the VIP applies.', INTERFACE_TARGETS),
    enable('arp-reply', 'Enable to respond to ARP requests for this virtual IP address.',
      true),
    { ...enable('portforward', 'Enable/disable port forwarding.'), availableWhen: isStaticNatVip },
    {
      ...choice('protocol', 'Protocol to use when forwarding packets.', [
        { keyword: 'tcp', description: 'TCP.' },
        { keyword: 'udp', description: 'UDP.' },
        { keyword: 'sctp', description: 'SCTP.' },
        { keyword: 'icmp', description: 'ICMP.' },
      ], 'tcp'),
      availableWhen: forwardsVipPorts,
    },
    {
      name: 'extport', help: 'Incoming port number range that you want to map to a '
        + 'port number range on the destination network.',
      quoted: false,
      rejects: rejections.invalidPortRange('extport'),
      parts: [{
        name: 'extport', type: 'WORD', literal: '<port>[-<port>]',
        description: 'External port or port range.',
      }],
      defaultValue: ['0'],
      availableWhen: hasExternalPort,
    },
    {
      name: 'mappedport', help: 'Port number range on the destination network to which '
        + 'the external port number range is mapped.',
      quoted: false,
      rejects: rejections.invalidPortRange('mappedport'),
      parts: [{
        name: 'mappedport', type: 'WORD', literal: '<port>[-<port>]',
        description: 'Mapped port or port range.',
      }],
      defaultValue: ['0'],
      availableWhen: object => forwardsVipPorts(object) && translatesNat44(object),
    },
    {
      ...enable('nat-source-vip', 'Enable to prevent unintended servers from using a virtual '
        + 'IP, forcing the source address of traffic to the external IP of the VIP.'),
      availableWhen: translatesNat44,
    },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    { ...enable('nat44', 'Enable/disable NAT44.', true), showInGet: true, availableWhen: isStaticNatVip },
    { ...enable('nat46', 'Enable/disable NAT46.'), showInGet: true },
    { ...enable('add-nat46-route', 'Enable/disable adding NAT46 route.', true), availableWhen: translatesNat46 },
    { ...ipv6RangeAttribute('ipv6-mappedip', 'Range of mapped IPv6 addresses. Specify the start IPv6 address followed by a space and the end IPv6 address.', 'start-mapped-IP'), availableWhen: translatesNat46 },
    { ...portAttribute('ipv6-mappedport', 'IPv6 port number range on the destination network to which the external port number range is mapped.'), availableWhen: object => forwardsVipPorts(object) && translatesNat46(object) },
    ...VIP_REFERENCE_ATTRIBUTES,
  ]),
  children: [vipQuicSettings('vip', 150.1, { getAfter: 'extip' }), REALSERVERS],
  onCommit(object, context) {
    const kind = object.effective('type')[0] ?? 'static-nat';
    const external = splitRange(object.effective('extip')[0] ?? '');
    if (kind !== 'access-proxy' && (object.effective('extintf')[0] ?? '') === '') return "Attribute 'extintf' MUST be set.";
    if (external.from === '') return;
    if (object.effective('status')[0] === 'disable') {
      context.device.removeVip(object.key);
      return;
    }

    if (kind === 'access-proxy') {
      return context.device.applyAccessProxyVip({
        name: object.key,
        externalAddress: external.from,
        externalInterfaces: vipIngressInterfaces(object),
        externalPort: splitPortRange(object.effective('extport')[0]).from,
        certificate: object.effective('ssl-certificate')[0],
        arpReply: object.effective('arp-reply')[0] !== 'disable',
      });
    }

    if (kind === 'server-load-balance') {
      if ((object.effective('server-type')[0] ?? '') === '') return "Attribute 'server-type' MUST be set.";
      const servers = object.childEntries('realservers').map(entry => ({
        id: entry.key,
        address: entry.effective('ip')[0] ?? '',
        port: Number.parseInt(entry.effective('port')[0] ?? '0', 10) || 0,
        weight: Number.parseInt(entry.effective('weight')[0] ?? '1', 10) || 1,
        enabled: entry.effective('status')[0] !== 'disable',
        maxConnections: Number.parseInt(
          entry.effective('max-connections')[0] ?? '0', 10) || 0,
      })).filter(server => server.address !== '');
      if (servers.length === 0) return;

      return context.device.applyBalancedVip({
        name: object.key,
        externalAddress: external.from,
        externalEndAddress: external.to,
        externalInterfaces: vipIngressInterfaces(object),
        sourceFilters: [...object.effective('src-filter')],
        arpReply: object.effective('arp-reply')[0] !== 'disable',
        protocol: protocolNumber(object.effective('server-type')[0] === 'udp'
          ? 'udp' : 'tcp'),
        externalPort: splitPortRange(object.effective('extport')[0]).from,
        method: (object.effective('ldb-method')[0] ?? 'static') as never,
        monitors: [...object.effective('monitor')],
        sslOffload: sslOffloadOf(object),
        servers,
        comment: object.effective('comment')[0] || undefined,
      });
    }

    if (kind === 'fqdn') {
      const mappedAddress = object.effective('mapped-addr')[0] ?? '';
      if (mappedAddress === '') return 'a fqdn VIP needs `set mapped-addr <object>`.';

      return context.device.applyFqdnVip({
        name: object.key,
        externalAddress: external.from,
        externalEndAddress: external.to,
        mappedAddressObject: mappedAddress,
        externalInterfaces: vipIngressInterfaces(object),
        sourceFilters: [...object.effective('src-filter')],
        arpReply: object.effective('arp-reply')[0] !== 'disable',
        comment: object.effective('comment')[0] || undefined,
      });
    }

    const unusable = nat46Refusal(object, external);
    if (unusable !== undefined) return unusable;
    if (!translatesNat44(object)) {
      context.device.removeVip(object.key);
      applyNat46(object, context, external);
      return;
    }

    const mapped = splitRange(object.effective('mappedip')[0] ?? '');
    if (mapped.from === '') return;

    const forwarding = object.effective('portforward')[0] === 'enable';
    const protocol = protocolNumber(object.effective('protocol')[0]);
    const externalPorts = splitPortRange(object.effective('extport')[0]);
    const mappedPorts = splitPortRange(object.effective('mappedport')[0]);

    context.device.applyVip({
      name: object.key,
      externalAddress: external.from,
      externalEndAddress: external.to,
      mappedAddress: mapped.from,
      mappedEndAddress: mapped.to,
      externalInterfaces: vipIngressInterfaces(object),
      sourceFilters: [...object.effective('src-filter')],
      arpReply: object.effective('arp-reply')[0] !== 'disable',
      portForward: forwarding,
      protocol: forwarding ? protocol : 0,
      externalPortFrom: forwarding ? externalPorts.from : 0,
      externalPortTo: forwarding ? externalPorts.to : 0,
      mappedPort: forwarding
        ? (mappedPorts.from === 0 ? externalPorts.from : mappedPorts.from)
        : 0,
      natSourceVip: object.effective('nat-source-vip')[0] === 'enable',
      comment: object.effective('comment')[0] || undefined,
    });
    if (translatesNat46(object)) applyNat46(object, context, external);
  },
  onDelete(key, context) {
    context.device.removeAccessProxyVip(key);
    context.device.removeVip(key);
  },
};

const ipv6Map = (object: FortiObjectView): boolean => object.effective('type')[0] === 'ipv6';
const crossesFamilies = (object: FortiObjectView): boolean => object.effective(ipv6Map(object) ? 'nat64' : 'nat46')[0] === 'enable';
const ipv4Map = (object: FortiObjectView): boolean => !ipv6Map(object);
const ADDRESS6_TARGETS = ['firewall address6', 'firewall addrgrp6'];

export const FIREWALL_CENTRAL_SNAT_MAP: FortiTableSpec = {
  path: ['firewall', 'central-snat-map'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 720,
  help: 'Configure IPv4 and IPv6 central SNAT policies.',
  attributes: [
    {
      name: 'policyid', help: 'Policy ID.', readOnly: true, quoted: false,
      parts: [{ name: 'policyid', type: 'INT', description: 'Policy ID.' }],
    },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    enable('status', 'Enable/disable the active status of this policy.', true),
    choice('type', 'IPv4/IPv6 source NAT.', [
      { keyword: 'ipv4', description: 'IPv4 source NAT.' },
      { keyword: 'ipv6', description: 'IPv6 source NAT.' },
    ], 'ipv4'),
    { ...refList('srcintf', 'Source interface name from available interfaces.',
      INTERFACE_TARGETS), checkedName: 'name' },
    { ...refList('dstintf', 'Destination interface name from available interfaces.',
      INTERFACE_TARGETS), checkedName: 'name', availableWhen: (object: FortiObjectView) => !crossesFamilies(object) },
    { ...refList('orig-addr', 'IPv4 Original address.', ADDRESS_TARGETS), availableWhen: ipv4Map },
    { ...refList('dst-addr', 'IPv4 Destination address.', ADDRESS_TARGETS), availableWhen: ipv4Map },
    { ...refList('orig-addr6', 'IPv6 Original address.', ADDRESS6_TARGETS), availableWhen: ipv6Map },
    { ...refList('dst-addr6', 'IPv6 Destination address.', ADDRESS6_TARGETS), availableWhen: ipv6Map },
    count('protocol', 'Integer value for the protocol type (0 - 255).', 0, 255, 0),
    {
      name: 'orig-port', help: 'Original port.', quoted: false,
      parts: [{
        name: 'orig-port', type: 'WORD', literal: '<port>[-<port>]',
        description: 'Original port or port range.',
      }],
      defaultValue: ['0'],
    },
    enable('nat', 'Enable/disable source NAT.', true),
    { ...enable('nat46', 'Enable/disable NAT46.'), availableWhen: ipv4Map },
    { ...enable('nat64', 'Enable/disable NAT64.'), availableWhen: ipv6Map },
    { ...refList('nat-ippool', 'Name of the IP pools to be used to translate addresses from available IP Pools.',
      ['firewall ippool']), availableWhen: (object: FortiObjectView) => (ipv4Map(object) ? object.effective('nat46')[0] !== 'enable' : object.effective('nat64')[0] === 'enable') },
    { ...refList('nat-ippool6', 'IPv6 pools to be used for source NAT.', ['firewall ippool6']), rejects: nat46PoolOnly, availableWhen: object => (ipv6Map(object) ? object.effective('nat64')[0] !== 'enable' : object.effective('nat46')[0] === 'enable') },
    enable('port-preserve', 'Enable/disable preservation of the original source port from source NAT if it has not been used.', true),
    {
      name: 'nat-port', help: 'Translated port or port range.', quoted: false, availableWhen: (object: FortiObjectView) => !crossesFamilies(object),
      parts: [{
        name: 'nat-port', type: 'WORD', literal: '<port>[-<port>]',
        description: 'Translated port or port range.',
      }],
      defaultValue: ['0'],
      hidden: true,
    },
    { ...count('dst-port', 'Destination port or port range (1 to 65535, 0 means any).', 0, 65535, 0), hidden: true, availableWhen: (object: FortiObjectView) => object.effective('nat64')[0] === 'enable' },
    text('comments', 'Comment.'),
  ],
  onCommit(object, context) {
    const required = ['srcintf', ...(crossesFamilies(object) ? [] : ['dstintf']), ...(object.effective('type')[0] === 'ipv6' ? ['orig-addr6', 'dst-addr6'] : ['orig-addr', 'dst-addr'])];
    for (const name of required) {
      if (object.effective(name).length === 0) return `Attribute '${name}' MUST be set.`;
    }
    const ipv6 = object.effective('type')[0] === 'ipv6';
    if (ipv6 || crossesFamilies(object)) {
      context.device.removeCentralSnat(object.key);
      context.device.applyCentralSnat6({
        id: object.key,
        position: context.position,
        enabled: object.effective('status')[0] !== 'disable',
        translate: object.effective('nat')[0] !== 'disable',
        sourceInterfaces: [...object.effective('srcintf')],
        destinationInterfaces: [...object.effective('dstintf')],
        originalAddresses: [...object.effective(ipv6 ? 'orig-addr6' : 'orig-addr')],
        destinationAddresses: [...object.effective(ipv6 ? 'dst-addr6' : 'dst-addr')],
        protocol: portNumber(object.effective('protocol')[0], 0),
        family: !ipv6 ? 'nat46' : servesNat64(object) ? 'nat64' : 'nat66',
        destinationPort: servesNat64(object) ? portNumber(object.effective('dst-port')[0], 0) : 0,
        pools: [...object.effective(servesNat64(object) ? 'nat-ippool' : 'nat-ippool6')],
      });
      return undefined;
    }
    context.device.removeCentralSnat6(object.key);
    const pool = object.effective('nat-ippool')[0];
    const ports = splitPortRange(object.effective('orig-port')[0]);
    const translated = splitPortRange(object.effective('nat-port')[0]);
    const protocol = portNumber(object.effective('protocol')[0], 0);

    context.device.applyCentralSnat({
      id: object.key,
      position: context.position,
      enabled: object.effective('status')[0] !== 'disable',
      translate: object.effective('nat')[0] !== 'disable',
      sourceInterfaces: [...object.effective('srcintf')],
      destinationInterfaces: [...object.effective('dstintf')],
      originalAddresses: [...object.effective('orig-addr')],
      destinationAddresses: [...object.effective('dst-addr')],
      protocol,
      sourcePortFrom: ports.from,
      sourcePortTo: ports.to,
      translatedPortFrom: translated.from > 0 ? translated.from : undefined,
      translatedPortTo: translated.from > 0 ? translated.to : undefined,
      pool: pool || undefined,
      comment: object.effective('comments')[0] || undefined,
    });
  },
  onDelete(key, context) {
    context.device.removeCentralSnat6(key);
    context.device.removeCentralSnat(key);
  },
};

export function splitRange(raw: string): { from: string; to?: string } {
  const [from, to] = raw.split('-');
  return { from: (from ?? '').trim(), to: to === undefined ? undefined : to.trim() };
}

export function splitPortRange(raw: string | undefined): { from: number; to: number } {
  const [from, to] = (raw ?? '').split('-');
  const low = portNumber(from, 0);
  return { from: low, to: to === undefined ? low : portNumber(to, low) };
}

export const FIREWALL_VIPGRP: FortiTableSpec = {
  path: ['firewall', 'vipgrp'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'fwgrp',
  renderOrder: 152,
  help: 'Configure IPv4 virtual IP groups.',
  attributes: [
    { ...word('name', 'VIP group name.'), readOnly: true },
    { ...word('uuid', 'Universally Unique Identifier.'), quoted: false },
    count('color', 'Color of icon on the GUI.', 0, 32, 0),
    text('comments', 'Comment.'),
    reference('interface', 'Interface.', INTERFACE_TARGETS),
    refList('member', 'Member VIP objects of the group.', ['firewall vip']),
  ],
  onCommit(object, context) {
    context.objects.removeAddressGroup(object.key);
    const iface = object.effective('interface')[0] ?? '';
    context.objects.bindGroupToInterface(object.key, iface === '' || iface === 'any' ? undefined : iface);
    const members = object.effective('member');
    if (members.length === 0) return "Attribute 'member' MUST be set.";
    context.objects.addAddressGroup(object.key, members, object.effective('comments')[0] || undefined);
  },
  onDelete(key, context) {
    context.objects.removeAddressGroup(key);
  },
};

export const FIREWALL_NAT_SPECS: readonly FortiTableSpec[] = Object.freeze([
  FIREWALL_IPPOOL,
  LDB_MONITOR,
  FIREWALL_VIP,
  FIREWALL_VIPGRP,
  FIREWALL_CENTRAL_SNAT_MAP,
]);
