import type { RIPVersions } from '../../../rip/RIPEngine';
import type { RedistributedSource } from './redistribution';
import type { BgpConfederation, BgpPrefixLimit } from '../../../bgp/BGPEngine';
import type { BgpBestPathPolicy } from '../../../bgp/bestPath';
import type { BgpConnectionMode, BgpLocalAs } from '../../../bgp/neighborOptions';
import type { ExternalSummary } from '../../../ospf/ExternalSummary';
import type { OspfKeyRing } from '../../../ospf/types';
import type { OspfPacing, OspfThrottle } from '../../../ospf/LsaPacing';
import { EIGRP_EXTERNAL_AD, EIGRP_INTERNAL_AD, type EigrpDefaultRouteExchange, type EigrpSeedMetric, type EigrpStubConfig, type EigrpSummary } from '../../../eigrp/EIGRPEngine';

export interface RoutedPrefix {
  readonly prefix: string;
  readonly mask: string;
}

export interface DynamicNetwork extends RoutedPrefix {
  readonly id: string;
  readonly area: string;
}

export interface RipInterfaceSettings {
  readonly name: string;
  readonly sendVersion: RIPVersions;
  readonly receiveVersion: RIPVersions;
  readonly authMode?: 'text' | 'md5';
  readonly authString?: string;
  readonly authKeychain?: string;
  readonly authKey?: { readonly id: number; readonly key: string };
}

export interface KeyChainPatch {
  readonly name: string;
  readonly keys: ReadonlyArray<{ readonly id: number; readonly key: string; readonly accept?: KeyLifetime; readonly send?: KeyLifetime }>;
}

export interface KeyLifetime {
  readonly fromMs: number;
  readonly untilMs: number;
}

export interface RipDatabaseRow {
  readonly code: 'R' | 'Rc' | 'Rs';
  readonly network: string;
  readonly nextHop?: string;
  readonly metric: number;
  readonly iface: string;
  readonly remainingSec?: number;
}

export interface RipConfiguration {
  readonly enabled: boolean;
  readonly version: 1 | 2;
  readonly networks: readonly RoutedPrefix[];
  readonly passiveInterfaces: readonly string[];
  readonly defaultInformationOriginate: boolean;
  readonly interfaces: readonly RipInterfaceSettings[];
  readonly redistribute: readonly RipRedistribution[];
  readonly autoSummary?: boolean;
  readonly addsHopOnReceipt?: boolean;
  readonly defaultRouteMap?: string;
  readonly distributions?: readonly RouteDistribution[];
}

export interface RipRedistribution extends RedistributedSource {
  readonly metric: number;
  readonly keepsMetric?: boolean;
}

export interface EigrpRedistribution {
  readonly source: string;
  readonly processId?: number;
  readonly match?: readonly string[];
  readonly metric?: EigrpSeedMetric;
  readonly routeMap?: string;
}

export interface EigrpInterfaceSettings {
  readonly name: string;
  readonly helloSec?: number;
  readonly holdSec?: number;
  readonly splitHorizon: boolean;
  readonly authentication?: { readonly key?: { readonly id: number; readonly key: string } };
  readonly summaries?: readonly EigrpSummary[];
}

export interface RouteDistribution {
  readonly direction: 'in' | 'out';
  readonly iface?: string;
  readonly source?: string;
  readonly filter: NamedRouteFilter;
}

export interface EigrpConfiguration {
  readonly enabled: boolean;
  readonly asn: number;
  readonly routerId?: string;
  readonly networks: ReadonlyArray<Pick<DynamicNetwork, 'prefix' | 'mask'>>;
  readonly passiveInterfaces: readonly string[];
  readonly autoSummary: boolean;
  readonly distance: { readonly internal: number; readonly external: number };
  readonly defaultInformation: EigrpDefaultRouteExchange;
  readonly defaultMetric?: EigrpSeedMetric;
  readonly redistribute: readonly EigrpRedistribution[];
  readonly interfaces: readonly EigrpInterfaceSettings[];
  readonly stub?: EigrpStubConfig;
  readonly staticNeighbors?: readonly { readonly address: string; readonly iface: string }[];
  readonly distributions?: readonly RouteDistribution[];
}

export interface OspfInterfaceSettings {
  readonly name: string;
  readonly iface: string;
  readonly cost: number;
  readonly helloIntervalSec: number;
  readonly deadIntervalSec: number;
  readonly priority: number;
  readonly networkType: string;
  readonly authentication: string;
  readonly md5Keys: readonly { readonly id: number; readonly key: string }[];
  readonly bfd: 'global' | 'enable' | 'disable';
  readonly costExplicit?: boolean;
  readonly authenticationKey?: string;
  readonly retransmitIntervalSec?: number;
  readonly transmitDelaySec?: number;
  readonly mtu?: number;
  readonly mtuIgnore?: boolean;
  readonly helloMultiplier?: number;
  readonly withholdsLsas?: boolean;
  readonly keyRing?: OspfKeyRing;
  readonly staticNeighbors?: readonly string[];
}

export interface OspfVirtualLinkSettings {
  readonly peer: string;
  readonly helloIntervalSec?: number;
  readonly deadIntervalSec?: number;
  readonly retransmitIntervalSec?: number;
  readonly transmitDelaySec?: number;
  readonly authentication: string;
  readonly authenticationKey?: string;
  readonly md5Keys: OspfInterfaceSettings['md5Keys'];
  readonly keyRing?: OspfKeyRing;
}

export interface OspfArea {
  readonly id: string;
  readonly type: string;
  readonly defaultCost?: number;
  readonly nssa?: {
    readonly noSummary: boolean; readonly redistributes: boolean; readonly originatesDefault?: { readonly metric?: number; readonly metricType?: 1 | 2 };
  };
  readonly ranges?: readonly (RoutedPrefix & { readonly advertise: boolean })[];
  readonly virtualLinks?: readonly OspfVirtualLinkSettings[];
  readonly prefixFilters?: { readonly in?: string; readonly out?: string };
}

export interface OspfRedistribution {
  readonly source: string;
  readonly processId?: number;
  readonly match?: readonly string[];
  readonly metric: number;
  readonly metricType: 1 | 2;
  readonly routeMap?: string;
  readonly tag?: number;
  readonly classfulOnly?: boolean;
}

export interface OspfConfiguration {
  readonly enabled: boolean;
  readonly routerId: string;
  readonly abrType: string;
  readonly referenceBandwidthMbit: number;
  readonly areas: readonly OspfArea[];
  readonly networks: readonly DynamicNetwork[];
  readonly interfaces: readonly OspfInterfaceSettings[];
  readonly bfd?: boolean;
  readonly passiveInterfaces: readonly string[];
  readonly defaultInformation: 'enable' | 'always' | 'disable';
  readonly defaultMetric: number;
  readonly defaultRoute?: { readonly metric: number; readonly metricType: 1 | 2; readonly routeMap?: string };
  readonly summaries?: readonly ExternalSummary[];
  readonly redistribute: readonly OspfRedistribution[];
  readonly distance?: { readonly intraArea?: number; readonly interArea?: number; readonly external?: number };
  readonly routerIdWaitsForRestart?: boolean;
  readonly electsAmongNetworks?: boolean;
  readonly spfThrottle?: { readonly delaySec: number; readonly holdSec: number };
  readonly pacing?: OspfProcessPacing;
  readonly distributeListIn?: string;
  readonly restart?: OspfRestartSettings;
}

export interface OspfRestartSettings {
  readonly mode: string;
  readonly periodSec: number;
  readonly onTopologyChange: boolean;
}

export type Ospf6Protection = import('../../../ospf/Ospfv3Authentication').Ospfv3Authentication;

export interface Ospf6Timers {
  readonly helloIntervalSec: number;
  readonly deadIntervalSec: number;
  readonly retransmitIntervalSec: number;
  readonly transmitDelaySec: number;
}

export interface Ospf6InterfaceSettings extends Ospf6Timers {
  readonly name: string;
  readonly iface: string;
  readonly area: string;
  readonly enabled: boolean;
  readonly cost: number;
  readonly priority: number;
  readonly networkType: string;
  readonly mtu: number;
  readonly mtuIgnore: boolean;
  readonly bfd: 'global' | 'enable' | 'disable';
  readonly protection?: Ospf6Protection;
  readonly withholdsLsas?: boolean;
  readonly neighbors: readonly {
    readonly address: string; readonly pollIntervalSec: number; readonly cost: number; readonly priority: number;
  }[];
}

export interface Ospf6VirtualLink extends Ospf6Timers {
  readonly securityHops?: number;
  readonly name: string;
  readonly peer: string;
  readonly protection?: Ospf6Protection;
}

export interface Ospf6Prefix {
  readonly network: string;
  readonly prefixLength: number;
}

export interface Ospf6Area {
  readonly id: string;
  readonly type: string;
  readonly summary: boolean;
  readonly defaultCost: number;
  readonly nssaDefault?: { readonly metric: number; readonly metricType: 1 | 2 };
  readonly nssaRedistributes: boolean;
  readonly ranges: readonly (Ospf6Prefix & { readonly advertise: boolean })[];
  readonly virtualLinks: readonly Ospf6VirtualLink[];
}

export type Ospf6Redistribution = OspfConfiguration['redistribute'][number] & { readonly includesConnected?: boolean };

export interface OspfProcessPacing extends OspfPacing {
  readonly arrivalMs?: number;
  readonly lsaThrottle?: OspfThrottle;
  readonly spfThrottle?: OspfThrottle;
}

export interface Ospf6Configuration {
  readonly pacing?: OspfProcessPacing;
  readonly distance?: OspfConfiguration['distance'];
  readonly routerId: string;
  readonly abrType: string;
  readonly referenceBandwidthMbit: number;
  readonly spfDelaySec: number;
  readonly spfHoldSec: number;
  readonly bfd: boolean;
  readonly logNeighbourChanges: boolean;
  readonly areas: readonly Ospf6Area[];
  readonly interfaces: readonly Ospf6InterfaceSettings[];
  readonly passiveInterfaces: readonly string[];
  readonly defaultInformation: {
    readonly mode: 'enable' | 'always' | 'disable'; readonly metric: number; readonly metricType: 1 | 2; readonly routeMap?: string;
  };
  readonly defaultMetric: number;
  readonly redistribute: readonly Ospf6Redistribution[];
  readonly restart?: OspfRestartSettings;
  readonly summaries: readonly (Ospf6Prefix & { readonly advertise: boolean; readonly tag: number })[];
}

export interface Ospf6InterfaceFacts {
  readonly name: string;
  readonly up: boolean;
  readonly interfaceId: number;
  readonly prefixes: readonly { readonly address: string; readonly prefixLength: number; readonly linkLocal: boolean }[];
  readonly areaId: string;
  readonly instanceId: number;
  readonly routerId: string;
  readonly networkType: string;
  readonly cost: number;
  readonly transmitDelay: number;
  readonly state: string;
  readonly priority: number;
  readonly designated?: { readonly routerId: string; readonly address: string };
  readonly backup?: { readonly routerId: string; readonly address: string };
  readonly helloInterval: number;
  readonly deadInterval: number;
  readonly retransmitInterval: number;
  readonly helloDueMs?: number;
  readonly neighbourCount: number;
  readonly adjacentCount: number;
}

export interface OspfNeighborFacts {
  readonly routerId: string;
  readonly priority: number;
  readonly state: string;
  readonly role: string;
  readonly deadInMs: number;
  readonly inGracePeriod: boolean;
  readonly address: string;
  readonly iface: string;
}

export interface Ospf6NeighborFacts {
  readonly routerId: string;
  readonly priority: number;
  readonly state: string;
  readonly role: string;
  readonly deadInMs: number;
  readonly inGracePeriod: boolean;
  readonly iface: string;
  readonly instanceId: number;
  readonly address: string;
  readonly areaId: string;
  readonly designatedRouter: string;
  readonly backupDesignatedRouter: string;
  readonly options: number;
  readonly summaryCount: number;
  readonly requestCount: number;
  readonly retransmissionCount: number;
}

export interface Ospf6StatusFacts {
  readonly routerId: string;
  readonly uptimeMs: number;
  readonly isAbr: boolean;
  readonly isAsbr: boolean;
  readonly spfDelaySec: number;
  readonly spfHoldSec: number;
  readonly externalLsaCount: number;
  readonly externalLsaChecksumSum: number;
  readonly lsaOriginated: number;
  readonly lsaReceived: number;
  readonly areas: readonly OspfStatusAreaFacts[];
}

export interface Ospf6TopologyRow {
  readonly routerId: string;
  readonly bits: string;
  readonly metric?: number;
  readonly nextHop?: string;
  readonly iface?: string;
}

export interface Ospf6RouteFacts {
  readonly prefix: string;
  readonly kind: 'connected' | import('../../../ospf/types').OSPFRouteType | 'discard';
  readonly metric: number;
  readonly externalMetric?: number;
  readonly areaId: string;
  readonly hops: readonly { readonly nextHop: string; readonly iface: string }[];
}

export interface NamedRouteFilter {
  readonly name: string;
  readonly permits: (network: string, mask: string) => boolean;
}

export interface BgpAggregationSettings {
  readonly asSet: boolean;
  readonly summaryOnly: boolean;
  readonly suppressMap?: string;
  readonly advertiseMap?: string;
  readonly attributeMap?: string;
}

export interface BgpAggregation extends RoutedPrefix, BgpAggregationSettings {}

export interface BgpIpv6Aggregation extends Ospf6Prefix, BgpAggregationSettings {}

export interface BgpNeighbour {
  readonly ipv6?: boolean;
  readonly ip: string;
  readonly remoteAs: number;
  readonly weight?: number;
  readonly shutdown?: boolean;
  readonly bfd?: boolean;
  readonly description?: string;
  readonly holdTimeSec?: number;
  readonly keepaliveSec?: number;
  readonly softReconfiguration?: boolean;
  readonly prefixListIn?: string;
  readonly prefixListOut?: string;
  readonly reflectorClient?: boolean;
  readonly routeMapIn?: string;
  readonly routeMapOut?: string;
  readonly activated?: boolean;
  readonly minHoldTimeSec?: number;
  readonly password?: string;
  readonly nextHopSelf?: boolean;
  readonly reflectsNextHopSelf?: boolean;
  readonly connectedOnly?: boolean;
  readonly hopLimit?: number;
  readonly distributeIn?: NamedRouteFilter;
  readonly distributeOut?: NamedRouteFilter;
  readonly asPathListIn?: string;
  readonly asPathListOut?: string;
  readonly prefixLimit?: BgpPrefixLimit;
  readonly originatesDefault?: { readonly routeMap?: string };
  readonly sendsCommunities?: boolean;
  readonly hidesPrivateAs?: 'removed' | 'replaced';
  readonly conditional?: { readonly advertiseMap: string; readonly watchedMap: string; readonly whenMissing: boolean; readonly everyPath: boolean };
  readonly advertisementIntervalSec?: number;
  readonly localAs?: BgpLocalAs;
  readonly securityHops?: number;
  readonly connectionMode?: BgpConnectionMode;
  readonly discoversPathMtu?: boolean;
  readonly gracefulRestart?: boolean;
}

export interface AsPathListPatch {
  readonly name: string;
  readonly rules: ReadonlyArray<{ readonly id: number; readonly action: 'permit' | 'deny'; readonly regexp: string }>;
}

export interface CommunityListPatch {
  readonly name: string;
  readonly kind: 'standard' | 'expanded';
  readonly rules: ReadonlyArray<{ readonly id: number; readonly action: 'permit' | 'deny'; readonly communities: readonly string[]; readonly regexp: string }>;
}

export interface RouteMapRulePatch {
  readonly id: number;
  readonly action: 'permit' | 'deny';
  readonly matchPrefixList?: string;
  readonly matchPrefixList6?: string;
  readonly matchAsPath?: string;
  readonly matchCommunity?: string;
  readonly setCommunity?: readonly string[];
  readonly setCommunityAdditive?: boolean;
  readonly setAsPath?: { readonly action: 'prepend' | 'replace'; readonly asns: readonly number[] };
  readonly setLocalPreference?: number;
  readonly setMetric?: number;
  readonly setWeight?: number;
}

export interface RouteMapPatch {
  readonly name: string;
  readonly rules: readonly RouteMapRulePatch[];
}

export interface BgpNetwork extends DynamicNetwork {
  readonly importCheck: boolean;
}

export interface BgpIpv6Family {
  readonly networks: readonly (Ospf6Prefix & { readonly routeMap?: string })[];
  readonly redistribute: readonly { readonly source: string; readonly processId?: number; readonly match?: readonly string[]; readonly metric?: number; readonly routeMap?: string }[];
  readonly aggregates?: readonly BgpIpv6Aggregation[];
}

export interface BgpConfiguration {
  readonly ipv6?: BgpIpv6Family;
  readonly dampening?: {
    readonly suppressLimit: number;
    readonly reuseLimit: number;
    readonly reachabilityHalfLifeMin: number;
    readonly unreachabilityHalfLifeMin: number;
    readonly maxSuppressMin: number;
  };
  readonly gracefulRestart?: { readonly restartTimeSec: number; readonly stalePathTimeSec: number; readonly endOnTimerOnly: boolean };
  readonly defaultLocalPreference?: number;
  readonly logsNeighborChanges?: boolean;
  readonly enabled: boolean;
  readonly asn: number;
  readonly routerId: string;
  readonly neighbours: readonly BgpNeighbour[];
  readonly fastExternalFailover: boolean;
  readonly clusterId?: string;
  readonly isolatesClients?: boolean;
  readonly networks: readonly (RoutedPrefix & Partial<Pick<BgpNetwork, 'importCheck'>> & { readonly routeMap?: string })[];
  readonly aggregates?: readonly BgpAggregation[];
  readonly bestPath?: BgpBestPathPolicy;
  readonly enforcesFirstAs?: boolean;
  readonly longestAsPath?: number;
  readonly confederation?: BgpConfederation;
  readonly distributeIn?: NamedRouteFilter;
  readonly distributeOut?: NamedRouteFilter;
  readonly redistribute: readonly BgpSourceRedistribution[];
  readonly originatesDefault?: boolean;
  readonly distance?: { readonly external: number; readonly internal: number };
}

export interface BgpSourceRedistribution extends RedistributedSource {
  readonly distributeOut?: NamedRouteFilter;
  readonly metric?: number;
}

export const BGP_DEFAULTS: BgpConfiguration = Object.freeze({
  enabled: false,
  asn: 0,
  routerId: '',
  neighbours: Object.freeze([]),
  fastExternalFailover: true,
  networks: Object.freeze([]),
  redistribute: Object.freeze([]),
});

export const EIGRP_DEFAULTS: EigrpConfiguration = Object.freeze({
  enabled: false,
  asn: 0,
  networks: Object.freeze([]),
  passiveInterfaces: Object.freeze([]),
  autoSummary: false,
  distance: Object.freeze({ internal: EIGRP_INTERNAL_AD, external: EIGRP_EXTERNAL_AD }),
  defaultInformation: Object.freeze({ accepts: true, advertises: true }),
  redistribute: Object.freeze([]),
  interfaces: Object.freeze([]),
});

export const RIP_DEFAULTS: RipConfiguration = Object.freeze({
  enabled: false,
  version: 2,
  interfaces: Object.freeze([]),
  networks: Object.freeze([]),
  passiveInterfaces: Object.freeze([]),
  defaultInformationOriginate: false,
  redistribute: Object.freeze([]),
});

export const OSPF_DEFAULTS: OspfConfiguration = Object.freeze({
  enabled: false,
  routerId: '',
  abrType: 'standard',
  referenceBandwidthMbit: 1000,
  areas: Object.freeze([]),
  networks: Object.freeze([]),
  interfaces: Object.freeze([]),
  passiveInterfaces: Object.freeze([]),
  defaultInformation: 'disable',
  defaultMetric: 10,
  redistribute: Object.freeze([]),
});

export interface BgpMessageTally {
  readonly received: number;
  readonly sent: number;
  readonly notificationsReceived: number;
  readonly notificationsSent: number;
}

export interface BgpPeerSummary {
  readonly address: string;
  readonly remoteAs: number;
  readonly state: string;
  readonly isUp: boolean;
  readonly uptimeSec: number;
  readonly prefixesReceived: number;
  readonly remoteRouterId: string;
  readonly messages: BgpMessageTally;
  readonly tableVersionSent: number;
  readonly prefixesAnnounced?: number;
  readonly prefixesInRib?: number;
  readonly routeMapIn?: string;
  readonly description?: string;
  readonly holdTimeSec?: number;
  readonly keepaliveSec?: number;
}


export interface BgpSummaryFacts {
  readonly routerId: string;
  readonly localAs: number;
  readonly tableVersion: number;
  readonly asPathEntries: number;
  readonly communityEntries: number;
  readonly neighbours: readonly BgpPeerSummary[];
}

export interface OspfLsaFacts {
  readonly lsType: number;
  readonly linkStateId: string;
  readonly advertisingRouter: string;
  readonly lsAge: number;
  readonly lsSequenceNumber: number;
  readonly checksum: number;
  readonly linkCount?: number;
  readonly route?: string;
  readonly metricType?: 1 | 2;
  readonly routeTag?: number;
}

export interface OspfAreaFacts {
  readonly areaId: string;
  readonly lsas: readonly OspfLsaFacts[];
}

export interface OspfDatabaseFacts {
  readonly routerId: string;
  readonly areas: readonly OspfAreaFacts[];
  readonly external: readonly OspfLsaFacts[];
}

export interface OspfStatusAreaFacts {
  readonly areaId: string;
  readonly interfaceCount: number;
  readonly activeInterfaceCount: number;
  readonly fullyAdjacentNeighbors: number;
  readonly authenticated: boolean;
  readonly spfRuns: number;
  readonly lsaCount: number;
  readonly lsaChecksumSum: number;
}

export interface OspfStatusFacts {
  readonly routerId: string;
  readonly externalLsaCount: number;
  readonly externalLsaChecksumSum: number;
  readonly nonDefaultExternalLsaCount: number;
  readonly lsaOriginated: number;
  readonly lsaReceived: number;
  readonly msSinceLastSpf: number | null;
  readonly gracefulRestart: boolean;
  readonly areas: readonly OspfStatusAreaFacts[];
}


export interface OspfInterfaceFacts {
  readonly name: string;
  readonly up: boolean;
  readonly ifindex: number;
  readonly mtu: number;
  readonly bandwidthMbit: number;
  readonly enabled: boolean;
  readonly address?: string;
  readonly prefixLength?: number;
  readonly broadcast?: string;
  readonly areaId: string;
  readonly routerId: string;
  readonly networkType: string;
  readonly cost: number;
  readonly transmitDelay: number;
  readonly state: string;
  readonly priority: number;
  readonly drRouterId?: string;
  readonly drAddress?: string;
  readonly bdrRouterId?: string;
  readonly bdrAddress?: string;
  readonly helloInterval: number;
  readonly deadInterval: number;
  readonly retransmitInterval: number;
  readonly passive: boolean;
  readonly neighbourCount: number;
  readonly adjacentCount: number;
}

export interface BgpAdvertisedRoutes {
  readonly routerId: string;
  readonly tableVersion: number;
  readonly routes: ReadonlyArray<{
    readonly nlri: { readonly network: string; readonly prefixLength: number };
    readonly attrs: {
      readonly origin: string;
      readonly asPath: readonly number[];
      readonly nextHop: string;
      readonly med?: number;
      readonly localPref?: number;
    };
  }>;
}
