import { ospfRouteCode } from '../../../../../ospf/routeCodes';
import type { OSPFEngine } from '../../../../../ospf/OSPFEngine';
import type { OSPFInterface, OSPFNeighbor } from '../../../../../ospf/types';
import { formatIosElapsed } from '../../../../shells/cisco/iosElapsed';
import { renderOspfDatabase, type OspfDatabaseHeadings, type OspfDatabaseSection } from '../../../../shells/cisco/CiscoOspfDatabaseViews';
import {
  ospfIfStateAbbr, ospfNeighborLine, ospfNeighborRole, ospfNeighborStateColumn, ospfNeighborStateLabel,
} from '../../../../shells/cisco/ciscoOspfNeighborColumns';
import { ospfHelloText, ospfSummaryLines, ospfTrafficLines } from '../../../../shells/cisco/ciscoOspfText';
import { padToWidth } from '../../../../shells/cli/TextTable';
import type { AsaFirewall } from '../AsaFirewall';
import type { AsaOspfProcess } from '../routing/AsaOspfState';
import { asaInterfaceStatus } from './AsaInterfaceViews';
import { asaElapsed } from './asaElapsed';

const NO_ADDRESS = '0.0.0.0';
const DEMAND_CIRCUIT = 0x20;
const DEAD_TIME_WIDTH = 11;
const HEADINGS: OspfDatabaseHeadings = {
  process: (routerId, processId) => `OSPF Router with ID(${routerId}) (Process ID ${processId})`,
  area: (title, areaId) => `${' '.repeat(17)}${title}(Area ${areaId})`,
};

export interface AsaOspfNeighborFilter {
  readonly iface?: string;
  readonly routerId?: string;
}

interface Running {
  readonly process: AsaOspfProcess;
  readonly engine: OSPFEngine;
}

const hexColumn = (value: number): string => `0x${(value >>> 0).toString(16).toUpperCase().padStart(6, ' ')}`;
const hexDigits = (value: number): string => (value >>> 0).toString(16).toUpperCase().padStart(8, '0');
const dottedNumber = (value: number): string => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.');

export class AsaOspfViews {
  constructor(private readonly fw: AsaFirewall) {}

  private running(pid: number | undefined): Running[] {
    return [...this.fw.dynamicRouting().state.ospf.values()].filter((process) => pid === undefined || process.pid === pid).flatMap((process) => {
      const engine = this.fw.getRouting().ospfProcess(process.pid).getEngine();
      return engine === null ? [] : [{ process, engine }];
    });
  }

  private nameOf(port: string): string { return this.fw.getZoneTable().zoneOf(port) ?? port; }

  processes(pid: number | undefined): string {
    return this.running(pid).map(({ process, engine }) => {
      const externals = [...engine.getLSDB().external.values()];
      const types = [...engine.getConfig().areas.values()].map((area) => area.type);
      const nssa = types.filter((type) => type === 'nssa').length;
      const stub = types.filter((type) => type === 'stub' || type === 'totally-stubby').length;
      return [
        ` Routing Process "ospf ${process.pid}" with ID ${engine.getRouterId()} and Domain ID ${dottedNumber(process.pid)}`,
        ' Supports only single TOS(TOS0) routes',
        ' Supports opaque LSA',
        ` SPF schedule delay ${engine.getThrottleSPFConfig().initial / 1000} secs, Hold time between two SPFs ${engine.getThrottleSPFConfig().hold / 1000} secs`,
        ` Minimum LSA interval ${engine.getLsaPacing().throttle.hold / 1000} secs. Minimum LSA arrival ${engine.getLsaPacing().arrivalMs / 1000} secs`,
        ` Number of external LSA ${externals.length}. Checksum Sum ${hexColumn(externals.reduce((sum, lsa) => sum + lsa.checksum, 0))}`,
        ` Number of opaque AS LSA 0. Checksum Sum ${hexColumn(0)}`,
        ` Number of DCbitless external and opaque AS LSA ${externals.filter((lsa) => (lsa.options & DEMAND_CIRCUIT) === 0).length}`,
        ' Number of DoNotAge external and opaque AS LSA 0',
        ` Number of areas in this router is ${types.length}. ${types.length - stub - nssa} normal ${stub} stub ${nssa} nssa`,
        ' External flood list length 0',
      ].join('\n');
    }).join('\n\n');
  }

  neighbors(pid: number | undefined): string {
    const rows = this.running(pid).flatMap(({ engine }) => engine.getNeighbors().flatMap((neighbor) => {
      const iface = engine.getInterface(neighbor.iface);
      if (iface === undefined || iface.state === 'Down') return [];
      const role = ospfNeighborRole(iface.networkType, neighbor.ipAddress === iface.dr, neighbor.ipAddress === iface.bdr);
      return [ospfNeighborLine(neighbor.routerId, neighbor.priority, ospfNeighborStateColumn(neighbor.state, role),
        asaElapsed(deathDueMs(engine, iface, neighbor)), neighbor.ipAddress, this.nameOf(neighbor.iface), DEAD_TIME_WIDTH)];
    }));
    return rows.length === 0 ? '' : ['Neighbor ID     Pri   State           Dead Time   Address         Interface', ...rows].join('\n');
  }

  neighborDetails(pid: number | undefined, filter: AsaOspfNeighborFilter): string {
    return this.running(pid).flatMap(({ engine }) => engine.getNeighbors()
      .filter((neighbor) => (filter.iface === undefined || neighbor.iface === filter.iface) && (filter.routerId === undefined || neighbor.routerId === filter.routerId))
      .flatMap((neighbor) => {
        const iface = engine.getInterface(neighbor.iface);
        if (iface === undefined) return [];
        const resent = engine.lsuRetransmissionOf(neighbor);
        return [[
          ` Neighbor ${neighbor.routerId}, interface address ${neighbor.ipAddress}`,
          `    In the area ${iface.areaId} via interface ${this.nameOf(neighbor.iface)}`,
          `    Neighbor priority is ${neighbor.priority}, State is ${ospfNeighborStateLabel(neighbor.state)}, ${neighbor.stateChanges ?? 0} state changes`,
          `    DR is ${iface.dr} BDR is ${iface.bdr}`,
          `    Options is 0x${neighbor.options.toString(16)}`,
          `    Dead timer due in ${formatIosElapsed(deathDueMs(engine, iface, neighbor))}`,
          ...(neighbor.fullSince === undefined ? [] : [`    Neighbor is up for ${formatIosElapsed(engine.now() - neighbor.fullSince)}`]),
          `  Index 1/1, retransmission queue length ${resent.queue.length}, number of retransmission ${resent.packets}`,
          '    First 0x0(0)/0x0(0) Next 0x0(0)/0x0(0)',
          `    Last retransmission scan length is ${resent.lastLength}, maximum is ${resent.maxLength}`,
          '    Last retransmission scan time is 0 msec, maximum is 0 msec',
        ].join('\n')];
      })).join('\n');
  }

  interfaces(pid: number | undefined, only?: string): string {
    return this.running(pid).flatMap(({ process, engine }) => [...engine.getInterfaces()]
      .filter(([port]) => only === undefined || port === only)
      .map(([port, iface]) => [
        this.statusLine(port),
        `  Internet Address ${iface.ipAddress} mask ${iface.mask}, Area ${iface.areaId} `,
        `  Process ID ${process.pid}, Router ID ${engine.getRouterId()}, Network Type ${iface.networkType.toUpperCase()}, Cost: ${iface.cost}`,
        `  Transmit Delay is ${iface.transmitDelay} sec, State ${ospfInterfaceState(iface)}, Priority ${iface.priority}`,
        ...this.electionLines(engine, iface),
        `  Timer intervals configured, Hello ${ospfHelloText(iface, engine.helloPeriodMs(iface))}, Dead ${iface.deadInterval}, Wait ${iface.deadInterval}, Retransmit ${iface.retransmitInterval}`,
        ...(iface.passive || iface.state === 'Down' ? [] : [`    Hello due in ${asaElapsed(engine.helloDueInMs(iface))}`]),
        '  Index 1/1, flood queue length 0',
        '  Next 0x00000000(0)/0x00000000(0)',
        '  Last flood scan length is 0, maximum is 0',
        '  Last flood scan time is 0 msec, maximum is 0 msec',
        `  Neighbor Count is ${iface.neighbors.size}, Adjacent neighbor count is ${adjacent(iface)}`,
        '  Suppress hello for 0 neighbor(s)',
      ].join('\n'))).join('\n');
  }

  private statusLine(port: string): string {
    const { status, protocol } = asaInterfaceStatus(this.fw, port);
    return `${this.nameOf(port)} is ${status}, line protocol is ${protocol}`;
  }

  private electionLines(engine: OSPFEngine, iface: OSPFInterface): string[] {
    if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') return [];
    const elected = (role: string, address: string): string => {
      const routerId = address === iface.ipAddress ? engine.getRouterId() : [...iface.neighbors.values()].find((neighbor) => neighbor.ipAddress === address)?.routerId;
      return address === NO_ADDRESS || routerId === undefined
        ? `  No ${role.toLowerCase()} on this network` : `  ${role} (ID) ${routerId}, Interface address ${address}`;
    };
    return [elected('Designated router', iface.dr), elected('Backup designated router', iface.bdr)];
  }

  interfacesBrief(pid: number | undefined): string {
    const rows = this.running(pid).flatMap(({ process, engine }) => [...engine.getInterfaces()].map(([port, iface]) =>
      `${padToWidth(this.nameOf(port), 13)}${padToWidth(String(process.pid), 6)}${padToWidth(iface.areaId, 16)}`
      + `${`${iface.ipAddress}/${iface.mask}`}${' '.repeat(4)}${padToWidth(String(iface.cost), 6)}${ospfIfStateAbbr(iface.state).padStart(3)} ${iface.neighbors.size}/${adjacent(iface)}`));
    return ['Interface    PID   Area            IP Address/Mask    Cost  State Nbrs F/C', ...rows].join('\n');
  }

  database(pid: number | undefined, area: string | undefined, section: string | undefined, words: readonly string[]): string {
    return this.running(pid).map(({ engine }) => renderOspfDatabase(engine, (section as OspfDatabaseSection | undefined) ?? null, words, HEADINGS, area)).join('\n');
  }

  virtualLinks(): string {
    return this.running(undefined).flatMap(({ engine }) => [...engine.getVirtualLinks().values()].map((link) => {
      const { iface } = link;
      const neighbor = iface.neighbors.get(link.peerRouterId);
      const path = engine.virtualLinkEgress(link.peerRouterId);
      return [
        `Virtual Link to router ${link.peerRouterId} is ${neighbor?.state === 'Full' ? 'up' : 'down'}`,
        `Transit area ${link.transitAreaId}${path === null ? '' : `, via interface ${this.nameOf(path)}`}, Cost of using ${iface.cost}`,
        `Transmit Delay is ${iface.transmitDelay} sec, State ${path === null ? 'DOWN' : ospfInterfaceState(iface)}`,
        `Timer intervals configured, Hello ${iface.helloInterval}, Dead ${iface.deadInterval}, Wait ${iface.deadInterval}, Retransmit ${iface.retransmitInterval}`,
        ...(path === null ? [] : [`Hello due in ${asaElapsed(engine.helloDueInMs(iface))}`]),
        ...(neighbor === undefined ? [] : [`Adjacency State ${ospfNeighborStateLabel(neighbor.state)}`]),
      ].join('\n');
    })).join('\n');
  }

  summaryAddresses(pid: number | undefined): string {
    return this.running(pid).map(({ process }) => [
      `OSPF Process ${process.pid}, Summary-address`,
      ...ospfSummaryLines(this.fw.getRouting().ospfProcess(process.pid).externalSummaries()),
    ].join('\n')).join('\n');
  }

  traffic(pid: number | undefined): string {
    return this.running(pid).map(({ process, engine }) => [`OSPF statistics (Process ID ${process.pid}):`, ...ospfTrafficLines(engine.getPacketStats())].join('\n')).join('\n');
  }

  pending(routerId: string, port: string, kind: 'request' | 'retransmission'): string {
    return this.running(undefined).flatMap(({ process, engine }) => {
      const neighbor = engine.getInterface(port)?.neighbors.get(routerId);
      if (neighbor === undefined) return [];
      const resent = engine.lsuRetransmissionOf(neighbor);
      const lsas = kind === 'request' ? neighbor.lsRequestList : resent.queue;
      return [[
        `          OSPF Router with ID (${engine.getRouterId()}) (Process ID ${process.pid})`, '',
        `  Neighbor ${routerId}, interface ${this.nameOf(port)} address ${neighbor.ipAddress}`,
        ...(kind === 'request' ? [] : [`  Link state retransmission due in ${resent.dueInMs ?? 0} msec, Queue length ${resent.queue.length}`]),
        '  Type   LS ID          ADV RTR        Seq NO       Age   Checksum',
        ...lsas.map((lsa) => `  ${padToWidth(String(lsa.lsType).padStart(4), 7)}${padToWidth(lsa.linkStateId, 15)}${padToWidth(lsa.advertisingRouter, 15)}`
          + `${padToWidth(`0x${hexDigits(lsa.lsSequenceNumber)}`, 13)}${padToWidth(String(lsa.lsAge), 6)}0x${lsa.checksum.toString(16).toUpperCase()}`),
      ].join('\n')];
    }).join('\n');
  }

  borderRouters(): string {
    return this.running(undefined).map(({ process, engine }) => [
      '', ` OSPF Process ${process.pid} internal Routing Table`, '', ' Codes: i - Intra-area route, I - Inter-area route', '',
      ...engine.borderRouters().map((border) => ` ${border.intraArea ? 'i' : 'I'} ${border.routerId} [${border.cost}] via ${border.nextHop}, ${this.nameOf(border.iface)}, `
        + `${[...(border.abr ? ['ABR'] : []), ...(border.asbr ? ['ASBR'] : [])].join('/')}, Area ${border.areaId}, SPF ${engine.getSpfRunCount()}`),
    ].join('\n')).join('\n');
  }
}

const adjacent = (iface: OSPFInterface): number => [...iface.neighbors.values()].filter((neighbor) => neighbor.state === 'Full').length;

const deathDueMs = (engine: OSPFEngine, iface: OSPFInterface, neighbor: OSPFNeighbor): number =>
  Math.max(0, neighbor.lastHelloReceived + iface.deadInterval * 1000 - engine.now());

function ospfInterfaceState(iface: OSPFInterface): string {
  if (iface.state === 'Backup') return 'BDR';
  return iface.state === 'PointToPoint' ? 'POINT_TO_POINT' : iface.state.toUpperCase();
}

export function asaOspfRouteCode(routeType: string | undefined, isDefault: boolean): string {
  return ospfRouteCode(routeType, isDefault).trimEnd();
}
