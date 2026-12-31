import type { EIGRPEngine } from '../../../../../eigrp/EIGRPEngine';
import type { AsaEigrpTopologySelection } from '@/cli/vendors/asa/asaEigrpFamily';
import { SubnetMask } from '@/network/core/types';
import { formatIosElapsed } from '../../../../shells/cisco/iosElapsed';
import type { AsaEigrpProcess } from '../routing/AsaEigrpState';
import { eigrpNeighborRows, eigrpTopologyLines, eigrpTrafficLines } from '../../../../shells/cisco/CiscoEigrpShow';
import { padToWidth } from '../../../../shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { asaElapsed } from './asaElapsed';

const NEIGHBOR_HEADINGS = [
  'Address                 Interface              Holdtime Uptime         Q        Seq     SRTT   RTO',
  '                                               (secs)   (h:m:s)        Count    Num     (ms)   (ms)',
];
const NEIGHBOR_WIDTHS = [24, 23, 9, 15, 9, 8, 7, 0];

const DETAIL_HEADINGS = [
  'H   Address                 Interface              Hold Uptime    SRTT   RTO    Q   Seq Tye',
  '                                                   (sec)          (ms)          Cnt Num',
];
const DETAIL_WIDTHS = [4, 24, 23, 5, 10, 7, 7, 4, 4, 0];
const EIGRP_RELEASE = '4.0/3.0';
const EXTERNAL_NAMES: Readonly<Record<string, string>> = { connected: 'Connected', static: 'Static', rip: 'RIP', ospf: 'OSPF', bgp: 'BGP' };

const INTERFACE_HEADINGS = [
  '                        Xmit Queue   Mean   Pacing Time   Multicast    Pending',
  'Interface        Peers  Un/Reliable  SRTT   Un/Reliable   Flow Timer   Routes',
];

const TOPOLOGY_CODES = ['Codes: P - Passive, A - Active, U - Update, Q - Query, R - Reply,', '       r - Reply status'];
const TOPOLOGY_INDENT = ' '.repeat(10);

export class AsaEigrpViews {
  constructor(private readonly fw: AsaFirewall) {}

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  private render(view: (engine: EIGRPEngine) => readonly string[]): string {
    const engine = this.fw.getRouting().getEigrp().getEngine();
    return engine === null ? '' : view(engine).join('\n');
  }

  neighbors(only: string | undefined): string {
    return this.render((engine) => [
      `EIGRP-IPv4 Neighbors for process ${engine.asn}`,
      ...NEIGHBOR_HEADINGS,
      ...eigrpNeighborRows(engine).filter((row) => only === undefined || row.iface === only).map((row) => [
        row.address, this.nameOf(row.iface), row.hold, asaElapsed(row.uptimeSec * 1000), 0, row.seq, row.srtt, row.rto,
      ].map((cell, at) => padToWidth(String(cell), NEIGHBOR_WIDTHS[at])).join('').trimEnd()),
    ]);
  }

  neighborDetails(only: string | undefined): string {
    return this.render((engine) => [
      `EIGRP-IPv4 neighbors for process ${engine.asn}`,
      ...DETAIL_HEADINGS,
      ...eigrpNeighborRows(engine).filter((row) => only === undefined || row.iface === only).flatMap((row) => [
        [row.h, row.address, this.nameOf(row.iface), padToWidth(String(row.hold), 2, 'right'), formatIosElapsed(row.uptimeSec * 1000), padToWidth(String(row.srtt), 4, 'right'), padToWidth(String(row.rto), 6, 'right'), 0, row.seq,
          engine.getNeighborStub(row.address) === undefined ? '' : 'S'].map((cell, at) => padToWidth(String(cell), DETAIL_WIDTHS[at])).join('').trimEnd(),
        `    Version ${EIGRP_RELEASE}, Retrans: 0, Retries: 0`,
      ]),
    ]);
  }

  staticNeighbors(process: AsaEigrpProcess, only: string | undefined): string {
    return [
      `EIGRP-IPv4 neighbors for process ${process.asn}`, 'Static Address                 Interface',
      ...process.neighbors.filter(({ nameif }) => only === undefined || nameif === only).map(({ address, nameif }) => `${padToWidth(address, 31)}${nameif}`),
    ].join('\n');
  }

  traffic(): string { return this.render((engine) => [`EIGRP-IPv4 Traffic Statistics for AS ${engine.asn}`, ...eigrpTrafficLines(engine)]); }

  topologyEntry(network: string, mask: string): string {
    return this.render((engine) => {
      const paths = engine.pathsTo(network, new SubnetMask(mask).toCIDR());
      if (paths.length === 0) return [`EIGRP-IPv4 (AS ${engine.asn}): Topology Default-IP-Routing-Table(0) entry for ${network} ${mask} not found`];
      const feasible = paths[0].metric;
      return [
        `EIGRP-IPv4 (AS ${engine.asn}): Topology Default-IP-Routing-Table(0) entry for ${network} ${mask}`,
        ` State is Passive, Query origin flag is 1, ${paths.filter((path) => path.metric === feasible).length} Successor(s), FD is ${feasible}`,
        ' Routing Descriptor Blocks:',
        ...paths.flatMap((path) => [
          ` ${path.nextHop ?? '0.0.0.0'} (${this.nameOf(path.iface)}), from ${path.nextHop ?? 'Connected'}, Send flag is 0x0`,
          `  Composite metric is (${path.metric}/${path.reported}), Route is ${path.external ? 'External' : 'Internal'}`,
          '  Vector metric:', `   Minimum bandwidth is ${path.bandwidthKbps} Kbit`, `   Total delay is ${path.delayUsec} microseconds`,
          '   Reliability is 255/255', '   Load is 1/255', '   Minimum MTU is 1500', `   Hop count is ${path.hopCount}`,
          ...(path.external && path.originRouter !== undefined ? [
            '  External data:', `   Originating router is ${path.originRouter}`, '   AS number of route is 0',
            `   External protocol is ${EXTERNAL_NAMES[path.externalProtocol ?? ''] ?? path.externalProtocol}, external metric is 0`, '   Administrator tag is 0 (0x00000000)',
          ] : []),
        ]),
      ];
    });
  }

  interfaces(only: string | undefined): string {
    return this.render((engine) => [
      `EIGRP-IPv4 interfaces for process ${engine.asn}`,
      ...INTERFACE_HEADINGS,
      ...engine.getInterfaceStates().filter((state) => only === undefined || state.iface === only).map((state) => [
        padToWidth(this.nameOf(state.iface), 17), padToWidth(String(state.peers), 3, 'right'), padToWidth('0/0', 11, 'right'),
        padToWidth('0', 10, 'right'), padToWidth('0/1', 11, 'right'), padToWidth('0', 14, 'right'), padToWidth('0', 11, 'right'),
      ].join('')),
    ]);
  }

  topology(selection: AsaEigrpTopologySelection): string {
    return this.render((engine) => [
      `EIGRP-IPv4 Topology Table for AS(${engine.asn})/ID(${engine.effectiveRouterId()})`,
      ...TOPOLOGY_CODES,
      ...(selection === 'active' || selection === 'pending' ? [] : eigrpTopologyLines(engine, {
        allLinks: selection === 'all-links', indent: TOPOLOGY_INDENT,
        prefix: (network, mask) => `${network} ${mask}`, nameOf: (port) => this.nameOf(port),
      })),
    ]);
  }
}
