import type { EIGRPEngine } from '../../../../../eigrp/EIGRPEngine';
import type { AsaEigrpTopologySelection } from '@/cli/vendors/asa/asaEigrpFamily';
import { eigrpNeighborRows, eigrpTopologyLines } from '../../../../shells/cisco/CiscoEigrpShow';
import { padToWidth } from '../../../../shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import { asaElapsed } from './asaElapsed';

const NEIGHBOR_HEADINGS = [
  'Address                 Interface              Holdtime Uptime         Q        Seq     SRTT   RTO',
  '                                               (secs)   (h:m:s)        Count    Num     (ms)   (ms)',
];
const NEIGHBOR_WIDTHS = [24, 23, 9, 15, 9, 8, 7, 0];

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
