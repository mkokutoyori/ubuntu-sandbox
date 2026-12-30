import type {
  Ospf6InterfaceFacts, Ospf6NeighborFacts, Ospf6RouteFacts, Ospf6StatusFacts, Ospf6TopologyRow, OspfStatusAreaFacts,
} from '../../../routing/DynamicRoutingTypes';
import { isBackboneAreaId } from '../../../../../ospf/types';
import { neighborDeadTime, uptimeClock } from './getViews';

const ROUTE_LINE_WIDTH = 55;
const LSA_MIN_INTERVAL_SEC = 5;
const LSA_MIN_ARRIVAL_SEC = 1;
const OPTION_BITS: ReadonlyArray<readonly [number, string]> = [
  [0x20, 'DC'], [0x10, 'R'], [0x08, 'N'], [0x04, 'MC'], [0x02, 'E'], [0x01, 'V6'],
];
const ROUTE_CODES: Readonly<Record<Ospf6RouteFacts['kind'], string>> = {
  connected: 'C', discard: 'D', 'intra-area': 'O', 'inter-area': 'IA', 'external-type1': 'E1', 'external-type2': 'E2',
  'nssa-external-type1': 'N1', 'nssa-external-type2': 'N2',
};

const processLine = (vdom: string): string => `OSPFv3 Process (${vdom})`;
const checksum = (sum: number): string => `0x${(sum >>> 0).toString(16).toUpperCase().padStart(4, '0')}`;
const plural = (count: number, unit: string): string => `${count} ${unit}${count === 1 ? '' : 's'}`;

function processUptime(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? plural(minutes, 'minute') : `${plural(hours, 'hour')} ${plural(minutes % 60, 'minute')}`;
}

function areaLines(area: OspfStatusAreaFacts): string[] {
  const title = isBackboneAreaId(area.areaId) ? 'BACKBONE(0)' : area.areaId;
  return [
    `    Area ${title}${area.activeInterfaceCount === 0 ? ' (Inactive)' : ''}`,
    `        Number of interfaces in this area is ${area.activeInterfaceCount}(${area.interfaceCount})`,
    `        SPF algorithm executed ${area.spfRuns} times`,
    `        Number of LSA ${area.lsaCount}.  Checksum Sum ${checksum(area.lsaChecksumSum)}`,
    '        Number of Unknown LSA 0',
  ];
}

export function renderOspf6Status(facts: Ospf6StatusFacts, vdom: string): string {
  return [
    ` Routing Process "OSPFv3 (${vdom})" with ID ${facts.routerId}`,
    ` Process uptime is ${processUptime(facts.uptimeMs)}`,
    ...(facts.isAbr ? [' This router is an ABR'] : []),
    ...(facts.isAsbr ? [' This router is an ASBR (injecting external routing information)'] : []),
    ` SPF schedule delay ${facts.spfDelaySec} secs, Hold time between SPFs ${facts.spfHoldSec} secs`,
    ` Minimum LSA interval ${LSA_MIN_INTERVAL_SEC} secs, Minimum LSA arrival ${LSA_MIN_ARRIVAL_SEC} secs`,
    ' Number of incomming current DD exchange neighbors 0/5',
    ' Number of outgoing current DD exchange neighbors 0/5',
    ` Number of external LSA ${facts.externalLsaCount}. Checksum Sum ${checksum(facts.externalLsaChecksumSum)}`,
    ' Number of AS-Scoped Unknown LSA 0',
    ` Number of LSA originated ${facts.lsaOriginated}`,
    ` Number of LSA received ${facts.lsaReceived}`,
    ` Number of areas in this router is ${facts.areas.length}`,
    ...facts.areas.flatMap(areaLines),
  ].join('\n');
}

export function renderOspf6Neighbors(neighbors: readonly Ospf6NeighborFacts[], vdom: string): string {
  return [
    processLine(vdom),
    'Neighbor ID     Pri   State           Dead Time   Interface  Instance ID',
    ...neighbors.map((entry) => `${entry.routerId.padEnd(16)}${String(entry.priority).padStart(3)}   `
      + `${`${entry.state}/${entry.role}`.padEnd(16)}${neighborDeadTime(entry).padEnd(12)}${entry.iface.padEnd(10)} ${entry.instanceId}`),
  ].join('\n');
}

export function renderOspf6NeighborDetail(neighbors: readonly Ospf6NeighborFacts[], vdom: string): string {
  return [processLine(vdom), ...neighbors.flatMap((entry) => [
    ` Neighbor ${entry.routerId}, interface address ${entry.address}`,
    `    In the area ${entry.areaId} via interface ${entry.iface}`,
    `    DR is ${entry.designatedRouter} BDR is ${entry.backupDesignatedRouter}`,
    `    Options is 0x${entry.options.toString(16).padStart(6, '0')} (${OPTION_BITS.map(([bit, name]) => ((entry.options & bit) === 0 ? '-' : name)).join('|')})`,
    `    Dead timer due in ${uptimeClock(entry.deadInMs / 1000)}`,
    `    Database Summary List ${entry.summaryCount}`,
    `    Link State Request List ${entry.requestCount}`,
    `    Link State Retransmission List ${entry.retransmissionCount}`,
  ])].join('\n');
}

function designationLines(facts: Ospf6InterfaceFacts): string[] {
  if (facts.networkType !== 'BROADCAST' && facts.networkType !== 'NBMA') return [];
  const { designated, backup } = facts;
  return [
    ...(designated ? [`    Designated Router (ID) ${designated.routerId}`, `      Interface Address ${designated.address}`]
      : ['    No designated router on this link']),
    ...(backup ? [`    Backup Designated Router (ID) ${backup.routerId}`, `      Interface Address ${backup.address}`]
      : ['    No backup designated router on this link']),
  ];
}

export function renderOspf6Interfaces(interfaces: readonly Ospf6InterfaceFacts[], vdom: string): string {
  return interfaces.flatMap((facts) => {
    const state = facts.up ? 'up' : 'down';
    return [
      `${facts.name} is ${state}, line protocol is ${state}`,
      `  Interface ID ${facts.interfaceId}`,
      '  IPv6 Prefixes',
      ...facts.prefixes.map((entry) => `    ${entry.address}/${entry.prefixLength}${entry.linkLocal ? ' (Link-Local Address)' : ''}`),
      `  OSPFv3 Process (${vdom}), Area ${facts.areaId}, Instance ID ${facts.instanceId}`,
      `    Router ID ${facts.routerId}, Network Type ${facts.networkType}, Cost: ${facts.cost}`,
      `    Transmit Delay is ${facts.transmitDelay} sec, State ${facts.state}, Priority ${facts.priority}`,
      ...designationLines(facts),
      `    Timer interval configured, Hello ${facts.helloInterval}, Dead ${facts.deadInterval}, Wait ${facts.deadInterval}, Retransmit ${facts.retransmitInterval}`,
      facts.helloDueMs === undefined ? '      No Hellos (Passive interface)' : `      Hello due in ${uptimeClock(facts.helloDueMs / 1000)}`,
      `    Neighbor Count is ${facts.neighbourCount}, Adjacent neighbor count is ${facts.adjacentCount}`,
    ];
  }).join('\n');
}

export function renderOspf6Topology(
  areas: readonly { readonly areaId: string; readonly rows: readonly Ospf6TopologyRow[] }[], vdom: string,
): string {
  return [processLine(vdom), ...areas.flatMap(({ areaId, rows }) => [
    `OSPFv3 paths to Area (${areaId}) routers`,
    'Router ID        Bits  Metric     Next-Hop             Interface',
    ...rows.map((row) => `${row.routerId.padEnd(19)}${row.bits.padEnd(4)}`
      + (row.metric === undefined ? '--' : `${String(row.metric).padEnd(11)}${(row.nextHop ?? '').padEnd(21)}${row.iface ?? ''}`)),
  ])].join('\n');
}

export function renderOspf6Routes(routes: readonly Ospf6RouteFacts[], vdom: string): string {
  return [
    processLine(vdom),
    'Codes: C - connected, D - Discard, O - OSPF, IA - OSPF inter area',
    '       E1 - OSPF external type 1, E2 - OSPF external type 2',
    '   Destination                                   Metric',
    '     Next-hop',
    ...routes.flatMap((route) => {
      const head = `${ROUTE_CODES[route.kind].padEnd(3)}${route.prefix}`;
      const metric = route.externalMetric === undefined ? String(route.metric) : `${route.metric}/${route.externalMetric}`;
      const area = route.kind.includes('external') ? '' : `, Area ${route.areaId}`;
      return [
        `${head}${metric.padStart(Math.max(metric.length + 1, ROUTE_LINE_WIDTH - head.length))}`,
        ...route.hops.map((hop) => (hop.nextHop === ''
          ? `     directly connected, ${hop.iface}${area}` : `     via ${hop.nextHop}, ${hop.iface}${area}`)),
      ];
    }),
  ].join('\n');
}
