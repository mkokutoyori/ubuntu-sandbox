import {
  choice, count, enable, reference, refList, text, word,
  type FortiAttributeSpec, type FortiTableSpec,
} from './types';
import type { HaMode } from '../../../ha/HaTypes';

function heartbeatDevices(): FortiAttributeSpec {
  return {
    name: 'hbdev',
    help: 'Heartbeat interfaces, each followed by its priority.',
    quoted: false,
    quoteValue: (value) => !/^\d+$/.test(value),
    multiValue: true,
    parts: [{
      name: 'interface', type: 'WORD',
      description: 'An interface name, then a priority from 0 to 512.',
    }],
    defaultValue: [],
    referenceTo: ['system interface'],
    referenceExempts: (value) => value === '' || /^\d+$/.test(value),
    unknownReferenceLead: (name) => `'${name}' is not a valid interface`,
  };
}

export const SYSTEM_HA: FortiTableSpec = {
  path: ['system', 'ha'],
  kind: 'object',
  scope: 'global',
  accessGroup: 'sysgrp',
  renderOrder: 30,
  help: 'Configure HA.',
  attributes: [
    { ...text('group-name', 'Cluster group name.'), quoted: true },
    count('group-id', 'Cluster group identifier.', 0, 1023, 0),
    choice('mode', 'HA mode.', [
      { keyword: 'standalone', description: 'Not part of a cluster.' },
      { keyword: 'a-a', description: 'Active-active.' },
      { keyword: 'a-p', description: 'Active-passive.' },
    ], 'standalone'),
    { ...text('password', 'Cluster password.'), quoted: true, secret: true },
    heartbeatDevices(),
    { ...enable('override', 'Enable/disable taking the primary role back.'), showDefault: true },
    count('priority', 'Election priority — the largest wins.', 0, 255, 128),
    enable('sync-config', 'Enable/disable configuration synchronization.', true),
    enable('session-pickup', 'Enable/disable synchronising the session table.'),
    enable('session-pickup-connectionless', 'Enable/disable UDP and ICMP session sync.'),
    enable('session-pickup-delay', 'Enable to sync sessions longer than 30 sec. Only longer lived sessions need to be synced.'),
    enable('link-failed-signal', 'Enable to shut down all interfaces for 1 sec after a failover. Use if gratuitous ARPs do not update network.'),
    count('ha-uptime-diff-margin', 'Normally you would only reduce this value for failover testing.', 1, 65535, 300),
    count('failover-hold-time', 'Time to wait before failover (0 - 300 sec, default = 0), to avoid flip.', 0, 300, 0),
    count('override-wait-time', 'Delay negotiating if override is enabled (0 - 3600 sec). Reduces how often the cluster negotiates.', 0, 3600, 0),
    refList('monitor', 'Interfaces whose failure triggers a failover.',
      ['system interface']),
    count('hb-interval', 'Heartbeat interval, in 100 ms units.', 1, 20, 2),
    choice('hb-interval-in-milliseconds', 'Units of heartbeat interval time between sending heartbeat packets. Default is 100ms.', [
      { keyword: '100ms', description: 'Each heartbeat interval is 100ms.' },
      { keyword: '10ms', description: 'Each heartbeat interval is 10ms.' },
    ], '100ms'),
    count('hb-lost-threshold', 'Missed heartbeats before a peer is lost.', 1, 60, 6),
    count('hello-holddown', 'Time to wait before changing from hello to work state (5 - 300 sec).', 5, 300, 20),
    enable('gratuitous-arps', 'Enable/disable gratuitous ARPs. Disable if link-failed-signal enabled.', true),
    count('arps', 'Number of gratuitous ARPs sent by the new primary (1 - 60). Lower to reduce traffic. Higher to reduce failover time.', 1, 60, 5),
    count('arps-interval', 'Time between gratuitous ARPs (1 - 20 sec). Lower to reduce failover time. Higher to reduce traffic.', 1, 20, 8),
    count('route-ttl', 'TTL for primary unit routes (5 - 3600 sec). Increase to maintain active routes during failover.', 5, 3600, 10),
    count('route-wait', 'Time to wait before sending new routes to the cluster (0 - 3600 sec).', 0, 3600, 0),
    count('route-hold', 'Time to wait between routing table updates to the cluster (0 - 3600 sec).', 0, 3600, 10),
    enable('memory-based-failover', 'Enable/disable memory based failover.'),
    count('memory-failover-threshold', 'Memory usage threshold to trigger memory based failover (0 means using conserve mode threshold in system.global).', 0, 95, 0),
    count('memory-failover-monitor-period', 'Duration of high memory usage before memory based failover is triggered in seconds (1 - 300, default = 60).', 1, 300, 60),
    count('memory-failover-sample-rate', 'Rate at which memory usage is sampled in order to measure memory usage in seconds (1 - 60, default = 1).', 1, 60, 1),
    count('memory-failover-flip-timeout', 'Time to wait between subsequent memory based failovers in minutes (6 - 2147483647, default = 6).', 6, 2147483647, 6),
    refList('pingserver-monitor-interface', 'Interfaces to check for remote IP monitoring.', ['system interface']),
    count('pingserver-failover-threshold', 'Remote IP monitoring failover threshold (0 - 50).', 0, 50, 0),
    enable('pingserver-secondary-force-reset', 'Enable to force the cluster to negotiate after a remote IP monitoring failover.', true),
    count('pingserver-flip-timeout', 'Time to wait in minutes before renegotiating after a remote IP monitoring failover.', 6, 2147483647, 60),
    enable('ha-mgmt-status',
      'Enable to reserve interfaces to manage individual cluster units.'),
    { ...word('unicast-hb', 'Use unicast heartbeats.'), unimplemented:
      'this build broadcasts the heartbeat on `hbdev`; a unicast heartbeat would '
      + 'need a heartbeat address plan the cluster does not carry yet.' },
  ],
  children: [
    {
      path: ['ha-mgmt-interfaces'],
      kind: 'table',
      keyType: 'integer',
      ordered: false,
      scope: 'global',
      accessGroup: 'sysgrp',
      renderOrder: 31,
      help: 'Reserve interfaces to manage individual cluster units.',
      attributes: [
        { ...word('id', 'Table identifier.'), readOnly: true },
        reference('interface', 'Interface to reserve for HA management.',
          ['system interface']),
      ],
    },
  ],
  onCommit(object, context) {
    const devices = parseHeartbeatDevices(object.effective('hbdev'));
    for (const device of devices) {
      if (!context.device.hasInterface(device.iface)) {
        return `\`${device.iface}\` is not an interface of this unit.`;
      }
    }

    return context.device.applyHa({
      mode: (object.effective('mode')[0] ?? 'standalone') as HaMode,
      groupId: Number.parseInt(object.effective('group-id')[0] ?? '0', 10),
      groupName: object.effective('group-name')[0] ?? '',
      password: object.effective('password')[0] ?? '',
      priority: Number.parseInt(object.effective('priority')[0] ?? '128', 10),
      override: object.effective('override')[0] === 'enable',
      sessionPickup: object.effective('session-pickup')[0] === 'enable',
      pickupConnectionless: object.effective('session-pickup-connectionless')[0] === 'enable',
      pickupDelayed: object.effective('session-pickup-delay')[0] === 'enable',
      syncConfiguration: object.effective('sync-config')[0] !== 'disable',
      heartbeatDevices: devices,
      monitored: [...object.effective('monitor')],
      heartbeatIntervalMs: Number(object.effective('hb-interval')[0] ?? 2) * (object.effective('hb-interval-in-milliseconds')[0] === '10ms' ? 10 : 100),
      lostThreshold:
        Number.parseInt(object.effective('hb-lost-threshold')[0] ?? '6', 10),
      helloHolddownSec: Number(object.effective('hello-holddown')[0] ?? 20),
      uptimeMarginSec: Number(object.effective('ha-uptime-diff-margin')[0] ?? 300),
      failoverHoldSec: Number(object.effective('failover-hold-time')[0] ?? 0),
      overrideWaitSec: Number(object.effective('override-wait-time')[0] ?? 0),
      linkFailedSignal: object.effective('link-failed-signal')[0] === 'enable',
      memoryFailover: object.effective('memory-based-failover')[0] !== 'enable' ? null : {
        thresholdPercent: Number(object.effective('memory-failover-threshold')[0] ?? 0),
        monitorPeriodSec: Number(object.effective('memory-failover-monitor-period')[0] ?? 60),
        sampleRateSec: Number(object.effective('memory-failover-sample-rate')[0] ?? 1),
        flipTimeoutMin: Number(object.effective('memory-failover-flip-timeout')[0] ?? 6),
      },
      pingServerFailover: {
        interfaces: [...object.effective('pingserver-monitor-interface')],
        threshold: Number(object.effective('pingserver-failover-threshold')[0] ?? 0),
        flipTimeoutMin: Number(object.effective('pingserver-flip-timeout')[0] ?? 60),
        resetsSecondary: object.effective('pingserver-secondary-force-reset')[0] !== 'disable',
      },
      gratuitousArps: object.effective('gratuitous-arps')[0] === 'disable' ? 0 : Number.parseInt(object.effective('arps')[0] ?? '5', 10),
      gratuitousArpIntervalSec: Number.parseInt(object.effective('arps-interval')[0] ?? '8', 10),
      routeTimers: {
        ttlSec: Number(object.effective('route-ttl')[0] ?? 10),
        waitSec: Number(object.effective('route-wait')[0] ?? 0),
        holdSec: Number(object.effective('route-hold')[0] ?? 10),
      },
      managementStatus: object.effective('ha-mgmt-status')[0] === 'enable',
      managementInterfaces: object.childEntries('ha-mgmt-interfaces')
        .map(entry => entry.effective('interface')[0] ?? '')
        .filter(name => name.length > 0),
    });
  },
};

function parseHeartbeatDevices(
  values: readonly string[],
): Array<{ iface: string; priority: number }> {
  const devices: Array<{ iface: string; priority: number }> = [];
  for (let index = 0; index < values.length; index++) {
    const parsed = Number.parseInt(values[index], 10);
    if (Number.isFinite(parsed) && devices.length > 0) {
      devices[devices.length - 1].priority = parsed;
      continue;
    }
    devices.push({ iface: values[index], priority: 50 });
  }
  return devices;
}

export const HA_SPECS: readonly FortiTableSpec[] = Object.freeze([SYSTEM_HA]);
