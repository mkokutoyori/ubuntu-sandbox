import { ospfv3RestartLines } from './ciscoOspfNonStopForwarding';
import type { Ospfv3Redistribution } from '../../router/RouterOSPFIntegration';
import type { Router } from '../../Router';
import type { OSPFv3Engine } from '@/network/ospf/OSPFv3Engine';
import type {
  LSA, OSPFNeighbor, OSPFv3ExternalLSA, OSPFv3InterAreaPrefixLSA, OSPFv3InterAreaRouterLSA, OSPFv3Interface, OSPFv3IntraAreaPrefixLSA,
  OSPFv3NetworkLSA, OSPFv3RouterLSA,
} from '@/network/ospf/types';
import { isBackboneAreaId } from '@/network/ospf/types';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { formatIosElapsed } from './iosElapsed';
import { defaultInformationLine } from './CiscoShowCommands';
import { countdownToDeath, ospfIfaceOperUp, ospfIfaceStatusLine } from './CiscoOspfCommands';
import { ospfNeighborLine, ospfNeighborRole, ospfNeighborStateColumn, ospfNeighborStateLabel } from './ciscoOspfNeighborColumns';

const NOT_CONFIGURED = '% OSPFv3 is not configured';
const SECTION_INDENT = ' '.repeat(16);
const ROUTER_BITS: ReadonlyArray<readonly [number, string]> = [[0x04, 'V'], [0x02, 'E'], [0x01, 'B']];
const OPTION_NAMES: ReadonlyArray<readonly [number, string]> = [[0x01, 'V6-Bit'], [0x02, 'E-Bit'], [0x08, 'N-Bit'], [0x10, 'R-Bit']];
const NETWORK_TYPE_LABELS: Readonly<Record<string, string>> = {
  broadcast: 'BROADCAST', nbma: 'NON_BROADCAST', 'point-to-point': 'POINT_TO_POINT', 'point-to-multipoint': 'POINT_TO_MULTIPOINT',
  loopback: 'LOOPBACK',
};
const INTERFACE_STATE_LABELS: Readonly<Record<string, string>> = {
  DR: 'DR', Backup: 'BDR', DROther: 'DROTHER', Waiting: 'WAITING', PointToPoint: 'POINT_TO_POINT', Down: 'DOWN', Loopback: 'LOOPBACK',
};

export interface Ospfv3Viewed {
  readonly engine: OSPFv3Engine;
  readonly redistributed: readonly string[];
  readonly bfd: boolean;
  nameOf(iface: string): string;
  isUp(iface: string): boolean;
  statusLine(iface: string): string;
  authenticationLine(iface: string): string | undefined;
}

function viewOf(router: Router): Ospfv3Viewed | null {
  const engine = router._getOSPFv3EngineInternal();
  if (!engine) return null;
  const { v3 } = router._getOSPFExtraConfig();
  return {
    engine, bfd: Boolean(v3.bfdAllInterfaces),
    redistributed: [...(v3.redistributeConnected ? ['connected'] : []), ...(v3.redistributeStatic ? ['static'] : [])],
    nameOf: (iface) => iface, isUp: (iface) => ospfIfaceOperUp(router, iface), statusLine: (iface) => ospfIfaceStatusLine(router, iface),
    authenticationLine: (iface) => {
      const association = v3.interfaces.get(iface)?.authentication;
      return association ? `  ${association.algorithm === 'md5' ? 'MD5' : 'SHA-1'} authentication SPI ${association.spi}` : undefined;
    },
  };
}

type LsaRow = (lsa: LSA) => string;
interface DatabaseSection { readonly lsType: number; readonly title: string; readonly columns: string; readonly row: LsaRow }

function iosAddress(address: string): string {
  return address.toUpperCase();
}

function hex(value: number, digits: number): string {
  return `0x${(value >>> 0).toString(16).toUpperCase().padStart(digits, '0')}`;
}

function processHeader(engine: OSPFv3Engine): string {
  return `            OSPFv3 Router with ID (${engine.getRouterId()}) (Process ID ${engine.getProcessId()})`;
}

function routerBits(flags: number): string {
  const names = ROUTER_BITS.filter(([bit]) => (flags & bit) !== 0).map(([, name]) => name);
  return names.length === 0 ? 'None' : names.join(' ');
}

function databaseSections({ engine, nameOf }: Ospfv3Viewed): readonly DatabaseSection[] {
  const prefixRow: LsaRow = (lsa) => {
    const { prefix, prefixLen } = lsa as OSPFv3InterAreaPrefixLSA;
    return `${iosAddress(prefix)}/${prefixLen}`;
  };
  return [
    {
      lsType: 0x2001, title: 'Router Link States', columns: 'Fragment ID  Link count  Bits',
      row: (lsa) => `${padToWidth(lsa.linkStateId, 13)}${padToWidth(String((lsa as OSPFv3RouterLSA).links.length), 12)}${routerBits((lsa as OSPFv3RouterLSA).flags)}`,
    },
    {
      lsType: 0x2002, title: 'Net Link States', columns: 'Link ID    Rtr count',
      row: (lsa) => `${padToWidth(lsa.linkStateId, 11)}${(lsa as OSPFv3NetworkLSA).attachedRouters.length}`,
    },
    { lsType: 0x2003, title: 'Inter Area Prefix Link States', columns: 'Prefix', row: prefixRow },
    {
      lsType: 0x2004, title: 'Inter Area Router Link States', columns: 'Link ID    Dest RtrID',
      row: (lsa) => `${padToWidth(lsa.linkStateId, 11)}${(lsa as OSPFv3InterAreaRouterLSA).destinationRouterId}`,
    },
    { lsType: 0x2007, title: 'Type-7 AS External Link States', columns: 'Prefix', row: prefixRow },
    {
      lsType: 0x0008, title: 'Link (Type-8) Link States', columns: 'Link ID    Interface',
      row: (lsa) => `${padToWidth(lsa.linkStateId, 11)}${nameOf(engine.linkCarrying(lsa) ?? '')}`,
    },
    {
      lsType: 0x2009, title: 'Intra Area Prefix Link States', columns: 'Link ID    Ref-lstype  Ref-LSID',
      row: (lsa) => {
        const { referencedLSType, referencedLSId } = lsa as OSPFv3IntraAreaPrefixLSA;
        return `${padToWidth(lsa.linkStateId, 11)}${padToWidth(hex(referencedLSType, 4), 12)}${referencedLSId}`;
      },
    },
  ];
}

function lsaRow(lsa: LSA, tail: string): string {
  return ` ${padToWidth(lsa.advertisingRouter, 16)}${padToWidth(String(lsa.lsAge), 12)}${padToWidth(hex(lsa.lsSequenceNumber, 8), 12)}${tail}`;
}

function sectionLines(title: string, columns: string, lsas: readonly LSA[], row: LsaRow): string[] {
  if (lsas.length === 0) return [];
  return [
    `${SECTION_INDENT}${title}`, '',
    `ADV Router       Age         Seq#        ${columns}`,
    ...lsas.map((lsa) => lsaRow(lsa, row(lsa))), '',
  ];
}

const viewed = (router: Router, show: (view: Ospfv3Viewed) => string): string => {
  const view = viewOf(router);
  return view === null ? NOT_CONFIGURED : show(view);
};

export const showIpv6OspfDatabase = (router: Router, selector?: string): string => viewed(router, (view) => ospfv3Database(view, selector));

export function ospfv3Database(view: Ospfv3Viewed, selector?: string): string {
  const { engine } = view;
  if (selector === 'external') return externalDatabase(engine);
  const lines = [processHeader(engine), ''];
  const { areas, external } = engine.getLSDB();
  for (const [areaId, areaDB] of areas) {
    const inArea = [...areaDB.values(), ...engine.linkLSAsInArea(areaId)];
    for (const { lsType, title, columns, row } of databaseSections(view)) {
      lines.push(...sectionLines(`${title} (Area ${areaId})`, columns, inArea.filter((lsa) => lsa.lsType === lsType), row));
    }
  }
  const prefix: LsaRow = (lsa) => {
    const { prefix: network, prefixLen } = lsa as unknown as OSPFv3ExternalLSA;
    return `${iosAddress(network)}/${prefixLen}`;
  };
  lines.push(...sectionLines('Type-5 AS External Link States', 'Prefix', [...external.values()], prefix));
  return lines.join('\n');
}

function externalDatabase(engine: OSPFv3Engine): string {
  const lines = [processHeader(engine), '', `${SECTION_INDENT}Type-5 AS External Link States`, ''];
  for (const lsa of engine.getLSDB().external.values() as unknown as Iterable<OSPFv3ExternalLSA>) {
    lines.push(
      `  LS age: ${lsa.lsAge}`,
      '  LS Type: AS External Link',
      `  Link State ID: ${lsa.linkStateId}`,
      `  Advertising Router: ${lsa.advertisingRouter}`,
      `  LS Seq Number: ${hex(lsa.lsSequenceNumber, 8).slice(2)}`,
      `  Checksum: ${hex(lsa.checksum, 1)}`,
      `  Length: ${lsa.length}`,
      `  Prefix Address: ${iosAddress(lsa.prefix)}`,
      `  Prefix Length: ${lsa.prefixLen}, Options: None`,
      `  Metric Type: ${lsa.metricType} (${lsa.metricType === 2 ? 'Larger than any link state path' : 'Comparable directly to link state metric'})`,
      `  Metric: ${lsa.metric} `,
      ...(lsa.externalRouteTag ? [`  External Route Tag: ${lsa.externalRouteTag}`] : []),
      '',
    );
  }
  return lines.join('\n');
}

function areaLabel(areaId: string): string {
  return isBackboneAreaId(areaId) ? 'Area BACKBONE(0)' : `Area ${areaId}`;
}

function checksumSum(lsas: Iterable<LSA>): string {
  let sum = 0;
  for (const lsa of lsas) sum += lsa.checksum;
  return hex(sum, 6);
}

export const showIpv6Ospf = (router: Router, processId?: number): string => viewed(router, (view) => ospfv3Process(view, processId));

export function ospfv3Process({ engine, redistributed: sources }: Ospfv3Viewed, processId?: number): string {
  const config = engine.getConfig();
  const areas = [...config.areas.values()];
  const count = (types: readonly string[]) => areas.filter((area) => types.includes(area.type)).length;
  const { external, areas: databases } = engine.getLSDB();
  const throttle = engine.getThrottleSPFConfig();
  const pacing = engine.getLsaPacing();
  const border = engine.isABR();
  const boundary = engine.isASBR();
  const lines = [` Routing Process "ospfv3 ${processId ?? engine.getProcessId()}" with ID ${engine.getRouterId()}`];
  if (border || boundary) {
    lines.push(` It is an ${border && boundary ? 'area border and autonomous system boundary'
      : border ? 'area border' : 'autonomous system boundary'} router`);
  }
  if (sources.length > 0) lines.push(' Redistributing External Routes from,', ...sources.map((source) => `    ${source}`));
  lines.push(
    ` Initial SPF schedule delay ${throttle.initial} msecs`,
    ` Minimum hold time between two consecutive SPFs ${throttle.hold} msecs`,
    ` Maximum wait time between two consecutive SPFs ${throttle.max} msecs`,
    ` Minimum LSA interval ${pacing.throttle.hold / 1000} secs`,
    ` Minimum LSA arrival ${pacing.arrivalMs} msecs`,
    ` Number of external LSA ${external.size}. Checksum Sum ${checksumSum(external.values() as Iterable<LSA>)}`,
    ` Number of areas in this router is ${areas.length}. ${count(['normal'])} normal ${count(['stub', 'totally-stubby'])} stub ${count(['nssa'])} nssa`,
  );
  lines.push(` Reference bandwidth unit is ${config.autoCostReferenceBandwidth} mbps`);
  for (const area of areas) {
    const database = [...(databases.get(area.areaId)?.values() ?? []), ...engine.linkLSAsInArea(area.areaId)];
    lines.push(
      `    ${areaLabel(area.areaId)}`,
      `        Number of interfaces in this area is ${engine.interfacesInArea(area.areaId)}`,
      `        SPF algorithm executed ${engine.getSpfRunCountForArea(area.areaId)} times`,
      `        Number of LSA ${database.length}. Checksum Sum ${checksumSum(database)}`,
    );
  }
  return lines.join('\n');
}

export const showIpv6OspfNeighbor = (router: Router, args: readonly string[] = []): string =>
  viewed(router, (view) => ospfv3Neighbors(view, args.some((word) => word.toLowerCase() === 'detail')));

export function ospfv3Neighbors(view: Ospfv3Viewed, detailed: boolean): string {
  const { engine, nameOf } = view;
  if (detailed) return neighborDetail(view);
  const lines = ['Neighbor ID     Pri   State           Dead Time   Interface ID    Interface'];
  for (const { neighbor, iface } of adjacencies(engine)) {
    const role = ospfNeighborRole(iface.networkType, neighbor.routerId === iface.dr, neighbor.routerId === iface.bdr);
    lines.push(ospfNeighborLine(
      neighbor.routerId, neighbor.priority, ospfNeighborStateColumn(neighbor.state, role),
      countdownToDeath(iface, neighbor.lastHelloReceived, engine.now()), String(neighbor.interfaceId ?? 0), nameOf(iface.name),
    ));
  }
  return lines.join('\n');
}

function adjacencies(engine: OSPFv3Engine): Array<{ neighbor: OSPFNeighbor; iface: OSPFv3Interface }> {
  const virtual = [...engine.getVirtualLinks().values()].map((link) => link.iface as OSPFv3Interface);
  return [...engine.getInterfaces().values(), ...virtual]
    .flatMap((iface) => [...iface.neighbors.values()].map((neighbor) => ({ neighbor, iface })));
}

function optionsText(options: number): string {
  return `${hex(options, 6)} in Hello (${OPTION_NAMES.filter(([bit]) => (options & bit) !== 0).map(([, name]) => name).join(', ')})`;
}

function neighborDetail({ engine, nameOf }: Ospfv3Viewed): string {
  const lines = [processHeader(engine), ''];
  adjacencies(engine).forEach(({ neighbor, iface }, position) => {
    lines.push(
      ` Neighbor ${neighbor.routerId}`,
      `    In the area ${iface.areaId} via interface ${nameOf(iface.name)}`,
      `    Neighbor: interface-id ${neighbor.interfaceId ?? 0}, link-local address ${iosAddress(neighbor.ipAddress)}`,
      `    Neighbor priority is ${neighbor.priority}, State is ${ospfNeighborStateLabel(neighbor.state)}, ${neighbor.stateChanges ?? 0} state changes`,
    );
    if (iface.networkType === 'broadcast' || iface.networkType === 'nbma') lines.push(`    DR is ${iface.dr} BDR is ${iface.bdr}`);
    lines.push(
      `    Options is ${optionsText(neighbor.options)}`,
      `    Dead timer due in ${countdownToDeath(iface, neighbor.lastHelloReceived, engine.now())}`,
      ...(neighbor.fullSince === undefined ? [] : [`    Neighbor is up for ${formatIosElapsed(engine.now() - neighbor.fullSince)}`]),
      `    Index 1/${position + 1}/${position + 1}, retransmission queue length ${neighbor.lsRetransmissionList.length}, number of retransmission ${neighbor.lsuResent?.packets ?? 0}`,
      '',
    );
  });
  return lines.join('\n');
}

function designatedLines(engine: OSPFv3Engine, iface: OSPFv3Interface, up: boolean): string[] {
  const localAddress = (routerId: string) => iosAddress(routerId === engine.getRouterId()
    ? iface.ipAddress : iface.neighbors.get(routerId)?.ipAddress ?? '::');
  const elected = (routerId: string) => up && routerId !== '0.0.0.0';
  return [
    elected(iface.dr)
      ? `  Designated Router (ID) ${iface.dr}, local address ${localAddress(iface.dr)}` : '  No designated router on this network',
    elected(iface.bdr)
      ? `  Backup Designated router (ID) ${iface.bdr}, local address ${localAddress(iface.bdr)}`
      : '  No backup designated router on this network',
  ];
}

export const showIpv6OspfInterface = (router: Router, ifName?: string): string => viewed(router, (view) => ospfv3Interfaces(view, ifName));

export function ospfv3Interfaces(view: Ospfv3Viewed, ifName?: string): string {
  const { engine } = view;
  const lines: string[] = [];
  for (const [name, iface] of engine.getInterfaces()) {
    if (ifName && name !== ifName) continue;
    const up = view.isUp(name);
    const elects = iface.networkType === 'broadcast' || iface.networkType === 'nbma';
    lines.push(
      view.statusLine(name),
      `  Link Local Address ${iosAddress(iface.ipAddress)}, Interface ID ${iface.interfaceId} (snmp-if-index)`,
      `  Area ${iface.areaId}, Process ID ${engine.getProcessId()}, Instance ID ${iface.instanceId}, Router ID ${engine.getRouterId()}`,
      `  Network Type ${NETWORK_TYPE_LABELS[iface.networkType]}, Cost: ${iface.cost}`,
    );
    if (iface.networkType === 'loopback') {
      lines.push('  Loopback interface is treated as a stub Host');
      continue;
    }
    const authentication = view.authenticationLine(name);
    if (authentication !== undefined) lines.push(authentication);
    lines.push(`  Transmit Delay is ${iface.transmitDelay} sec, State ${INTERFACE_STATE_LABELS[up ? iface.state : 'Down']}`
      + `${elects ? `, Priority ${iface.priority}` : ''}${view.bfd ? ', BFD enabled' : ''}`);
    if (elects) lines.push(...designatedLines(engine, iface, up));
    lines.push(`  Timer intervals configured, Hello ${iface.helloInterval}, Dead ${iface.deadInterval}, Wait ${iface.deadInterval}, Retransmit ${iface.retransmitInterval}`);
    if (iface.passive) lines.push('    No Hellos (Passive interface)');
    else if (up) lines.push(`    Hello due in ${formatIosElapsed(engine.helloDueInMs(iface))}`);
    const adjacent = [...iface.neighbors.values()].filter((neighbor) => neighbor.state === 'Full');
    lines.push(`  Neighbor Count is ${iface.neighbors.size}, Adjacent neighbor count is ${adjacent.length} `);
    for (const neighbor of adjacent) {
      const role = neighbor.routerId === iface.dr ? '  (Designated Router)'
        : neighbor.routerId === iface.bdr ? '  (Backup Designated Router)' : '';
      lines.push(`    Adjacent with neighbor ${neighbor.routerId}${elects ? role : ''}`);
    }
    lines.push('  Suppress hello for 0 neighbor(s)');
  }
  return lines.join('\n');
}

const INTERFACE_DEFAULTS: Readonly<Record<string, unknown>> = {
  priority: 1, helloInterval: 10, deadInterval: 40, networkType: 'broadcast',
};

export function ospfv3InterfaceConfigLines(router: Router, name: string): string[] {
  const settings = router._getOSPFExtraConfig().v3.interfaces.get(name);
  if (!settings) return [];
  const { authentication: association } = settings;
  const departs = (key: 'priority' | 'helloInterval' | 'deadInterval' | 'networkType') =>
    settings[key] !== undefined && settings[key] !== INTERFACE_DEFAULTS[key];
  return [
    ...(settings.cost !== undefined ? [` ipv6 ospf cost ${settings.cost}`] : []),
    ...(departs('priority') ? [` ipv6 ospf priority ${settings.priority}`] : []),
    ...(departs('helloInterval') ? [` ipv6 ospf hello-interval ${settings.helloInterval}`] : []),
    ...(departs('deadInterval') ? [` ipv6 ospf dead-interval ${settings.deadInterval}`] : []),
    ...(settings.mtuIgnore ? [' ipv6 ospf mtu-ignore'] : []),
    ...(departs('networkType') ? [` ipv6 ospf network ${settings.networkType}`] : []),
    ...(association ? [` ipv6 ospf authentication ipsec spi ${association.spi} ${association.algorithm} ${association.key}`] : []),
    ...(settings.area !== undefined ? [` ipv6 ospf ${settings.processId ?? 1} area ${settings.area}`] : []),
  ];
}

function areaConfigLines(engine: OSPFv3Engine): string[] {
  const lines: string[] = [];
  for (const area of engine.getConfig().areas.values()) {
    const { areaId } = area;
    if (area.type === 'stub') lines.push(` area ${areaId} stub`);
    if (area.type === 'totally-stubby') lines.push(` area ${areaId} stub no-summary`);
    if (area.type === 'nssa') {
      lines.push(` area ${areaId} nssa${area.nssaDefaultInfoOriginate ? ' default-information-originate' : ''}${area.nssaNoSummary ? ' no-summary' : ''}`);
    }
    if (area.defaultCost !== undefined) lines.push(` area ${areaId} default-cost ${area.defaultCost}`);
    for (const range of area.ranges ?? []) {
      lines.push(` area ${areaId} range ${range.network}/${range.mask}${range.advertise ? '' : ' not-advertise'}`);
    }
  }
  return lines;
}

export function ospfv3ProcessConfigLines(router: Router): string[] {
  const engine = router._getOSPFv3EngineInternal();
  if (!engine) return [];
  const { v3 } = router._getOSPFExtraConfig();
  const configured = router._getOSPFIntegration().configuredV3RouterId();
  const config = engine.getConfig();
  const source = (protocol: string, settings: Ospfv3Redistribution | undefined) => (settings
    ? [[` redistribute ${protocol}`, ...(settings.metric !== undefined ? [`metric ${settings.metric}`] : []),
      ...(settings.metricType === 1 ? ['metric-type 1'] : []),
      ...(settings.tag !== undefined ? [`tag ${settings.tag}`] : [])].join(' ')]
    : []);
  const passive = config.passiveInterfaceDefault
    ? [' passive-interface default', ...engine.activeDespiteDefault().map((name) => ` no passive-interface ${name}`)]
    : [...config.passiveInterfaces].sort().map((name) => ` passive-interface ${name}`);
  return [
    `ipv6 router ospf ${engine.getProcessId()}`,
    ...(configured ? [` router-id ${configured}`] : []),
    ...areaConfigLines(engine),
    ...[...v3.virtualLinks].map(([areaId, peer]) => ` area ${areaId} virtual-link ${peer}`),
    ...passive,
    ...source('connected', v3.redistributeConnected),
    ...source('static', v3.redistributeStatic),
    ...(v3.defaultInformation ? [` ${defaultInformationLine(v3.defaultInformation)}`] : []),
    ...(v3.distributeList ? [` distribute-list prefix-list ${v3.distributeList.name} ${v3.distributeList.direction}`] : []),
    ...(v3.bfdAllInterfaces ? [' bfd all-interfaces'] : []),
    ...ospfv3RestartLines(v3.restart).map((line) => ` ${line}`),
    '!',
  ];
}
