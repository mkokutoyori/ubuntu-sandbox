import * as rejections from './rejections';
import {
  address, choice, count, enable, reference, refList, text, word,
  type FortiObjectView, type FortiTableSpec,
} from './types';
import type {
  SdwanLoadBalanceMode, SdwanProtocol, SdwanServiceMode, SdwanTieBreak,
} from '../../../sdwan/SdwanTable';

const ALL_MEMBERS = '0';
const DEFAULT_SDWAN_ZONE = 'virtual-wan-link';

const SDWAN_ZONE: FortiTableSpec = {
  path: ['system', 'sdwan', 'zone'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Configure SD-WAN zones.',
  predefined: [DEFAULT_SDWAN_ZONE],
  attributes: [
    { ...word('name', 'Zone name.'), readOnly: true },
    choice('service-sla-tie-break',
      'Method of selecting member if more than one meets the SLA.', [
        {
          keyword: 'cfg-order',
          description: 'Members that meet the SLA are selected in configuration order.',
        },
        {
          keyword: 'fib-best-match',
          description: 'Members that meet the SLA are selected by best route match.',
        },
        {
          keyword: 'input-device',
          description: 'Members that meet the SLA are selected by matching the input device.',
        },
      ], 'cfg-order'),
  ],
};

function balancesBy(mode: string): (object: FortiObjectView) => boolean {
  return (object) => (object.setting('system sdwan', 'load-balance-mode')[0] ?? 'source-ip-based') === mode;
}

const SDWAN_MEMBER: FortiTableSpec = {
  path: ['system', 'sdwan', 'members'],
  getRowLine: entry => `seq-num:     ${entry.key}       interface: ${entry.effective('interface')[0] ?? ''}            zone: ${entry.effective('zone')[0] ?? ''}`,
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 2,
  help: 'FortiGate interfaces added to the SD-WAN.',
  attributes: [
    { ...word('seq-num', 'Sequence number.'), readOnly: true },
    reference('interface', 'Interface name.', ['system interface']),
    reference('zone', 'Zone this member belongs to.', ['system sdwan zone'], DEFAULT_SDWAN_ZONE),
    address('gateway', 'Gateway IP reached through this member.', '0.0.0.0'),
    address('preferred-source', 'Preferred source of route for this member.', '0.0.0.0'),
    { ...address('source', 'Source IP address used in the health-check packet to the server.', '0.0.0.0'), rejects: rejections.nodeCheckedAddress('source') },
    word('gateway6', 'IPv6 gateway.', '::'),
    word('source6', 'Source IPv6 address used in the health-check packet to the server.', '::'),
    count('cost', 'Cost of this interface for services in SLA mode (0 - 4294967295, default = 0).', 0, 4294967295, 0),
    count('priority', 'Priority of the interface for IPv4 (1 - 65535, default = 1). Used for SD-WAN rules or priority rules.', 1, 65535, 1),
    count('priority6', 'Priority of the interface for IPv6 (1 - 65535, default = 1024). Used for SD-WAN rules or priority rules.', 1, 65535, 1024),
    count('priority-in-sla', 'Preferred priority of routes to this member when this member is in-sla (0 - 65535, default = 0).', 0, 65535, 0),
    count('priority-out-sla', 'Preferred priority of routes to this member when this member is out-of-sla (0 - 65535, default = 0).', 0, 65535, 0),
    { ...count('weight', 'Weight for weight-based load balancing — higher takes more.',
      0, 255, 0), availableWhen: balancesBy('weight-based') },
    { ...count('volume-ratio',
      'Volume ratio for measured-volume-based load balancing.', 0, 255, 0), availableWhen: balancesBy('measured-volume-based') },
    { ...count('spillover-threshold',
      'Egress spillover threshold for this interface, in kbit/s.',
      0, 16776000, 0), availableWhen: balancesBy('usage-based') },
    enable('status', 'Enable/disable this member.', true),
    text('comment', 'Comments.'),
  ],
};

const SDWAN_SLA: FortiTableSpec = {
  path: ['system', 'sdwan', 'health-check', 'sla'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Service level agreement (SLA).',
  attributes: [
    { ...word('id', 'SLA identifier.'), readOnly: true },
    count('latency-threshold', 'Latency for SLA to make decision in milliseconds.', 0, 10000000, 5),
    count('jitter-threshold', 'Jitter for SLA to make decision in milliseconds.',
      0, 10000000, 5),
    count('packetloss-threshold', 'Maximum packet loss, in percent.', 0, 100, 0),
  ],
};

const SDWAN_HEALTH_CHECK: FortiTableSpec = {
  path: ['system', 'sdwan', 'health-check'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 3,
  help: 'SD-WAN status checking or health checking.',
  attributes: [
    { ...word('name', 'Health check name.'), readOnly: true },
    enable('system-dns', 'Enable/disable system DNS as the probe server.'),
    {
      name: 'server',
      help: 'Servers this check probes; the next one is used when the previous '
        + 'does not answer.',
      quoted: true,
      multiValue: true,
      parts: [{
        name: 'server', type: 'WORD',
        description: 'IP address or FQDN name of the server.',
      }],
      defaultValue: [],
    },
    {
      ...choice('protocol', 'Protocol used to determine if the server is up.', [
        { keyword: 'ping', description: 'ICMP echo.' },
        { keyword: 'tcp-connect', description: 'TCP three-way handshake.' },
        { keyword: 'http', description: 'HTTP GET.' },
        { keyword: 'https', description: 'HTTPS GET.' },
        { keyword: 'dns', description: 'DNS query.' },
      ], 'ping'),
      availableWhen: view => view.effective('system-dns')[0] !== 'enable',
    },
    count('port', 'Port the check connects to.', 0, 65535, 0),
    {
      ...text('http-get', 'URL used to communicate with the server (HTTP health checks).'),
      availableWhen: (view) => ['http', 'https'].includes(view.effective('protocol')[0]),
    },
    {
      ...word('dns-request-domain', 'Fully qualified domain name to resolve for the DNS probe.', 'www.example.com'),
      availableWhen: (view) => view.effective('protocol')[0] === 'dns' || view.effective('system-dns')[0] === 'enable',
    },
    count('interval', 'Milliseconds between probes.', 20, 3600000, 500),
    count('probe-timeout', 'Time to wait before a probe packet is considered lost, in milliseconds.', 20, 3600000, 500),
    count('probe-count', 'Probes sent per round.', 5, 30, 5),
    count('failtime', 'Consecutive failures before the member is dead.', 1, 3600, 5),
    count('recoverytime', 'Consecutive successes before it is alive again.', 1, 3600, 5),
    enable('update-static-route',
      'Withdraw the static route of a member the health check declares dead.', true),
    {
      name: 'members',
      help: 'Member sequence numbers this check watches.',
      quoted: false,
      multiValue: true,
      parts: [{
        name: 'seq-num', type: 'INT', range: [0, 512] as [number, number],
        description: 'Sequence number of a declared member, or 0 for all of them.',
      }],
      defaultValue: [ALL_MEMBERS],
    },
  ],
  children: [SDWAN_SLA],
  onCommit(object) {
    const servers = object.effective('server');
    const others = object.parentObject()?.childEntries('health-check').filter(check => check.key !== object.key) ?? [];
    for (const server of servers) {
      const holder = others.find(check => check.effective('server').includes(server));
      if (holder !== undefined) return `Server ${server} is duplicated in the ${object.key} and ${holder.key}\nobject set operator error, -7 discard the setting`;
    }
    return undefined;
  },
};

const SDWAN_DUPLICATION: FortiTableSpec = {
  path: ['system', 'sdwan', 'duplication'],
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 5,
  help: 'Create SD-WAN duplication rule.',
  attributes: [
    { ...word('id', 'Duplication rule ID (1 - 255).'), readOnly: true },
    refList('srcaddr', 'Source address or address group names.', ['firewall address']),
    refList('dstaddr', 'Destination address or address group names.', ['firewall address']),
    refList('srcintf', 'Incoming (ingress) interfaces or zones.', ['system interface', 'system zone']),
    refList('dstintf', 'Outgoing (egress) interfaces or zones.', ['system interface', 'system zone']),
    refList('service', 'Service and service group name.', ['firewall service custom', 'firewall service group']),
    {
      ...choice('packet-duplication', 'Configure packet duplication method.', [
        { keyword: 'disable', description: 'Disable packet duplication.' },
        { keyword: 'force', description: 'Duplicate packets across all interface members of the SD-WAN zone.' },
        { keyword: 'on-demand', description: 'Duplicate packets across all interface members of the SD-WAN zone based on the link quality.' },
      ], 'disable'),
      unimplementedValues: {
        'on-demand': 'duplicating only while a link is degraded needs the rule to read the SLA of the member in use, which a duplication rule does not reference here; `force` is built.',
      },
    },
    enable('packet-de-duplication', 'Enable/disable discarding of packets that have been duplicated.'),
  ],
};

const SDWAN_SERVICE_SLA: FortiTableSpec = {
  path: ['system', 'sdwan', 'service', 'sla'],
  kind: 'table',
  keyType: 'name',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 1,
  help: 'Service level agreement (SLA).',
  attributes: [
    { ...word('health-check', 'Health check this rule reads.'), readOnly: true },
    count('id', 'SLA identifier within that health check.', 0, 4294967295, 0),
  ],
};

const SDWAN_SERVICE: FortiTableSpec = {
  path: ['system', 'sdwan', 'service'],
  getRowLine: entry => `id:     ${entry.key}       name: ${entry.effective('name')[0] ?? ''}`.trimEnd(),
  kind: 'table',
  keyType: 'integer',
  ordered: true,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 4,
  help: 'Create SD-WAN rules to steer traffic.',
  attributes: [
    { ...word('id', 'Rule identifier.'), readOnly: true },
    { ...text('name', 'Rule name.'), quoted: true },
    choice('mode', 'How the outgoing member is chosen.', [
      { keyword: 'auto', description: 'Lowest cost.' },
      { keyword: 'manual', description: 'The first priority member, health ignored.' },
      { keyword: 'priority', description: 'Best quality by priority order.' },
      { keyword: 'sla', description: 'First member meeting the SLA.' },
      { keyword: 'load-balance', description: 'Spread across members.' },
    ], 'auto'),
    refList('src', 'Source addresses this rule matches.', ['firewall address']),
    refList('dst', 'Destination addresses this rule matches.', ['firewall address']),
    {
      name: 'priority-members',
      help: 'Member sequence numbers, in order of preference.',
      quoted: false,
      multiValue: true,
      parts: [{
        name: 'seq-num', type: 'INT', range: [1, 512] as [number, number],
        description: 'Sequence number of a declared member.',
      }],
      defaultValue: [],
    },
  ],
  children: [SDWAN_SERVICE_SLA],
};

function watchedMembers(check: FortiObjectView, sdwan: FortiObjectView): number[] {
  const declared = check.effective('members');
  const watched = declared.includes(ALL_MEMBERS) ? sdwan.childEntries('members').map(member => member.key) : declared;
  return watched.map(value => Number.parseInt(value, 10)).filter(Number.isFinite);
}

const SDWAN_NEIGHBOR: FortiTableSpec = {
  path: ['system', 'sdwan', 'neighbor'],
  kind: 'table',
  keyType: 'name',
  ordered: false,
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 4.5,
  help: 'Create SD-WAN neighbor from BGP neighbor table to control route advertisements according to SLA status.',
  attributes: [
    { ...word('ip', 'IP/IPv6 address of neighbor or neighbor-group name.'), readOnly: true },
    { ...refList('member', 'Member sequence number list.', ['system sdwan members']), quoted: false },
    count('minimum-sla-meet-members', 'Minimum number of members which meet SLA when the neighbor is preferred.', 1, 255, 1),
    choice('mode', 'What metric to select the neighbor.', [
      { keyword: 'sla', description: 'Select neighbor based on SLA link quality.' },
      { keyword: 'speedtest', description: 'Select neighbor based on the speedtest status.' },
    ], 'sla'),
    choice('role', 'Role of neighbor.', [
      { keyword: 'standalone', description: 'Standalone neighbor.' },
      { keyword: 'primary', description: 'Primary neighbor.' },
      { keyword: 'secondary', description: 'Secondary neighbor.' },
    ], 'standalone'),
    choice('route-metric', 'Route-metric of neighbor.', [
      { keyword: 'preferable', description: 'Select neighbor based on its hc to match bgp preferable/unpreferable route_map.' },
      { keyword: 'priority', description: "Select neighbor based on its members' priority-in-sla/priority-out-sla value." },
    ], 'preferable'),
    reference('health-check', 'SD-WAN health-check name.', ['system sdwan health-check'], ''),
    count('sla-id', 'SLA ID.', 0, 4294967295, 0),
    count('service-id', 'SD-WAN service ID to work with the neighbor.', 0, 4294967295, 0),
  ],
};

export const SYSTEM_SDWAN: FortiTableSpec = {
  path: ['system', 'sdwan'],
  kind: 'object',
  scope: 'vdom',
  accessGroup: 'netgrp',
  renderOrder: 200,
  help: 'Configure redundant Internet connections with multiple outbound links.',
  attributes: [
    enable('status', 'Enable/disable SD-WAN.'),
    {
      ...choice('load-balance-mode',
        'How traffic is spread when several members serve.', [
          { keyword: 'source-ip-based', description: 'By source address.' },
          { keyword: 'weight-based', description: 'By weight.' },
          { keyword: 'usage-based', description: 'By spillover.' },
          { keyword: 'source-dest-ip-based', description: 'By source and destination.' },
          { keyword: 'measured-volume-based', description: 'By volume ratio.' },
        ], 'source-ip-based'),
    },
    enable('speedtest-bypass-routing', 'Enable/disable bypass routing when speedtest on a SD-WAN member.'),
    count('duplication-max-num', 'Maximum number of interface members a packet is duplicated in the SD-WAN zone (2 - 4, default = 2).', 2, 4, 2),
    count('duplication-max-discrepancy', 'Maximum discrepancy between two packets for deduplication in milliseconds (250 - 1000, default = 250).', 250, 1000, 250),
    enable('neighbor-hold-down', 'Enable/disable hold switching from the secondary neighbor to the primary neighbor.'),
    count('neighbor-hold-down-time', 'Seconds a neighbour is held down.', 0, 10000000, 0),
    count('app-perf-log-period', 'Time interval in seconds that application performance logs are generated (0 - 3600, default = 0).', 0, 3600, 0),
    count('neighbor-hold-boot-time', 'Waiting period in seconds when switching from the primary neighbor to the secondary neighbor from the neighbor start. (0 - 10000000, default = 0).', 0, 10000000, 0),
    enable('fail-detect', 'Enable/disable SD-WAN Internet connection status checking (failure detection).'),
  ],
  children: [SDWAN_ZONE, SDWAN_MEMBER, SDWAN_HEALTH_CHECK, SDWAN_SERVICE, SDWAN_NEIGHBOR, SDWAN_DUPLICATION],
  onCommit(object, context) {
    for (const member of object.childEntries('members')) {
      const refusal = context.device.refuseBoundInterface(
        member.effective('interface')[0] ?? '', ['system.sdwan']);
      if (refusal) return refusal;
    }
    return context.device.applySdwan({
      enabled: object.effective('status')[0] === 'enable',
      loadBalanceMode: (object.effective('load-balance-mode')[0]
        ?? 'source-ip-based') as SdwanLoadBalanceMode,
      zones: object.childEntries('zone').map(zone => ({
        name: zone.key,
        tieBreak: (zone.effective('service-sla-tie-break')[0]
          ?? 'cfg-order') as SdwanTieBreak,
      })),
      members: object.childEntries('members').map(member => ({
        sequence: Number.parseInt(member.key, 10),
        iface: member.effective('interface')[0] ?? '',
        gateway: member.effective('gateway')[0] ?? '0.0.0.0',
        priority: Number.parseInt(member.effective('priority')[0] ?? '1', 10),
        zone: member.effective('zone')[0] ?? '',
        enabled: member.effective('status')[0] !== 'disable',
        weight: Number.parseInt(member.effective('weight')[0] ?? '0', 10),
        volumeRatio: Number.parseInt(member.effective('volume-ratio')[0] ?? '0', 10),
        spilloverKbps: Number.parseInt(member.effective('spillover-threshold')[0] ?? '0', 10),
      })),
      healthChecks: object.childEntries('health-check').map(check => ({
        name: check.key,
        servers: [...check.effective('server')],
        protocol: (check.effective('protocol')[0] ?? 'ping') as SdwanProtocol,
        port: Number.parseInt(check.effective('port')[0] ?? '0', 10),
        httpGet: check.effective('http-get')[0] || undefined,
        intervalMs: Number.parseInt(check.effective('interval')[0] ?? '500', 10),
        probeTimeoutMs: Number.parseInt(check.effective('probe-timeout')[0] ?? '500', 10),
        systemDns: check.effective('system-dns')[0] === 'enable',
        dnsDomain: check.effective('dns-request-domain')[0] || undefined,
        probeCount: Number.parseInt(check.effective('probe-count')[0] ?? '5', 10),
        failtime: Number.parseInt(check.effective('failtime')[0] ?? '5', 10),
        recoverytime: Number.parseInt(check.effective('recoverytime')[0] ?? '5', 10),
        updateStaticRoute: check.effective('update-static-route')[0] !== 'disable',
        members: watchedMembers(check, object),
        sla: check.childEntries('sla').map(sla => ({
          id: Number.parseInt(sla.key, 10),
          latencyThresholdMs:
            Number.parseInt(sla.effective('latency-threshold')[0] ?? '5', 10),
          jitterThresholdMs:
            Number.parseInt(sla.effective('jitter-threshold')[0] ?? '5', 10),
          packetLossThresholdPercent:
            Number.parseInt(sla.effective('packetloss-threshold')[0] ?? '0', 10),
        })),
      })),
      duplications: object.childEntries('duplication').map(rule => ({
        id: rule.key,
        srcIntf: [...rule.effective('srcintf')],
        dstIntf: [...rule.effective('dstintf')],
        srcAddr: [...rule.effective('srcaddr')],
        dstAddr: [...rule.effective('dstaddr')],
        services: [...rule.effective('service')],
        mode: (rule.effective('packet-duplication')[0] ?? 'disable') as 'disable' | 'force',
        deDuplicate: rule.effective('packet-de-duplication')[0] === 'enable',
        maxCopies: 1,
      })),
      services: object.childEntries('service').map(service => ({
        id: service.key,
        name: service.effective('name')[0] ?? '',
        mode: (service.effective('mode')[0] ?? 'auto') as SdwanServiceMode,
        sources: [...service.effective('src')],
        destinations: [...service.effective('dst')],
        priorityMembers: service.effective('priority-members')
          .map(value => Number.parseInt(value, 10)).filter(Number.isFinite),
        healthCheck: service.childEntries('sla')[0]?.key ?? '',
        slaId: Number.parseInt(
          service.childEntries('sla')[0]?.effective('id')[0] ?? '0', 10),
      })),
    });
  },
};

export const SDWAN_SPECS: readonly FortiTableSpec[] = Object.freeze([SYSTEM_SDWAN]);
