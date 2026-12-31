import { IPv6Address } from '../core/types';
import type {
  LSA, LSAHeader, LSAType, LSDBKey, OSPFAreaType, OSPFInterface, OSPFInterfaceOptions, OSPFNeighbor, OSPFPacketHeader,
  OSPFRouteEntry, OSPFv3ExternalLSA, OSPFv3HelloPacket, OSPFv3InterAreaPrefixLSA, OSPFv3InterAreaRouterLSA, OSPFv3Interface,
  OSPFv3InterfaceAddress, OSPFv3IntraAreaPrefixLSA, OSPFv3LinkLSA, OSPFv3NetworkLSA, OSPFv3Prefix, OSPFv3RouterLSA,
  OSPFv3RouterLink, SPFVertex,
} from './types';
import {
  OSPFV3_ALL_SPF_ROUTERS, OSPFV3_PREFIX_LA, OSPF_INFINITY_METRIC, OSPF_INITIAL_SEQUENCE_NUMBER, OSPF_MAX_AGE, OSPF_VERSION_3,
  announcedAsFull, areasEqual, isBackboneAreaId, makeLSDBKey, type GraceLSA,
} from './types';
import { OSPFV3_LSA_GRACE } from './GraceLsa';
import type { AdjacencyStanding, GracefulRestartRequest } from './GracefulRestart';
import {
  OSPFV3_UNSPECIFIED, computeOSPFv3LSAChecksum, ospfv3LsaLength, verifyOSPFv3LSAChecksum,
} from './Ospf3Wire';
import {
  OSPFv3SignalStore, makeReadonlyV3Observables, projectV3Interfaces, projectV3LsdbSummary, projectV3Neighbors, projectV3Runtime,
  type OSPFv3Observables,
} from './observables';
import { LinkStateEngine, type OspfDestination, type OspfPath, type OspfVirtualLink } from './LinkStateEngine';

export const OSPFV3_LSA_ROUTER = 0x2001;
export const OSPFV3_LSA_NETWORK = 0x2002;
export const OSPFV3_LSA_INTER_AREA_PREFIX = 0x2003;
export const OSPFV3_LSA_INTER_AREA_ROUTER = 0x2004;
export const OSPFV3_LSA_NSSA_EXTERNAL = 0x2007;
export const OSPFV3_LSA_EXTERNAL = 0x4005;
export const OSPFV3_LSA_LINK = 0x0008;
export const OSPFV3_LSA_INTRA_AREA_PREFIX = 0x2009;

const V6_BIT = 0x01;
const E_BIT = 0x02;
const N_BIT = 0x08;
const R_BIT = 0x10;
const ROUTER_LSA_ID = '0';
const HOST_PREFIX_BITS = 128;
const FALLBACK_LINK_LOCAL = 'fe80::1';

export interface OSPFv3InterfaceOptions extends Omit<OSPFInterfaceOptions, 'authType' | 'authKey' | 'md5Keys'> {
  ipAddress?: string;
}

type Unsealed<T extends LSA> = Omit<T, 'lsAge' | 'advertisingRouter' | 'lsSequenceNumber' | 'checksum' | 'length'>;

function networkPrefix({ address, prefixLen }: OSPFv3InterfaceAddress): string {
  return new IPv6Address(address).getNetworkPrefix(prefixLen).toString();
}

export class OSPFv3Engine extends LinkStateEngine {
  protected readonly version = OSPF_VERSION_3;
  protected readonly protocolName = 'OSPFv3';
  protected readonly lsaTypes = {
    router: OSPFV3_LSA_ROUTER,
    network: OSPFV3_LSA_NETWORK,
    interAreaPrefix: OSPFV3_LSA_INTER_AREA_PREFIX,
    interAreaRouter: OSPFV3_LSA_INTER_AREA_ROUTER,
    external: OSPFV3_LSA_EXTERNAL,
    nssaExternal: OSPFV3_LSA_NSSA_EXTERNAL,
  } as const;
  protected readonly allSpfRouters = OSPFV3_ALL_SPF_ROUTERS;
  protected readonly areaTypeOptions = E_BIT | N_BIT;
  protected readonly packetHeaderBytes = 16;
  protected readonly ddFixedBytes = 12;
  protected readonly defaultDestination = { network: OSPFV3_UNSPECIFIED, mask: '0' };
  protected readonly unspecifiedAddress = OSPFV3_UNSPECIFIED;

  private nextInterfaceId = 1;
  private readonly linkOf = new Map<LSDBKey, string>();
  private readonly linkStateIds = new Map<string, Map<string, number>>();
  private readonly passiveExceptions = new Set<string>();

  private readonly signalStore = new OSPFv3SignalStore();
  readonly observables: OSPFv3Observables = makeReadonlyV3Observables(this.signalStore);

  _refreshInterfaceSignal(): void {
    this.signalStore.interfaces.set(projectV3Interfaces(this.v3Interfaces()));
    this._refreshRuntimeSignal();
  }

  _refreshInterfaceNeighborSignals(): void {
    this.signalStore.neighbors.set(projectV3Neighbors(this.v3Interfaces()));
    this.signalStore.interfaces.set(projectV3Interfaces(this.v3Interfaces()));
  }

  _refreshNeighborInterfaceRuntimeSignals(): void {
    this._refreshInterfaceNeighborSignals();
    this._refreshRuntimeSignal();
  }

  _refreshLSDBSignal(): void {
    this.signalStore.lsdbSummary.set(projectV3LsdbSummary(this.lsdb));
  }

  _refreshRoutesSignal(): void {}

  _refreshRoutesAndRuntimeSignals(): void {
    this._refreshRuntimeSignal();
  }

  _refreshRuntimeSignal(): void {
    this.signalStore.runtime.set(projectV3Runtime({ running: this.running, interfaces: this.v3Interfaces() }));
  }

  protected refreshAllSignals(): void {
    this._refreshNeighborInterfaceRuntimeSignals();
    this._refreshLSDBSignal();
  }

  addArea(areaId: string, type: OSPFAreaType = 'normal'): void {
    const known = this.config.areas.has(areaId);
    const area = this.ensureArea(areaId);
    if (!known) area.type = type;
  }

  activateInterface(name: string, areaId: string, options?: OSPFv3InterfaceOptions): OSPFv3Interface {
    const linkLocal = options?.ipAddress ?? FALLBACK_LINK_LOCAL;
    const iface = this.enableInterface(name, linkLocal, '', areaId, options) as OSPFv3Interface;
    this.advertiseLink(iface);
    return iface;
  }

  protected override completeInterface(iface: OSPFInterface, options?: OSPFInterfaceOptions): void {
    const v3 = iface as OSPFv3Interface;
    v3.instanceId = options?.instanceId ?? 0;
    v3.interfaceId = options?.interfaceId ?? this.nextInterfaceId;
    v3.addresses = options?.addresses ?? [];
    v3.passive = this.passiveByConfiguration(iface.name);
    this.nextInterfaceId = Math.max(this.nextInterfaceId, v3.interfaceId) + 1;
  }

  setInterfaceAddresses(name: string, linkLocal: string, addresses: readonly OSPFv3InterfaceAddress[]): void {
    const iface = this.getInterface(name);
    if (!iface) return;
    const unchanged = iface.ipAddress === linkLocal && JSON.stringify(iface.addresses) === JSON.stringify(addresses);
    if (unchanged) return;
    iface.ipAddress = linkLocal;
    iface.addresses = addresses;
    if (iface.state === 'Down') return;
    this.advertiseLink(iface);
    this.originateRouterLSA(iface.areaId);
    if (iface.state === 'DR') this.originateNetworkPrefixes(iface);
  }

  override getInterface(name: string): OSPFv3Interface | undefined {
    return super.getInterface(name) as OSPFv3Interface | undefined;
  }

  override getInterfaces(): Map<string, OSPFv3Interface> {
    return super.getInterfaces() as Map<string, OSPFv3Interface>;
  }

  private v3Interfaces(): OSPFv3Interface[] {
    return [...this.getInterfaces().values()];
  }

  override interfaceUp(name: string): void {
    super.interfaceUp(name);
    const iface = this.getInterface(name);
    if (iface) this.advertiseLink(iface);
  }

  override deactivateInterface(name: string): void {
    const iface = this.getInterface(name);
    if (iface) this.forgetLink(iface);
    super.deactivateInterface(name);
  }

  private passiveByConfiguration(name: string): boolean {
    return this.config.passiveInterfaces.has(name)
      || (this.config.passiveInterfaceDefault === true && !this.passiveExceptions.has(name));
  }

  setPassiveInterfaceDefault(enabled: boolean): void {
    this.config.passiveInterfaceDefault = enabled;
    this.passiveExceptions.clear();
    for (const iface of this.v3Interfaces()) this.applyPassivity(iface);
  }

  activeDespiteDefault(): string[] {
    return [...this.passiveExceptions].sort();
  }

  override setPassiveInterface(name: string): void {
    this.config.passiveInterfaces.add(name);
    this.passiveExceptions.delete(name);
    const iface = this.getInterface(name);
    if (iface) this.applyPassivity(iface);
  }

  override removePassiveInterface(name: string): void {
    this.config.passiveInterfaces.delete(name);
    if (this.config.passiveInterfaceDefault) this.passiveExceptions.add(name);
    const iface = this.getInterface(name);
    if (iface) this.applyPassivity(iface);
  }

  private applyPassivity(iface: OSPFv3Interface): void {
    const passive = this.passiveByConfiguration(iface.name);
    if (iface.passive === passive) return;
    iface.passive = passive;
    if (iface.state !== 'Down') this.restartInterface(iface);
  }

  protected optionsFor(areaId: string): number {
    const external = !this.isStubbed(areaId) ? E_BIT : this.config.areas.get(areaId)?.type === 'nssa' ? N_BIT : 0;
    return V6_BIT | R_BIT | external;
  }

  protected composeGrace(iface: OSPFInterface, request: GracefulRestartRequest, sequence: number): GraceLSA {
    const lsa: GraceLSA = {
      lsAge: 0, options: 0, lsType: OSPFV3_LSA_GRACE, linkStateId: String((iface as OSPFv3Interface).interfaceId),
      advertisingRouter: this.config.routerId, lsSequenceNumber: sequence, checksum: 0, length: 0,
      gracePeriodSec: request.periodSec, reason: request.reason,
    };
    lsa.length = ospfv3LsaLength(lsa);
    return lsa;
  }

  protected adjacenciesOf(areaId: string, own: LSA): AdjacencyStanding[] {
    return (own as OSPFv3RouterLSA).links.flatMap((link) => {
      const peer = link.neighborRouterId;
      if (link.type !== 2) {
        const answers = this.lookupLSA(areaId, OSPFV3_LSA_ROUTER, ROUTER_LSA_ID, peer) as OSPFv3RouterLSA | undefined;
        const answered = answers?.links.some((back) => back.type === link.type && back.neighborRouterId === this.config.routerId);
        return [this.standingOf(peer, answered)];
      }
      const network = this.lookupLSA(areaId, OSPFV3_LSA_NETWORK, String(link.neighborInterfaceId), peer) as OSPFv3NetworkLSA | undefined;
      if (peer === this.config.routerId) return this.attachedStandings(network?.attachedRouters);
      return [this.standingOf(peer, network?.attachedRouters.includes(this.config.routerId))];
    });
  }

  protected override forgetDatabase(): void {
    super.forgetDatabase();
    this.linkOf.clear();
  }

  protected designationOf(party: { routerId: string }): string {
    return party.routerId;
  }

  protected helloFor(iface: OSPFInterface): OSPFv3HelloPacket {
    const { interfaceId, instanceId } = iface as OSPFv3Interface;
    return {
      type: 'ospf',
      version: OSPF_VERSION_3,
      packetType: 1,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      instanceId,
      interfaceId,
      priority: iface.priority,
      options: this.optionsFor(iface.areaId),
      helloInterval: this.announcedHelloInterval(iface),
      deadInterval: iface.deadInterval,
      designatedRouter: iface.dr,
      backupDesignatedRouter: iface.bdr,
      neighbors: Array.from(iface.neighbors.keys()),
    };
  }

  protected checksumOf(lsa: LSA): number {
    return computeOSPFv3LSAChecksum(lsa);
  }

  protected checksumHolds(lsa: LSA): boolean {
    return verifyOSPFv3LSAChecksum(lsa);
  }

  protected neighborFrom(iface: OSPFInterface, _srcIP: string, packet: OSPFPacketHeader): OSPFNeighbor | null {
    return iface.neighbors.get(packet.routerId) ?? null;
  }

  protected routerLsaId(): string {
    return ROUTER_LSA_ID;
  }

  protected override storeFor(lsType: LSAType, areaId: string): Map<LSDBKey, LSA> | undefined {
    if (lsType === OSPFV3_LSA_LINK) return this.linkStore();
    return super.storeFor(lsType, areaId);
  }

  protected override instanceKey(areaId: string, header: Pick<LSAHeader, 'lsType' | 'linkStateId' | 'advertisingRouter'>): string {
    return header.lsType === OSPFV3_LSA_LINK
      ? makeLSDBKey(header.lsType, header.linkStateId, header.advertisingRouter)
      : super.instanceKey(areaId, header);
  }

  private linkStore(): Map<LSDBKey, LSA> {
    this.lsdb.links ??= new Map();
    return this.lsdb.links as Map<LSDBKey, LSA>;
  }

  protected override stores(): Array<{ areaId: string; lsas: Map<LSDBKey, LSA> }> {
    return [...super.stores(), { areaId: this.backboneAreaId(), lsas: this.linkStore() }];
  }

  protected override carriesScope(iface: OSPFInterface, areaId: string, lsa: LSAHeader): boolean {
    if (lsa.lsType === OSPFV3_LSA_LINK) {
      return this.linkOf.get(makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter)) === iface.name;
    }
    return super.carriesScope(iface, areaId, lsa);
  }

  protected override databaseSummaryFor(iface: OSPFInterface): LSAHeader[] {
    const links = this.linkLSAsOn(iface.name).map((lsa) => this.extractHeader(lsa));
    return [...links, ...super.databaseSummaryFor(iface)];
  }

  override installLSA(areaId: string, lsa: LSA, onIface?: string): void {
    if (lsa.lsType === OSPFV3_LSA_LINK) {
      const key = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);
      const own = this.v3Interfaces().find((iface) => String(iface.interfaceId) === lsa.linkStateId)?.name;
      const link = onIface ?? (lsa.advertisingRouter === this.config.routerId ? own : undefined);
      if (link) this.linkOf.set(key, link);
    }
    super.installLSA(areaId, lsa, onIface);
    if (lsa.lsType !== OSPFV3_LSA_LINK || !onIface) return;
    const iface = this.getInterface(onIface);
    if (iface?.state === 'DR') this.originateNetworkPrefixes(iface);
  }

  private linkLSAsOn(ifaceName: string): OSPFv3LinkLSA[] {
    return [...this.linkStore()]
      .filter(([key]) => this.linkOf.get(key) === ifaceName)
      .map(([, lsa]) => lsa as OSPFv3LinkLSA);
  }

  linkCarrying(lsa: LSAHeader): string | undefined {
    return this.linkOf.get(makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter));
  }

  linkLSAsInArea(areaId: string): OSPFv3LinkLSA[] {
    return this.v3Interfaces().filter((iface) => areasEqual(iface.areaId, areaId)).flatMap((iface) => this.linkLSAsOn(iface.name));
  }

  getLinkLSA(ifaceName: string): OSPFv3LinkLSA | undefined {
    return this.linkLSAsOn(ifaceName).find((lsa) => lsa.advertisingRouter === this.config.routerId);
  }

  getRemoteLinkLSAs(ifaceName: string): OSPFv3LinkLSA[] {
    return this.linkLSAsOn(ifaceName).filter((lsa) => lsa.advertisingRouter !== this.config.routerId);
  }

  private forgetLink(iface: OSPFv3Interface): void {
    for (const lsa of this.linkLSAsOn(iface.name)) {
      const key = makeLSDBKey(lsa.lsType, lsa.linkStateId, lsa.advertisingRouter);
      this.cancelDeferredOrigination(this.instanceKey(iface.areaId, lsa));
      this.linkStore().delete(key);
      this.linkOf.delete(key);
    }
  }

  private seal<T extends LSA>(content: Unsealed<T>): T {
    const lsa = {
      ...content,
      lsAge: 0,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 0,
    } as unknown as T;
    lsa.length = ospfv3LsaLength(lsa);
    return lsa;
  }

  private advertiseLink(iface: OSPFv3Interface): void {
    if (iface.state === 'Down' || iface.networkType === 'loopback') return;
    this.originateLinkLSA(iface.name, iface.ipAddress, this.linkPrefixes(iface));
  }

  private linkPrefixes(iface: OSPFv3Interface): OSPFv3Prefix[] {
    return iface.addresses.map((entry) => ({
      prefix: networkPrefix(entry), prefixLen: entry.prefixLen, metric: 0, prefixOptions: 0,
    }));
  }

  originateLinkLSA(ifaceName: string, linkLocalAddress: string, prefixes: OSPFv3Prefix[] = []): OSPFv3LinkLSA {
    const iface = this.getInterface(ifaceName);
    if (!iface) throw new Error(`OSPFv3: ${ifaceName} is not an OSPFv3 interface`);
    return this.originateOwnLSA(iface.areaId, this.seal<OSPFv3LinkLSA>({
      lsType: OSPFV3_LSA_LINK,
      linkStateId: String(iface.interfaceId),
      priority: iface.priority,
      options: this.optionsFor(iface.areaId),
      linkLocalAddress,
      prefixes,
    }));
  }

  private isTransit(iface: OSPFInterface): boolean {
    if (iface.networkType !== 'broadcast' && iface.networkType !== 'nbma') return false;
    if (iface.state === 'DR') return this.hasFullNeighborOnInterface(iface);
    return announcedAsFull(iface.neighbors.get(iface.dr));
  }

  private routerLinksOf(iface: OSPFv3Interface): OSPFv3RouterLink[] {
    if (this.isTransit(iface)) {
      const own = iface.state === 'DR';
      return [{
        type: 2,
        metric: iface.cost,
        interfaceId: iface.interfaceId,
        neighborInterfaceId: own ? iface.interfaceId : iface.neighbors.get(iface.dr)?.interfaceId ?? 0,
        neighborRouterId: iface.dr,
      }];
    }
    if (iface.state !== 'PointToPoint') return [];
    return [...iface.neighbors.values()].filter((neighbor) => announcedAsFull(neighbor)).map((neighbor) => ({
      type: this.isVirtual(iface) ? 4 : 1,
      metric: iface.unicastNeighbors?.find((entry) => entry.address === neighbor.ipAddress)?.cost || iface.cost,
      interfaceId: iface.interfaceId,
      neighborInterfaceId: neighbor.interfaceId ?? 0,
      neighborRouterId: neighbor.routerId,
    }));
  }

  originateRouterLSA(areaId: string): OSPFv3RouterLSA {
    const attached = this.v3Interfaces().filter((iface) => areasEqual(iface.areaId, areaId) && iface.state !== 'Down');
    const virtual = isBackboneAreaId(areaId) ? [...this.virtualLinks.values()].map((link) => link.iface as OSPFv3Interface) : [];
    const lsa = this.originateOwnLSA(areaId, this.seal<OSPFv3RouterLSA>({
      lsType: OSPFV3_LSA_ROUTER,
      linkStateId: ROUTER_LSA_ID,
      options: this.optionsFor(areaId),
      flags: this.routerLsaFlags(areaId),
      links: [...attached, ...virtual].flatMap((iface) => this.routerLinksOf(iface)),
    }));
    this.originateIntraAreaPrefixLSA(areaId, attached.flatMap((iface) => this.routerPrefixesOf(iface)).concat(this.endpointPrefix(areaId)));
    return lsa;
  }

  private routerPrefixesOf(iface: OSPFv3Interface): OSPFv3Prefix[] {
    if (iface.networkType === 'loopback' || iface.networkType === 'point-to-multipoint') {
      return iface.addresses.map(({ address }) => this.hostPrefix(address));
    }
    if (this.isTransit(iface)) return [];
    return iface.addresses.map((entry) => ({
      prefix: networkPrefix(entry), prefixLen: entry.prefixLen, metric: iface.cost, prefixOptions: 0,
    }));
  }

  private hostPrefix(address: string): OSPFv3Prefix {
    return { prefix: address, prefixLen: HOST_PREFIX_BITS, metric: 0, prefixOptions: OSPFV3_PREFIX_LA };
  }

  private endpointPrefix(areaId: string): OSPFv3Prefix[] {
    if (![...this.virtualLinks.values()].some((link) => areasEqual(link.transitAreaId, areaId))) return [];
    const address = this.endpointAddress(areaId);
    return address ? [this.hostPrefix(address)] : [];
  }

  private endpointAddress(areaId: string): string | null {
    const carrier = this.v3Interfaces().find((iface) =>
      areasEqual(iface.areaId, areaId) && iface.state !== 'Down' && iface.addresses.length > 0);
    return carrier?.addresses[0].address ?? null;
  }

  originateIntraAreaPrefixLSA(areaId: string, prefixes: OSPFv3Prefix[] = []): OSPFv3IntraAreaPrefixLSA {
    const lsa = this.seal<OSPFv3IntraAreaPrefixLSA>({
      lsType: OSPFV3_LSA_INTRA_AREA_PREFIX,
      linkStateId: ROUTER_LSA_ID,
      options: 0,
      numPrefixes: prefixes.length,
      referencedLSType: OSPFV3_LSA_ROUTER,
      referencedLSId: ROUTER_LSA_ID,
      referencedAdvRouter: this.config.routerId,
      prefixes,
    });
    if (prefixes.length > 0) return this.originateOwnLSA(areaId, lsa);
    this.flushOwnLSA(areaId, OSPFV3_LSA_INTRA_AREA_PREFIX, ROUTER_LSA_ID);
    return lsa;
  }

  getIntraAreaPrefixLSA(areaId: string): OSPFv3IntraAreaPrefixLSA | undefined {
    return this.lookupLSA(areaId, OSPFV3_LSA_INTRA_AREA_PREFIX, ROUTER_LSA_ID, this.config.routerId) as
      OSPFv3IntraAreaPrefixLSA | undefined;
  }

  originateNetworkLSA(iface: OSPFInterface): OSPFv3NetworkLSA | null {
    const v3 = iface as OSPFv3Interface;
    if (iface.state !== 'DR' || !this.hasFullNeighborOnInterface(iface)) {
      this.flushNetworkLSA(iface);
      return null;
    }
    const lsa = this.originateOwnLSA(iface.areaId, this.seal<OSPFv3NetworkLSA>({
      lsType: OSPFV3_LSA_NETWORK,
      linkStateId: String(v3.interfaceId),
      options: this.optionsFor(iface.areaId),
      attachedRouters: [
        this.config.routerId,
        ...[...iface.neighbors.values()].filter((neighbor) => announcedAsFull(neighbor)).map((neighbor) => neighbor.routerId),
      ],
    }));
    this.originateNetworkPrefixes(v3);
    return lsa;
  }

  private originateNetworkPrefixes(iface: OSPFv3Interface): void {
    if (!this.hasFullNeighborOnInterface(iface)) return;
    const prefixes = new Map<string, OSPFv3Prefix>();
    for (const lsa of this.linkLSAsOn(iface.name)) {
      const own = lsa.advertisingRouter === this.config.routerId;
      if (!own && !announcedAsFull(iface.neighbors.get(lsa.advertisingRouter))) continue;
      for (const entry of lsa.prefixes) {
        prefixes.set(`${entry.prefix}/${entry.prefixLen}`, { ...entry, metric: 0 });
      }
    }
    const linkStateId = String(iface.interfaceId);
    if (prefixes.size === 0) {
      this.flushOwnLSA(iface.areaId, OSPFV3_LSA_INTRA_AREA_PREFIX, linkStateId);
      return;
    }
    this.originateOwnLSA(iface.areaId, this.seal<OSPFv3IntraAreaPrefixLSA>({
      lsType: OSPFV3_LSA_INTRA_AREA_PREFIX,
      linkStateId,
      options: 0,
      numPrefixes: prefixes.size,
      referencedLSType: OSPFV3_LSA_NETWORK,
      referencedLSId: linkStateId,
      referencedAdvRouter: this.config.routerId,
      prefixes: [...prefixes.values()],
    }));
  }

  protected flushNetworkLSA(iface: OSPFInterface): void {
    const linkStateId = String((iface as OSPFv3Interface).interfaceId);
    this.flushOwnLSA(iface.areaId, OSPFV3_LSA_NETWORK, linkStateId);
    this.flushOwnLSA(iface.areaId, OSPFV3_LSA_INTRA_AREA_PREFIX, linkStateId);
  }

  private linkStateIdFor(areaId: string, lsType: LSAType, destination: OspfDestination): string {
    const scope = `${areaId}|${lsType}`;
    const ids = this.linkStateIds.get(scope) ?? new Map<string, number>();
    this.linkStateIds.set(scope, ids);
    const key = `${destination.network}/${destination.mask}`;
    const id = ids.get(key) ?? ids.size;
    ids.set(key, id);
    return String(id);
  }

  originateSummaryLSA(intoAreaId: string, network: string, mask: string, metric: number): OSPFv3InterAreaPrefixLSA {
    return this.originateOwnLSA(intoAreaId, this.seal<OSPFv3InterAreaPrefixLSA>({
      lsType: OSPFV3_LSA_INTER_AREA_PREFIX,
      linkStateId: this.linkStateIdFor(intoAreaId, OSPFV3_LSA_INTER_AREA_PREFIX, { network, mask }),
      options: 0,
      metric,
      prefix: network,
      prefixLen: Number(mask),
      prefixOptions: 0,
    }));
  }

  originateASBRSummaryLSA(intoAreaId: string, asbrRouterId: string, metric: number): OSPFv3InterAreaRouterLSA {
    return this.originateOwnLSA(intoAreaId, this.seal<OSPFv3InterAreaRouterLSA>({
      lsType: OSPFV3_LSA_INTER_AREA_ROUTER,
      linkStateId: this.linkStateIdFor(intoAreaId, OSPFV3_LSA_INTER_AREA_ROUTER, { network: asbrRouterId, mask: '' }),
      options: this.optionsFor(intoAreaId),
      metric,
      destinationRouterId: asbrRouterId,
    }));
  }

  private external(
    areaId: string, lsType: OSPFv3ExternalLSA['lsType'], destination: OspfDestination,
    metric: number, metricType: 1 | 2, forwardingAddress: string, externalRouteTag = 0,
  ): OSPFv3ExternalLSA {
    return this.originateOwnLSA(areaId, this.seal<OSPFv3ExternalLSA>({
      lsType,
      linkStateId: this.linkStateIdFor(areaId, lsType, destination),
      options: 0,
      metricType,
      metric,
      prefix: destination.network,
      prefixLen: Number(destination.mask),
      prefixOptions: 0,
      forwardingAddress,
      externalRouteTag,
    }));
  }

  originateExternalLSA(
    network: string, mask: string, metric: number, metricType: 1 | 2 = 2, forwardingAddress: string = OSPFV3_UNSPECIFIED,
    externalRouteTag = 0,
  ): OSPFv3ExternalLSA {
    return this.external(this.backboneAreaId(), OSPFV3_LSA_EXTERNAL, { network, mask }, metric, metricType, forwardingAddress, externalRouteTag);
  }

  originateNSSAExternalLSA(
    areaId: string, network: string, mask: string, metric: number, metricType: 1 | 2 = 2,
    forwardingAddress: string = OSPFV3_UNSPECIFIED, externalRouteTag = 0,
  ): OSPFv3ExternalLSA {
    return this.external(areaId, OSPFV3_LSA_NSSA_EXTERNAL, { network, mask }, metric, metricType, forwardingAddress, externalRouteTag);
  }

  protected translateNSSAtoExternal(nssaLsa: LSA): OSPFv3ExternalLSA {
    const { metric, metricType, forwardingAddress, externalRouteTag } = nssaLsa as OSPFv3ExternalLSA;
    return this.external(
      this.backboneAreaId(), OSPFV3_LSA_EXTERNAL, this.destinationOf(nssaLsa), metric, metricType, forwardingAddress, externalRouteTag,
    );
  }

  protected flushExternalLSA(areaId: string, lsType: LSAType, destination: OspfDestination): void {
    this.flushOwnLSA(areaId, lsType, this.linkStateIdFor(areaId, lsType, destination));
  }

  protected destinationOf(lsa: LSA): OspfDestination {
    const { prefix, prefixLen } = lsa as OSPFv3ExternalLSA;
    return { network: prefix, mask: String(prefixLen) };
  }

  protected asbrDescribedBy(lsa: LSA): string {
    return (lsa as OSPFv3InterAreaRouterLSA).destinationRouterId;
  }

  protected virtualSourceAddress(transit: OSPFInterface): string {
    return this.endpointAddress(transit.areaId) ?? transit.ipAddress;
  }

  protected virtualPeerAddress(link: OspfVirtualLink): string | null {
    for (const lsa of this.prefixLSAsIn(link.transitAreaId)) {
      if (lsa.referencedAdvRouter !== link.peerRouterId || lsa.referencedLSType !== OSPFV3_LSA_ROUTER) continue;
      const host = lsa.prefixes.find((entry) => (entry.prefixOptions & OSPFV3_PREFIX_LA) !== 0);
      if (host) return host.prefix;
    }
    return null;
  }

  private prefixLSAsIn(areaId: string): OSPFv3IntraAreaPrefixLSA[] {
    const areaDB = [...this.lsdb.areas].find(([id]) => areasEqual(id, areaId))?.[1];
    return [...(areaDB?.values() ?? [])].filter((lsa): lsa is OSPFv3IntraAreaPrefixLSA =>
      lsa.lsType === OSPFV3_LSA_INTRA_AREA_PREFIX && lsa.lsAge < OSPF_MAX_AGE);
  }

  protected interfaceTowards(_nextHop: string): string | null {
    return null;
  }

  protected pathToAddress(address: string, routes: readonly OSPFRouteEntry[]): OspfPath | null {
    const target = new IPv6Address(address);
    const covering = routes
      .filter((route) => target.isInSameSubnet(new IPv6Address(route.network), Number(route.mask)))
      .sort((a, b) => Number(b.mask) - Number(a.mask))[0];
    if (covering) return { nextHop: covering.nextHop, iface: covering.iface, cost: covering.cost };
    const attached = this.v3Interfaces().find((iface) => iface.addresses.some((entry) =>
      target.isInSameSubnet(new IPv6Address(entry.address), entry.prefixLen)));
    return attached ? { nextHop: address, iface: attached.name, cost: 0 } : null;
  }

  protected routeInRange(routeNet: string, routeMask: string, rangeNet: string, rangeMask: string): boolean {
    return Number(routeMask) >= Number(rangeMask)
      && new IPv6Address(routeNet).isInSameSubnet(new IPv6Address(rangeNet), Number(rangeMask));
  }

  protected attachedStubRoutes(areaId: string): OSPFRouteEntry[] {
    return (this.getIntraAreaPrefixLSA(areaId)?.prefixes ?? []).map((entry) => ({
      network: entry.prefix,
      mask: String(entry.prefixLen),
      routeType: 'intra-area',
      areaId,
      nextHop: '',
      iface: this.v3Interfaces().find((iface) => iface.addresses.some((held) =>
        held.address === entry.prefix || networkPrefix(held) === entry.prefix))?.name ?? '',
      cost: entry.metric,
      advertisingRouter: this.config.routerId,
    }));
  }

  private static networkVertexId(advertisingRouter: string, interfaceId: string): string {
    return `${advertisingRouter}/${interfaceId}`;
  }

  private referencedVertex(lsa: OSPFv3IntraAreaPrefixLSA, tree: Map<string, SPFVertex>): SPFVertex | undefined {
    return lsa.referencedLSType === OSPFV3_LSA_NETWORK
      ? tree.get(LinkStateEngine.spfVertexKey('network', OSPFv3Engine.networkVertexId(lsa.referencedAdvRouter, lsa.referencedLSId)))
      : tree.get(lsa.referencedAdvRouter);
  }

  protected buildRoutesFromTree(areaId: string, tree: Map<string, SPFVertex>): OSPFRouteEntry[] {
    const routes: OSPFRouteEntry[] = [];
    for (const lsa of this.prefixLSAsIn(areaId)) {
      const vertex = this.referencedVertex(lsa, tree);
      if (!vertex?.outInterface) continue;
      for (const entry of lsa.prefixes) {
        routes.push({
          network: entry.prefix,
          mask: String(entry.prefixLen),
          routeType: 'intra-area',
          areaId,
          nextHop: vertex.nextHop ?? '',
          iface: vertex.outInterface,
          cost: vertex.distance + entry.metric,
          advertisingRouter: lsa.advertisingRouter,
        });
      }
    }
    if (!this.examinesSummariesOf(areaId)) return routes;
    for (const lsa of this.lsdb.areas.get(areaId)?.values() ?? []) {
      if (lsa.lsType !== OSPFV3_LSA_INTER_AREA_PREFIX || lsa.lsAge >= OSPF_MAX_AGE) continue;
      if (lsa.advertisingRouter === this.config.routerId) continue;
      const border = tree.get(lsa.advertisingRouter);
      const path = border ? this.pathToVertex(border) : null;
      const { metric } = lsa as OSPFv3InterAreaPrefixLSA;
      if (!path || path.cost + metric >= OSPF_INFINITY_METRIC) continue;
      routes.push({
        ...this.destinationOf(lsa),
        routeType: 'inter-area',
        areaId,
        nextHop: path.nextHop,
        iface: path.iface,
        cost: path.cost + metric,
        advertisingRouter: lsa.advertisingRouter,
      });
    }
    return routes;
  }

  protected addCandidatesFromVertex(
    vertex: SPFVertex, areaId: string, areaDB: Map<LSDBKey, LSA>, tree: Map<string, SPFVertex>, candidates: SPFVertex[],
  ): void {
    if (vertex.type === 'network') {
      this.addAttachedRouters(vertex, areaDB, tree, candidates);
      return;
    }
    for (const link of (vertex.lsa as OSPFv3RouterLSA).links) {
      const target = link.type === 2
        ? this.transitVertexFor(vertex, link, areaDB)
        : this.routerVertexFor(vertex, link, areaDB);
      if (target && !tree.has(LinkStateEngine.spfVertexKey(target.type, target.id))) this.addOrUpdateCandidate(candidates, target);
    }
  }

  private interfaceNumbered(interfaceId: number): OSPFv3Interface | undefined {
    return this.v3Interfaces().find((iface) => iface.interfaceId === interfaceId);
  }

  private transitVertexFor(vertex: SPFVertex, link: OSPFv3RouterLink, areaDB: Map<LSDBKey, LSA>): SPFVertex | null {
    const linkStateId = String(link.neighborInterfaceId);
    const lsa = areaDB.get(makeLSDBKey(OSPFV3_LSA_NETWORK, linkStateId, link.neighborRouterId)) as OSPFv3NetworkLSA | undefined;
    if (!lsa?.attachedRouters.includes(vertex.id)) return null;
    return {
      id: OSPFv3Engine.networkVertexId(link.neighborRouterId, linkStateId),
      type: 'network',
      distance: vertex.distance + link.metric,
      parent: vertex,
      lsa,
      nextHop: vertex.nextHop,
      outInterface: vertex.parent === null ? this.interfaceNumbered(link.interfaceId)?.name ?? null : vertex.outInterface,
    };
  }

  private routerVertexFor(vertex: SPFVertex, link: OSPFv3RouterLink, areaDB: Map<LSDBKey, LSA>): SPFVertex | null {
    const lsa = this.routerLsaOf(link.neighborRouterId, areaDB);
    if (!lsa?.links.some((back) => back.type === link.type && back.neighborRouterId === vertex.id)) return null;
    const direct = this.interfaceNumbered(link.interfaceId);
    const virtual = link.type === 4 && vertex.parent === null ? this.virtualPath(link.neighborRouterId) : null;
    const first = virtual ?? {
      nextHop: direct ? this.linkLocalOf(link.neighborRouterId, direct) : null, iface: direct?.name ?? null,
    };
    return {
      id: link.neighborRouterId,
      type: 'router',
      distance: vertex.distance + link.metric,
      parent: vertex,
      lsa,
      nextHop: vertex.parent === null ? first.nextHop : vertex.nextHop,
      outInterface: vertex.parent === null ? first.iface : vertex.outInterface,
    };
  }

  private addAttachedRouters(
    vertex: SPFVertex, areaDB: Map<LSDBKey, LSA>, tree: Map<string, SPFVertex>, candidates: SPFVertex[],
  ): void {
    const network = vertex.lsa as OSPFv3NetworkLSA;
    const attachedToRoot = vertex.parent?.parent === null;
    const iface = attachedToRoot && vertex.outInterface ? this.getInterface(vertex.outInterface) : undefined;
    for (const routerId of network.attachedRouters) {
      if (tree.has(routerId)) continue;
      const lsa = this.routerLsaOf(routerId, areaDB);
      const linksBack = lsa?.links.some((link) => link.type === 2 && link.neighborRouterId === network.advertisingRouter
        && String(link.neighborInterfaceId) === network.linkStateId);
      if (!lsa || !linksBack) continue;
      this.addOrUpdateCandidate(candidates, {
        id: routerId,
        type: 'router',
        distance: vertex.distance,
        parent: vertex,
        lsa,
        nextHop: iface ? this.linkLocalOf(routerId, iface) : vertex.nextHop,
        outInterface: vertex.outInterface,
      });
    }
  }

  private routerLsaOf(routerId: string, areaDB: Map<LSDBKey, LSA>): OSPFv3RouterLSA | undefined {
    return areaDB.get(makeLSDBKey(OSPFV3_LSA_ROUTER, ROUTER_LSA_ID, routerId)) as OSPFv3RouterLSA | undefined;
  }

  private linkLocalOf(routerId: string, iface: OSPFv3Interface): string | null {
    return this.getRemoteLinkLSAs(iface.name).find((lsa) => lsa.advertisingRouter === routerId)?.linkLocalAddress
      ?? iface.neighbors.get(routerId)?.ipAddress
      ?? null;
  }

  override shutdown(): void {
    super.shutdown();
    this.linkOf.clear();
    this.linkStateIds.clear();
  }
}
