import type { Router } from '../../Router';
import type { OspfNeighborLoss } from '../../../ospf/LinkStateEngine';
import {
  normalizeAreaId, type ASBRSummaryLSA, type ExternalLSA, type LSA, type NSSAExternalLSA, type NetworkLSA, type OSPFArea, type OSPFInterface,
  type OSPFNeighbor, type OSPFRouteEntry, type RouterLSA, type RouterLSALink, type SummaryLSA,
} from '../../../ospf/types';
import { SubnetMask } from '../../../core/types';
import { isValidIPv4, networkAddress } from '../../../core/ip';
import { padToWidth } from '../cli/TextTable';
import { VRP_WRONG_PARAMETER } from './HuaweiConfigCommands';
import { huaweiDisplayInterfaceName, resolveHuaweiInterfaceName } from '../cli-utils';

type Engine = NonNullable<ReturnType<Router['_getOSPFEngineInternal']>>;

const NOT_RUNNING = 'Error: OSPF is not configured.';
const NO_ADDRESS = '0.0.0.0';
const RULE = ` ${'-'.repeat(76)}`;
const POLL_INTERVAL_SEC = 120;
const ABR_FLAG = 0x01;
const ASBR_FLAG = 0x02;

const header = (engine: Engine, title: string): string[] => ['', `\t OSPF Process ${engine.getProcessId()} with Router ID ${engine.getRouterId()}`, `\t\t ${title}`];
const areaLine = (areaId: string): string => `\t\t         Area: ${normalizeAreaId(areaId)}`;
const hex = (value: number, digits: number): string => (value >>> 0).toString(16).padStart(digits, '0');
const orNone = (address: string): string => (address === NO_ADDRESS ? 'None' : address);
const prefixOf = (network: string, mask: string): string => `${network}/${new SubnetMask(mask).toCIDR()}`;

const NETWORK_TYPES: Readonly<Record<OSPFInterface['networkType'], string>> = {
  broadcast: 'Broadcast', nbma: 'NBMA', 'point-to-point': 'P2P', 'point-to-multipoint': 'P2MP', loopback: 'P2P',
};
const INTERFACE_STATES: Readonly<Record<OSPFInterface['state'], string>> = {
  Down: 'Down', Waiting: 'Waiting', Loopback: 'P-2-P', PointToPoint: 'P-2-P', DROther: 'DROther', Backup: 'BDR', DR: 'DR',
};

const electsDesignated = (iface: OSPFInterface): boolean => iface.networkType === 'broadcast' || iface.networkType === 'nbma';
const costOf = (iface: OSPFInterface): number => (iface.networkType === 'loopback' ? 0 : iface.cost);

function byArea(engine: Engine): Map<string, OSPFInterface[]> {
  const grouped = new Map<string, OSPFInterface[]>();
  for (const areaId of engine.getConfig().areas.keys()) grouped.set(normalizeAreaId(areaId), []);
  for (const iface of engine.getInterfaces().values()) {
    const areaId = normalizeAreaId(iface.areaId);
    grouped.set(areaId, [...(grouped.get(areaId) ?? []), iface]);
  }
  return grouped;
}

function interfaceBlock(iface: OSPFInterface): string[] {
  return [
    ` Interface: ${iface.ipAddress} (${huaweiDisplayInterfaceName(iface.name)})`,
    ` Cost: ${padToWidth(String(costOf(iface)), 8)}State: ${padToWidth(INTERFACE_STATES[iface.state], 10)}Type: `
      + `${padToWidth(NETWORK_TYPES[iface.networkType], electsDesignated(iface) ? 13 : 10)}MTU: ${iface.mtu}`,
    ...(electsDesignated(iface) ? [
      ` Priority: ${iface.priority}`,
      ` Designated Router: ${iface.dr}`,
      ` Backup Designated Router: ${iface.bdr}`,
    ] : []),
    ` Timers: Hello ${iface.helloInterval} , Dead ${iface.deadInterval} , Poll  ${POLL_INTERVAL_SEC} , Retransmit ${iface.retransmitInterval} , Transmit Delay ${iface.transmitDelay}`,
  ];
}

const areaTitle = (areaId: string): string => ` Area: ${padToWidth(areaId, 17)}(MPLS TE not enabled)`;

function displayInterface(router: Router, engine: Engine, words: readonly string[]): string {
  const name = words.join('');
  const lines = header(engine, 'Interfaces');
  if (name === '') {
    for (const [areaId, interfaces] of byArea(engine)) {
      if (interfaces.length === 0) continue;
      lines.push('', areaTitle(areaId), ' IP Address      Type         State    Cost    Pri   DR              BDR',
        ...interfaces.map((iface) => ` ${padToWidth(iface.ipAddress, 16)}${padToWidth(NETWORK_TYPES[iface.networkType], 13)}`
          + `${padToWidth(INTERFACE_STATES[iface.state], 9)}${padToWidth(String(costOf(iface)), 8)}${padToWidth(String(iface.priority), 6)}${padToWidth(iface.dr, 16)}${iface.bdr}`));
    }
    return lines.join('\n');
  }
  if (name.toLowerCase() === 'all') {
    for (const [areaId, interfaces] of byArea(engine)) {
      if (interfaces.length > 0) lines.push('', areaTitle(areaId), ...interfaces.flatMap((iface) => ['', ...interfaceBlock(iface)]));
    }
    return lines.join('\n');
  }
  const iface = engine.getInterface(resolveHuaweiInterfaceName([...engine.getInterfaces().keys()], name) ?? '');
  if (iface !== undefined) return [...lines, '', ...interfaceBlock(iface)].join('\n');
  return resolveHuaweiInterfaceName(router.getPortNames(), name) === null ? VRP_WRONG_PARAMETER : '';
}

const AREA_FLAGS: Readonly<Record<OSPFArea['type'], string>> = {
  normal: 'Normal', stub: 'Stub', 'totally-stubby': 'Stub', nssa: 'NSSA',
};
const AUTHENTICATIONS: Readonly<Record<string, string>> = { simple: 'Simple', 'message-digest': 'MD5' };

const loading = (interfaces: readonly OSPFInterface[]): number => interfaces
  .flatMap((iface) => [...iface.neighbors.values()]).filter(({ state }) => state === 'Exchange' || state === 'Loading').length;

function displayBrief(router: Router, engine: Engine): string {
  const { areas } = engine.getConfig();
  const extra = router._getOSPFExtraConfig();
  const spf = extra.spfThrottle ?? { max: 10_000, initial: 500, hold: 1000 };
  const roles = [...(engine.isABR() ? ['AREA'] : []), ...(engine.isASBR() ? ['AS'] : [])];
  const grouped = byArea(engine);
  return [
    ...header(engine, 'OSPF Protocol Information'), '',
    ` RouterID: ${padToWidth(engine.getRouterId(), 17)}Border Router:${roles.map((role) => `  ${role}`).join('')}`,
    ' Multi-VPN-Instance is not enabled',
    ' Global DS-TE Mode: Non-Standard IETF Mode',
    ` Spf-schedule-interval: max ${spf.max}ms, start ${spf.initial}ms, hold ${spf.hold}ms`,
    ' Default ASE parameters: Metric: 1 Tag: 1 Type: 2',
    ` Route Preference: ${extra.distance?.intraArea ?? 10}`,
    ` ASE Route Preference: ${extra.distance?.external ?? 150}`,
    ` SPF Computation Count: ${engine.getSpfRunCount()}`,
    ' RFC 1583 Compatible',
    ' Retransmission limitation is disabled',
    ` Area Count: ${areas.size}   Nssa Area Count: ${[...areas.values()].filter(({ type }) => type === 'nssa').length}`,
    ` ExChange/Loading Neighbors: ${loading([...engine.getInterfaces().values()])}`,
    ...[...areas].flatMap(([areaId, area]) => {
      const interfaces = grouped.get(normalizeAreaId(areaId)) ?? [];
      return [
        '', areaTitle(normalizeAreaId(areaId)),
        ` Authtype: ${AUTHENTICATIONS[area.authentication ?? ''] ?? 'None'}   Area flag: ${AREA_FLAGS[area.type]}`,
        ` SPF scheduled Count: ${engine.getSpfRunCountForArea(areaId)}`,
        ` ExChange/Loading Neighbors: ${loading(interfaces)}`,
        ' Router ID conflict state: Normal',
        ...interfaces.flatMap((iface) => ['', ...interfaceBlock(iface)]),
      ];
    }),
  ].join('\n');
}

function clockOf(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map((part) => String(part).padStart(2, '0')).join(':');
}

function neighborBlock(engine: Engine, iface: OSPFInterface, neighbor: OSPFNeighbor): string[] {
  const now = engine.now();
  return [
    ` Router ID: ${padToWidth(neighbor.routerId, 17)}Address: ${neighbor.ipAddress}`,
    `   State: ${neighbor.state}  Mode:Nbr is  ${neighbor.isMaster ? 'Slave' : 'Master'}  Priority: ${neighbor.priority}`,
    `   DR: ${orNone(iface.dr)}  BDR: ${orNone(iface.bdr)}  MTU: 0`,
    `   Dead timer due in ${Math.max(0, Math.ceil(iface.deadInterval - (now - neighbor.lastHelloReceived) / 1000))}  sec`,
    `   Retrans timer interval: ${iface.retransmitInterval}`,
    `   Neighbor is up for ${clockOf(neighbor.fullSince === undefined ? 0 : now - neighbor.fullSince)}`,
    `   Authentication Sequence: [ ${neighbor.authSequence ?? 0} ]`,
  ];
}

const adjacentInterfaces = (engine: Engine): OSPFInterface[] => [...engine.getInterfaces().values()].filter((iface) => iface.neighbors.size > 0);

const LOSS_REASONS: Readonly<Partial<Record<OspfNeighborLoss['event'], readonly [string, string?]>>> = {
  InactivityTimer: ['Inactivity', 'Hello Not Seen'],
  KillNbr: ['Kill Neighbor'],
  LLDown: ['LL Down'],
  OneWay: ['1-Wayhello Received'],
  SeqNumberMismatch: ['SequenceNum Mismatch'],
};

function displayLastLoss(router: Router, engine: Engine): string {
  const loss = engine.lastNeighborLoss();
  const lines = ['', `\t OSPF Process ${engine.getProcessId()} with Router ID ${engine.getRouterId()}`, '', '\t\t        Last Down OSPF Peer', ''];
  if (loss === null) return lines.join('\n').trimEnd();
  const [immediate, primary = loss.passive ? 'Passive Interface Down' : undefined] = LOSS_REASONS[loss.event] ?? [];
  const field = (label: string, value: string): string => `        ${padToWidth(label, 20)}: ${value}`;
  const at = new Date(router.getSystemClockMs() - (engine.now() - loss.at)).toISOString();
  return [
    ...lines,
    field('Neighbor Ip Address', loss.address),
    field('Neighbor Area   Id', normalizeAreaId(loss.areaId)),
    field('Neighbor Router Id', loss.routerId),
    field('Interface', huaweiDisplayInterfaceName(loss.iface)),
    ...(immediate === undefined ? [] : [field('Immediate Reason', `Neighbor Down Due to ${immediate}`)]),
    ...(primary === undefined ? [] : [field('Primary Reason', primary)]),
    field('Down Time', `${at.slice(0, 10)} ${at.slice(11, 19)}`),
  ].join('\n');
}

function displayPeer(router: Router, engine: Engine, words: readonly string[]): string {
  const [view, extra] = words;
  if (extra !== undefined) return VRP_WRONG_PARAMETER;
  if (view === undefined || isValidIPv4(view)) {
    const lines = ['', `\t OSPF Process ${engine.getProcessId()} with Router ID ${engine.getRouterId()}`];
    for (const iface of adjacentInterfaces(engine)) {
      const shown = [...iface.neighbors.values()].filter(({ routerId }) => view === undefined || routerId === view);
      if (shown.length === 0) continue;
      lines.push('\t\t Neighbors', '', ` Area ${normalizeAreaId(iface.areaId)} interface ${iface.ipAddress}(${huaweiDisplayInterfaceName(iface.name)})'s neighbors`,
        ...shown.flatMap((neighbor) => [...neighborBlock(engine, iface, neighbor), '']));
    }
    return lines.join('\n').trimEnd();
  }
  if ('brief'.startsWith(view.toLowerCase())) {
    return [
      ...header(engine, ' Peer Statistic Information'), RULE,
      ' Area Id          Interface                        Neighbor id      State',
      ...adjacentInterfaces(engine).flatMap((iface) => [...iface.neighbors.values()].map((neighbor) =>
        ` ${padToWidth(normalizeAreaId(iface.areaId), 17)}${padToWidth(huaweiDisplayInterfaceName(iface.name), 33)}${padToWidth(neighbor.routerId, 17)}${neighbor.state}`)),
      RULE,
    ].join('\n');
  }
  return 'last-nbr-down'.startsWith(view.toLowerCase()) ? displayLastLoss(router, engine) : VRP_WRONG_PARAMETER;
}

const LSA_NAMES: Readonly<Record<number, string>> = { 1: 'Router', 2: 'Network', 3: 'Sum-Net', 4: 'Sum-Asbr', 5: 'External', 7: 'NSSA' };
const LSDB_SECTIONS: Readonly<Record<string, number>> = { router: 1, network: 2, summary: 3, asbr: 4, ase: 5, nssa: 7 };
const LSDB_COLUMNS = ' Type      LinkState ID    AdvRouter          Age  Len   Sequence   Metric';
const LINK_TYPES: Readonly<Record<RouterLSALink['type'], string>> = { 1: 'P-2-P', 2: 'TransNet', 3: 'StubNet', 4: 'Virtual' };

export const vrpLsaTypeName = (lsType: number): string => LSA_NAMES[lsType] ?? String(lsType);

function metricOf(lsa: LSA): number {
  if (lsa.lsType === 1) return 1;
  return 'metric' in lsa ? (lsa as SummaryLSA).metric : 0;
}

const lsdbRow = (lsa: LSA): string => ` ${padToWidth(vrpLsaTypeName(lsa.lsType), 10)}${padToWidth(lsa.linkStateId, 16)}${padToWidth(lsa.advertisingRouter, 16)}`
  + `${padToWidth(String(lsa.lsAge), 6, 'right')}  ${padToWidth(String(lsa.length), 6)}${hex(lsa.lsSequenceNumber, 8).toUpperCase()}${padToWidth(String(metricOf(lsa)), lsa.lsType === 5 ? 7 : 8, 'right')}`;

const linkLines = (link: RouterLSALink): string[] => [
  `   * Link ID: ${link.linkId}`,
  `     Data   : ${link.linkData}`,
  `     Link Type: ${LINK_TYPES[link.type]}`,
  `     Metric : ${link.metric}`,
  ...(link.type === 3 ? ['     Priority : Low'] : []),
];

function contentLines(lsa: LSA): string[] {
  switch (lsa.lsType) {
    case 1: return [`  Link count: ${(lsa as RouterLSA).numLinks}`, ...(lsa as RouterLSA).links.flatMap(linkLines)];
    case 2: return [`  Net mask  : ${(lsa as NetworkLSA).networkMask}`, '  Priority  : Low',
      ...(lsa as NetworkLSA).attachedRouters.map((routerId) => `     Attached Router    ${routerId}`)];
    case 3: return [`  Net mask  : ${(lsa as SummaryLSA).networkMask}`, `  Tos 0  metric: ${(lsa as SummaryLSA).metric}`, '  Priority  : Low'];
    case 4: return [`  Tos 0  metric: ${(lsa as ASBRSummaryLSA).metric}`];
    case 5: case 7: {
      const external = lsa as ExternalLSA | NSSAExternalLSA;
      return [
        `  Net mask  : ${external.networkMask}`, `  TOS 0  Metric: ${external.metric}`, `  E type    : ${external.metricType}`,
        `  Forwarding Address : ${external.forwardingAddress}`, `  Tag       : ${external.externalRouteTag}`, '  Priority  : Low',
      ];
    }
    default: return [];
  }
}

function lsaBlock(lsa: LSA): string[] {
  const flags = lsa.lsType === 1 ? (lsa as RouterLSA).flags : 0;
  const options = [...((flags & ABR_FLAG) === 0 ? [] : ['ABR']), ...((flags & ASBR_FLAG) === 0 ? [] : ['ASBR']), lsa.lsType === 7 ? 'NP' : 'E'];
  return [
    `  Type      : ${vrpLsaTypeName(lsa.lsType)}`,
    `  Ls id     : ${lsa.linkStateId}`,
    `  Adv rtr   : ${lsa.advertisingRouter}`,
    `  Ls age    : ${lsa.lsAge}`,
    `  Len       : ${lsa.length}`,
    `  Options   : ${options.map((option) => ` ${option}`).join(' ')}`,
    `  seq#      : ${hex(lsa.lsSequenceNumber, 8)}`,
    `  chksum    : 0x${hex(lsa.checksum, 1)}`,
    ...contentLines(lsa),
    '',
  ];
}

function selectorOf(words: readonly string[], ownRouterId: string): ((lsa: LSA) => boolean) | null {
  const [first, ...rest] = words;
  if (first === undefined) return () => true;
  const keyword = first.toLowerCase();
  if ('self-originate'.startsWith(keyword) && rest.length === 0) return (lsa) => lsa.advertisingRouter === ownRouterId;
  if ('originate-router'.startsWith(keyword) && isValidIPv4(rest[0] ?? '') && rest.length === 1) return (lsa) => lsa.advertisingRouter === rest[0];
  if (!isValidIPv4(first)) return null;
  const narrower = selectorOf(rest, ownRouterId);
  return narrower === null ? null : (lsa) => lsa.linkStateId === first && narrower(lsa);
}

function displayLsdb(engine: Engine, words: readonly string[]): string {
  const section = Object.keys(LSDB_SECTIONS).find((name) => words[0] !== undefined && words[0].length > 1 && name.startsWith(words[0].toLowerCase()));
  const wanted = selectorOf(section === undefined ? words : words.slice(1), engine.getRouterId());
  if (wanted === null) return VRP_WRONG_PARAMETER;
  const { areas, external } = engine.getLSDB();
  const inArea = [...areas].map(([areaId, database]) => [areaId, [...database.values()].filter(wanted)] as const);
  const outside = [...external.values()].filter(wanted);
  if (section === undefined) {
    return [
      ...header(engine, 'Link State Database'),
      ...inArea.flatMap(([areaId, lsas]) => ['', areaLine(areaId), LSDB_COLUMNS,
        ...[...lsas].sort((left, right) => left.lsType - right.lsType).map(lsdbRow)]),
      ...(outside.length === 0 ? [] : ['', '', '\t\t AS External Database', LSDB_COLUMNS, ...outside.map(lsdbRow)]),
    ].join('\n');
  }
  const lsType = LSDB_SECTIONS[section];
  if (lsType === 5) return [...header(engine, 'Link State Database'), '', '', ...outside.flatMap(lsaBlock)].join('\n').trimEnd();
  const [, title] = header(engine, '');
  return ['', title, ...inArea.flatMap(([areaId, lsas]) =>
    [areaLine(areaId), '\t\t Link State Database', '', '', ...lsas.filter((lsa) => lsa.lsType === lsType).flatMap(lsaBlock)])].join('\n').trimEnd();
}

function displayBorderRouters(engine: Engine): string {
  return [
    ...header(engine, 'Routing Table to ABR and ASBR'), '',
    ' RtType      Destination       Area       Cost  Nexthop         Type',
    ...engine.borderRouters().map((router) => ` ${padToWidth(router.intraArea ? 'Intra-area' : 'Inter-area', 12)}${padToWidth(router.routerId, 18)}`
      + `${padToWidth(normalizeAreaId(router.areaId), 11)}${padToWidth(String(router.cost), 6)}${padToWidth(router.nextHop, 16)}`
      + `${[...(router.abr ? ['ABR'] : []), ...(router.asbr ? ['ASBR'] : [])].join('/')}`),
  ].join('\n');
}

interface NetworkRow { readonly prefix: string; readonly cost: number; readonly type: string; readonly nextHop: string; readonly advertiser: string; readonly areaId: string }

function networkLsas(engine: Engine): readonly NetworkLSA[] {
  return [...engine.getLSDB().areas.values()].flatMap((database) => [...database.values()].filter((lsa): lsa is NetworkLSA => lsa.lsType === 2));
}

function attachedRows(engine: Engine): NetworkRow[] {
  const interfaces = [...engine.getInterfaces().values()];
  return [...engine.getLSDB().areas].flatMap(([areaId, database]) => {
    const own = [...database.values()].find((lsa): lsa is RouterLSA => lsa.lsType === 1 && lsa.advertisingRouter === engine.getRouterId());
    return (own?.links ?? []).flatMap((link): NetworkRow[] => {
      const mask = link.type === 3 ? link.linkData : link.type === 2 ? networkLsas(engine).find((lsa) => lsa.linkStateId === link.linkId)?.networkMask : undefined;
      if (mask === undefined) return [];
      const network = networkAddress(link.linkId, mask);
      const address = link.type === 2 ? link.linkData : interfaces.find((iface) => networkAddress(iface.ipAddress, mask) === network)?.ipAddress;
      const advertiser = link.type === 2 ? networkLsas(engine).find((lsa) => lsa.linkStateId === link.linkId)!.advertisingRouter : engine.getRouterId();
      return [{ prefix: prefixOf(network, mask), cost: link.metric, type: link.type === 2 ? 'Transit' : 'Stub', nextHop: address ?? link.linkId, advertiser, areaId }];
    });
  });
}

const hopsOf = (route: OSPFRouteEntry): readonly string[] => (route.nextHops !== undefined && route.nextHops.length > 0 ? route.nextHops : [route.nextHop]);

function learnedRows(engine: Engine, route: OSPFRouteEntry): NetworkRow[] {
  const transit = networkLsas(engine).some((lsa) => lsa.networkMask === route.mask && networkAddress(lsa.linkStateId, route.mask) === route.network);
  return hopsOf(route).map((nextHop) => ({
    prefix: prefixOf(route.network, route.mask), cost: route.cost, type: route.routeType === 'inter-area' ? 'Inter-area' : transit ? 'Transit' : 'Stub',
    nextHop, advertiser: route.advertisingRouter, areaId: route.areaId,
  }));
}

function externalSection(engine: Engine, title: string, routes: readonly OSPFRouteEntry[]): string[] {
  if (routes.length === 0) return [];
  const { areas, external } = engine.getLSDB();
  const known = [...external.values(), ...[...areas.values()].flatMap((database) => [...database.values()])]
    .filter((lsa): lsa is ExternalLSA | NSSAExternalLSA => lsa.lsType === 5 || lsa.lsType === 7);
  const tagOf = (route: OSPFRouteEntry): number =>
    known.find((lsa) => lsa.advertisingRouter === route.advertisingRouter && networkAddress(lsa.linkStateId, lsa.networkMask) === route.network)?.externalRouteTag ?? 0;
  return [
    '', ` Routing for ${title}`, ' Destination        Cost      Type       Tag         NextHop         AdvRouter',
    ...routes.flatMap((route) => hopsOf(route).map((nextHop) => ` ${padToWidth(prefixOf(route.network, route.mask), 19)}${padToWidth(String(route.cost), 10)}`
      + `${padToWidth(route.routeType.endsWith('1') ? 'Type1' : 'Type2', 11)}${padToWidth(String(tagOf(route)), 12)}${padToWidth(nextHop, 16)}${route.advertisingRouter}`)),
  ];
}

function displayRouting(engine: Engine): string {
  const attached = attachedRows(engine);
  const own = new Set(attached.map(({ prefix }) => prefix));
  const learned = engine.getRoutes().filter((route) => !own.has(prefixOf(route.network, route.mask)));
  const of = (...types: string[]): OSPFRouteEntry[] => learned.filter(({ routeType }) => types.includes(routeType));
  const [intra, inter] = [of('intra-area'), of('inter-area')];
  const [ase, nssa] = [of('external-type1', 'external-type2'), of('nssa-external-type1', 'nssa-external-type2')];
  const rows = [...attached, ...[...intra, ...inter].flatMap((route) => learnedRows(engine, route))];
  return [
    ...header(engine, ' Routing Tables'),
    ...(rows.length === 0 ? [] : ['', ' Routing for Network', ' Destination        Cost  Type       NextHop         AdvRouter       Area',
      ...rows.map((row) => ` ${padToWidth(row.prefix, 19)}${padToWidth(String(row.cost), 6)}${padToWidth(row.type, 11)}${padToWidth(row.nextHop, 16)}`
        + `${padToWidth(row.advertiser, 16)}${normalizeAreaId(row.areaId)}`)]),
    ...externalSection(engine, 'ASEs', ase), ...externalSection(engine, 'NSSAs', nssa), '',
    ` Total Nets: ${own.size + learned.length}`,
    ` Intra Area: ${own.size + intra.length}  Inter Area: ${inter.length}  ASE: ${ase.length}  NSSA: ${nssa.length}`,
  ].join('\n');
}

function displayVirtualLinks(router: Router, engine: Engine): string {
  const established = new Set([...engine.getVirtualLinks().values()].map(({ peerRouterId }) => peerRouterId));
  const idle = [...router._getOSPFExtraConfig().virtualLinks.values()].filter((peer) => !established.has(peer));
  return [
    ...header(engine, 'Virtual Links'),
    ...[...engine.getVirtualLinks().values()].flatMap(({ peerRouterId, transitAreaId, iface }) => {
      const transit = [...engine.getInterfaces().values()].find(({ ipAddress }) => ipAddress === iface.ipAddress);
      return [
        '', ` Virtual-link Neighbor-id  -> ${peerRouterId}, Neighbor-State: ${iface.neighbors.get(peerRouterId)?.state ?? 'Down'}`, '',
        ` Interface: ${iface.ipAddress}${transit === undefined ? '' : ` (${huaweiDisplayInterfaceName(transit.name)})`}`,
        ` Cost: ${iface.cost}  State: ${INTERFACE_STATES[iface.state]}  Type: Virtual`,
        ` Transit Area: ${normalizeAreaId(transitAreaId)}`,
        ` Timers: Hello ${iface.helloInterval} , Dead ${iface.deadInterval} , Retransmit ${iface.retransmitInterval} , Transmit Delay ${iface.transmitDelay}`,
        ' GR State: Normal',
      ];
    }),
    ...idle.flatMap((peer) => ['', ` Virtual-link Neighbor-id  -> ${peer}, Neighbor-State: Down`]),
  ].join('\n');
}

export const OSPF_VIEWS = {
  brief: 'Display OSPF brief information',
  peer: 'Display OSPF neighbor information',
  interface: 'Display OSPF interface information',
  lsdb: 'Display OSPF link-state database',
  routing: 'Display OSPF routing table',
  'abr-asbr': 'Display OSPF border routers',
  vlink: 'Display OSPF virtual links',
} as const;

export type OspfView = keyof typeof OSPF_VIEWS;

const TAKES_NO_WORD: ReadonlySet<OspfView> = new Set<OspfView>(['brief', 'routing', 'abr-asbr', 'vlink']);

export function displayOspf(router: Router, view: OspfView, words: readonly string[] = [], processId?: number): string {
  const engine = router._getOSPFEngineInternal();
  if (!engine) return NOT_RUNNING;
  if (processId !== undefined && processId !== engine.getProcessId()) return '';
  if (TAKES_NO_WORD.has(view) && words.length > 0) return VRP_WRONG_PARAMETER;
  switch (view) {
    case 'brief': return displayBrief(router, engine);
    case 'peer': return displayPeer(router, engine, words);
    case 'interface': return displayInterface(router, engine, words);
    case 'lsdb': return displayLsdb(engine, words);
    case 'routing': return displayRouting(engine);
    case 'abr-asbr': return displayBorderRouters(engine);
    case 'vlink': return displayVirtualLinks(router, engine);
  }
}

export function displayOspfOfProcess(router: Router, words: readonly string[]): string {
  const [processId, typed, ...rest] = words;
  if (!/^\d+$/.test(processId ?? '')) return VRP_WRONG_PARAMETER;
  const views = (Object.keys(OSPF_VIEWS) as OspfView[]).filter((view) => typed !== undefined && view.startsWith(typed.toLowerCase()));
  return views.length === 1 ? displayOspf(router, views[0], rest, Number(processId)) : VRP_WRONG_PARAMETER;
}
