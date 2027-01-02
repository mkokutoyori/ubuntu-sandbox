import type { FortiObjectView, FortiTableSpec } from './types';

type Condition = (object: FortiObjectView) => boolean;

interface Gate {
  readonly path: string;
  readonly names: readonly string[];
  readonly when: Condition;
}

const value = (object: FortiObjectView, attribute: string): string | undefined =>
  object.effective(attribute)[0];

const equals = (attribute: string, expected: string, fallback = ''): Condition =>
  (object) => (value(object, attribute) ?? fallback) === expected;

const oneOf = (attribute: string, expected: readonly string[], fallback = ''): Condition =>
  (object) => expected.includes(value(object, attribute) ?? fallback);

const syslogCollectors = ['syslogd', 'syslogd2', 'syslogd3', 'syslogd4'];

const absentOnThisBuild: Condition = () => false;

const GATES: readonly Gate[] = [
  { path: 'firewall local-in-policy', names: ['ha-mgmt-intf-only'], when: absentOnThisBuild },
  { path: 'system console', names: ['mode', 'baudrate', 'fortiexplorer'], when: absentOnThisBuild },
  { path: 'system ha', names: ['session-pickup-connectionless', 'session-pickup-delay'], when: equals('session-pickup', 'enable', 'disable') },
  { path: 'system ha', names: ['ha-mgmt-status'], when: (object) => (value(object, 'mode') ?? 'standalone') !== 'standalone' },
  { path: 'system ha', names: ['override-wait-time'], when: equals('override', 'enable', 'disable') },
  {
    path: 'system ha',
    names: ['memory-failover-threshold', 'memory-failover-monitor-period', 'memory-failover-sample-rate', 'memory-failover-flip-timeout'],
    when: equals('memory-based-failover', 'enable', 'disable'),
  },
  {
    path: 'system ha', names: ['pingserver-failover-threshold', 'pingserver-secondary-force-reset', 'pingserver-flip-timeout'],
    when: (object) => value(object, 'pingserver-monitor-interface') !== undefined,
  },
  { path: 'log setting', names: ['log-invalid-packet'], when: absentOnThisBuild },
  { path: 'system email-server', names: ['reply-to'], when: absentOnThisBuild },
  { path: 'system global', names: ['ssh-kex-algo', 'ssh-enc-algo', 'ssh-mac-algo', 'ssh-hostkey-algo', 'strong-crypto'], when: absentOnThisBuild },
  { path: 'system settings', names: ['inspection-mode'], when: absentOnThisBuild },
  { path: 'system vxlan', names: ['learn-from-traffic'], when: absentOnThisBuild },
  { path: 'webfilter search-engine', names: ['charset'], when: absentOnThisBuild },
  {
    path: 'firewall shaper traffic-shaper',
    names: ['diffservcode'],
    when: equals('diffserv', 'enable'),
  },
  {
    path: 'router static',
    names: ['gateway', 'preferred-source', 'device', 'dynamic-gateway', 'sdwan-zone', 'dstaddr',
      'internet-service', 'internet-service-custom', 'bfd'],
    when: (object) => value(object, 'blackhole') !== 'enable',
  },
  {
    path: 'system password-policy',
    names: ['apply-to', 'minimum-length', 'min-lower-case-letter', 'min-upper-case-letter',
      'min-non-alphanumeric', 'min-number', 'min-change-characters', 'expire-status',
      'reuse-password', 'reuse-password-limit'],
    when: equals('status', 'enable'),
  },
  ...syslogCollectors.map((collector) => ({
    path: `log ${collector} setting`,
    names: ['server', 'port', 'mode', 'facility', 'max-log-rate', 'format', 'source-ip', 'source-ip-interface', 'priority', 'interface-select-method', 'vrf-select'],
    when: equals('status', 'enable'),
  })),
  {
    path: 'firewall policy',
    names: ['nat', 'capture-packet', 'utm-status', 'inspection-mode',
      'auto-asic-offload', 'diffserv-copy', 'diffserv-forward', 'diffserv-reverse',
      'diffservcode-forward', 'diffservcode-rev', 'disclaimer', 'nat64', 'nat46', 'per-ip-shaper',
      'traffic-shaper', 'traffic-shaper-reverse', 'tcp-session-without-syn',
      'firewall-session-dirty', 'policy-expiry-date', 'policy-expiry-date-utc'],
    when: equals('action', 'accept'),
  },
  {
    path: 'firewall policy',
    names: ['ippool', 'fixedport'],
    when: (object) => value(object, 'nat') === 'enable' || value(object, 'nat64') === 'enable' || value(object, 'nat46') === 'enable',
  },
  {
    path: 'router bgp',
    names: ['dampening-max-suppress-time', 'dampening-reachability-half-life', 'dampening-reuse',
      'dampening-suppress', 'dampening-unreachability-half-life'],
    when: equals('dampening', 'enable'),
  },
  {
    path: 'router bgp',
    names: ['graceful-restart-time', 'graceful-stalepath-time', 'graceful-end-on-timer'],
    when: equals('graceful-restart', 'enable'),
  },
  { path: 'firewall address', names: ['cache-ttl'], when: equals('type', 'fqdn') },
  { path: 'system ntp', names: ['key', 'key-id', 'key-type'], when: equals('authentication', 'enable') },
  { path: 'user ldap', names: ['username', 'password'], when: equals('type', 'regular') },
  { path: 'vpn ipsec phase1-interface', names: ['certificate'], when: equals('authmethod', 'signature') },
  { path: 'vpn ipsec phase1-interface', names: ['ppk', 'ppk-identity', 'ppk-secret'], when: equals('ike-version', '2') },
  { path: 'web-proxy explicit', names: ['http-incoming-port', 'sec-default-action'], when: equals('status', 'enable') },
  { path: 'system vxlan', names: ['multicast-ttl'], when: oneOf('ip-version', ['ipv4-multicast', 'ipv6-multicast']) },
  { path: 'webfilter search-engine', names: ['safesearch-str'], when: oneOf('safesearch', ['translate', 'url']) },
  { path: 'firewall service custom', names: ['icmptype', 'icmpcode'], when: oneOf('protocol', ['ICMP', 'ICMP6']) },
  { path: 'firewall service custom', names: ['protocol-number'], when: equals('protocol', 'IP') },
  { path: 'firewall service custom', names: ['tcp-portrange', 'udp-portrange', 'udplite-portrange', 'sctp-portrange'], when: equals('protocol', 'TCP/UDP/UDP-Lite/SCTP') },
  { path: 'firewall address', names: ['allow-routing'], when: (object) => value(object, 'type') !== 'iprange' },
  {
    path: 'router policy',
    names: ['start-port', 'end-port', 'start-source-port', 'end-source-port'],
    when: oneOf('protocol', ['6', '17', '132']),
  },
  { path: 'firewall ippool', names: ['permit-any-host'], when: equals('type', 'fixed-port-range') },
  { path: 'user local', names: ['radius-server'], when: equals('type', 'radius') },
  { path: 'user local', names: ['ldap-server'], when: equals('type', 'ldap') },
  { path: 'user local', names: ['tacacs+-server'], when: equals('type', 'tacacs+') },
  { path: 'user local', names: ['fortitoken'], when: equals('two-factor', 'fortitoken') },
  { path: 'system dns-database', names: ['ip-primary'], when: equals('type', 'secondary') },
];

export function applyVisibility(specs: readonly FortiTableSpec[]): readonly FortiTableSpec[] {
  return specs.map((spec) => {
    const gates = GATES.filter((gate) => gate.path === spec.path.join(' '));
    if (gates.length === 0) return spec;
    return {
      ...spec,
      attributes: spec.attributes.map((attribute) => {
        const gate = gates.find((candidate) => candidate.names.includes(attribute.name));
        if (gate === undefined) return attribute;
        const existing = attribute.availableWhen;
        return {
          ...attribute,
          availableWhen: existing === undefined
            ? gate.when
            : (object: FortiObjectView) => existing(object) && gate.when(object),
        };
      }),
    };
  });
}
