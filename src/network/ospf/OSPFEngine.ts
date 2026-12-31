import type {
  ExternalLSA, LSA, LSAHeader, LSAType, LSDBKey, NSSAExternalLSA, NetworkLSA, OSPFHelloPacket, OSPFInterface,
  OSPFInterfaceOptions, OSPFNeighbor, OSPFPacket, OSPFRouteEntry, RouterLSA, RouterLSALink, SPFVertex, SummaryLSA, ASBRSummaryLSA,
} from './types';
import {
  OSPF_ALL_SPF_ROUTERS, OSPF_INFINITY_METRIC, OSPF_INITIAL_SEQUENCE_NUMBER, OSPF_MAX_AGE, OSPF_VERSION_2,
  announcedAsFull, areasEqual, isBackboneAreaId, makeLSDBKey, type GraceLSA,
} from './types';
import { GRACE_OPAQUE_ID, OSPFV2_LSA_OPAQUE_LINK, graceTlvBytes } from './GraceLsa';
import type { AdjacencyStanding, GracefulRestartRequest } from './GracefulRestart';
import { inSameSubnet, ipToUint32, networkAddress, wildcardMatches } from '../core/ip';
import {
  OspfSignalStore, makeReadonlyObservables, projectInterfaces, projectLsdbSummary, projectNeighbors, projectRoutes, projectRuntime,
  type OspfObservables,
} from './observables';
import { signOspfPacket, ospfDigestMatches } from './OspfCryptographicAuth';
import { computeOSPFLSAChecksum, verifyOSPFLSAChecksum } from './checksum';
import { LinkStateEngine, type OspfDestination, type OspfPath, type OspfVirtualLink } from './LinkStateEngine';

export { computeOSPFLSAChecksum, verifyOSPFLSAChecksum };
export type { OSPFSendCallback, RedistributedRoute } from './LinkStateEngine';

const E_BIT = 0x02;
const N_BIT = 0x08;
const O_BIT = 0x40;
const LSA_HEADER_BYTES = 20;

export class OSPFEngine extends LinkStateEngine {
  protected readonly version = OSPF_VERSION_2;
  protected readonly protocolName = 'OSPF';
  protected readonly lsaTypes = {
    router: 1, network: 2, interAreaPrefix: 3, interAreaRouter: 4, external: 5, nssaExternal: 7,
  } as const;
  protected readonly allSpfRouters = OSPF_ALL_SPF_ROUTERS.toString();
  protected readonly areaTypeOptions = E_BIT | N_BIT;
  protected readonly packetHeaderBytes = 24;
  protected readonly ddFixedBytes = 8;
  protected readonly defaultDestination = { network: '0.0.0.0', mask: '0.0.0.0' };
  protected readonly unspecifiedAddress = '0.0.0.0';

  private cryptoSequence = 0;
  /** Engine-private writable signal store. Read-only view exposed via `observables`. */
  private readonly signalStore = new OspfSignalStore();
  /** Read-only observables (neighbors, interfaces, LSDB summary, routes, runtime). */
  readonly observables: OspfObservables = makeReadonlyObservables(this.signalStore);

  // ─── Read-model refresh (driven by `SignalRefreshActor`) ──────────
  // The methods below are public-but-internal: they are part of the
  // contract between the engine and its bundled actors. They are
  // prefixed with `_` to signal that user code should never call them
  // directly — the reactive flow does it for you when an event is
  // published.

  /** [actor-API] Refresh the `neighbors` signal in isolation. */
  _refreshNeighborSignal(): void {
    this.rebuildNeighborSignal();
  }

  /** [actor-API] Refresh the `interfaces` signal in isolation. */
  _refreshInterfaceSignal(): void {
    this.rebuildInterfaceSignal();
  }

  /** [actor-API] Refresh both interface- and neighbor-derived signals. */
  _refreshInterfaceNeighborSignals(): void {
    this.rebuildInterfaceSignal();
    this.rebuildNeighborSignal();
  }

  /** [actor-API] Refresh neighbors + interfaces + runtime in one pass. */
  _refreshNeighborInterfaceRuntimeSignals(): void {
    this.rebuildNeighborSignal();
    this.rebuildInterfaceSignal();
    this.updateRuntimeSignal();
  }

  /** [actor-API] Refresh the `lsdbSummary` signal. */
  _refreshLSDBSignal(): void {
    this.rebuildLSDBSignal();
  }

  /** [actor-API] Refresh the `routes` signal. */
  _refreshRoutesSignal(): void {
    this.rebuildRoutesSignal();
  }

  /** [actor-API] Refresh routes + runtime stats after an SPF run. */
  _refreshRoutesAndRuntimeSignals(lastSpfDurationMs: number): void {
    this.rebuildRoutesSignal();
    this.updateRuntimeSignal({ lastSpfDurationMs });
  }

  /** [actor-API] Refresh the `runtime` signal. */
  _refreshRuntimeSignal(): void {
    this.updateRuntimeSignal();
  }

  // ─── Read-model refresh ─────────────────────────────────────────────
  // These thin wrappers delegate to the pure projection functions in
  // `observables.ts`. Keeping the engine free of projection logic
  // makes the projections trivially testable in isolation.

  protected refreshAllSignals(): void {
    this.rebuildLSDBSignal();
    this.rebuildNeighborSignal();
    this.rebuildInterfaceSignal();
    this.rebuildRoutesSignal();
    this.updateRuntimeSignal();
  }

  protected rebuildNeighborSignal(): void {
    this.signalStore.neighbors.set(projectNeighbors(this.interfaces.values()));
  }

  protected rebuildInterfaceSignal(): void {
    this.signalStore.interfaces.set(projectInterfaces(this.interfaces.values()));
  }

  protected rebuildLSDBSignal(): void {
    this.signalStore.lsdbSummary.set(projectLsdbSummary(this.lsdb));
  }

  protected rebuildRoutesSignal(): void {
    this.signalStore.routes.set(projectRoutes(this.ospfRoutes, this.spfLastRunAt));
  }

  protected updateRuntimeSignal(extra?: { lastSpfDurationMs?: number }): void {
    const lastSpfDurationMs =
      extra?.lastSpfDurationMs ?? this.signalStore.runtime.get().lastSpfDurationMs;
    this.signalStore.runtime.set(projectRuntime({
      running: this.running,
      spfRuns: this.spfRunCount,
      lastSpfKind: this.lastSPFType,
      lastSpfDurationMs,
      neighborChanges: this.neighborChangeCount,
    }));
  }

  protected override wireCopies(ifc: OSPFInterface | undefined, packet: OSPFPacket): OSPFPacket[] {
    const authType = ifc?.authType ?? 0;
    if (!ifc || authType === 0) return [{ ...structuredClone(packet), authType: 0, authKey: undefined }];
    if (authType === 1) return [{ ...structuredClone(packet), authType: 1, authKey: ifc.authKey }];
    const keys = [...(ifc.keyRing?.sendKeys() ?? ifc.md5Keys ?? [])].sort(([first], [second]) => second - first);
    if (keys.length === 0) return [];
    const sequence = this.nextCryptoSequence();
    const newestKeyId = keys[0][0];
    const everyNeighborUsesNewest = ifc.neighbors.size > 0
      && [...ifc.neighbors.values()].every((neighbor) => neighbor.authKeyId === newestKeyId);
    return (everyNeighborUsesNewest ? [keys[0]] : keys)
      .map(([keyId, secret]) => signOspfPacket(structuredClone(packet), keyId, secret, sequence));
  }

  protected nextCryptoSequence(): number {
    this.cryptoSequence = Math.max(this.cryptoSequence + 1, Math.floor(this.now() / 1000));
    return this.cryptoSequence;
  }

  protected override authenticationRejection(iface: OSPFInterface, packet: OSPFPacket): string | null {
    const localType = iface.authType ?? 0;
    if (localType !== (packet.authType ?? 0)) return 'type';
    if (localType === 1) return iface.authKey === packet.authKey ? null : 'key';
    if (localType !== 2) return null;
    const keyId = packet.authKeyId ?? -1;
    const secret = iface.keyRing === undefined ? iface.md5Keys?.get(keyId) : iface.keyRing.acceptedKey(keyId);
    if (secret === undefined) return 'key id';
    if (!ospfDigestMatches(packet, secret)) return 'digest';
    const lastSequence = iface.neighbors.get(packet.routerId)?.authSequence;
    if (lastSequence !== undefined && (packet.authSequence ?? 0) < lastSequence) return 'sequence';
    return null;
  }

  /**
   * Add a network statement: "network <network> <wildcard> area <areaId>"
   * This determines which interfaces participate in OSPF.
   */
  addNetwork(network: string, wildcard: string, areaId: string): void {
    const already = this.config.networks.some((n) =>
      n.network === network && n.wildcard === wildcard && areasEqual(n.areaId, areaId));
    if (!already) this.config.networks.push({ network, wildcard, areaId });
    this.ensureArea(areaId);
  }

  removeNetwork(network: string, wildcard: string, areaId: string): void {
    this.config.networks = this.config.networks.filter(
      n => !(n.network === network && n.wildcard === wildcard && areasEqual(n.areaId, areaId))
    );
  }

  activateInterface(
    name: string,
    ipAddress: string,
    mask: string,
    areaId: string,
    options?: OSPFInterfaceOptions,
  ): OSPFInterface {
    return this.enableInterface(name, ipAddress, mask, areaId, options);
  }

  private loopbacksAreFree = false;

  setLoopbacksAreFree(free: boolean): void { this.loopbacksAreFree = free; }

  protected optionsFor(areaId: string): number {
    if (!this.isStubbed(areaId)) return E_BIT;
    return this.config.areas.get(areaId)?.type === 'nssa' ? N_BIT : 0;
  }

  private opaqueCapability = true;

  setOpaqueCapability(capable: boolean): void { this.opaqueCapability = capable; }

  isOpaqueCapable(): boolean { return this.opaqueCapability; }

  protected override exchangesGrace(): boolean { return this.opaqueCapability; }

  protected override descriptionOptions(areaId: string): number {
    return this.optionsFor(areaId) | (this.opaqueCapability ? O_BIT : 0);
  }

  protected override takesGrace(neighbor: OSPFNeighbor): boolean {
    return this.opaqueCapability && neighbor.opaqueCapable !== false;
  }

  protected override learnCapabilities(neighbor: OSPFNeighbor, options: number): void {
    neighbor.opaqueCapable = (options & O_BIT) !== 0;
  }

  protected composeGrace(iface: OSPFInterface, request: GracefulRestartRequest, sequence: number): GraceLSA {
    const lsa: GraceLSA = {
      lsAge: 0, options: this.optionsFor(iface.areaId), lsType: OSPFV2_LSA_OPAQUE_LINK, linkStateId: GRACE_OPAQUE_ID,
      advertisingRouter: this.config.routerId, lsSequenceNumber: sequence, checksum: 0, length: 0,
      gracePeriodSec: request.periodSec, reason: request.reason, interfaceAddress: iface.ipAddress,
    };
    lsa.length = LSA_HEADER_BYTES + graceTlvBytes(lsa).length;
    return lsa;
  }

  protected adjacenciesOf(areaId: string, own: LSA): AdjacencyStanding[] {
    return (own as RouterLSA).links.flatMap((link) => {
      if (link.type === 1 || link.type === 4) {
        const peer = this.lookupLSA(areaId, this.lsaTypes.router, link.linkId, link.linkId) as RouterLSA | undefined;
        const answered = peer?.links.some((back) => back.type === link.type && back.linkId === this.config.routerId);
        return [this.standingOf(link.linkId, answered)];
      }
      if (link.type !== 2) return [];
      const network = [...(this.getAreaLSDB(areaId)?.values() ?? [])]
        .find((lsa) => lsa.lsType === this.lsaTypes.network && lsa.linkStateId === link.linkId) as NetworkLSA | undefined;
      if (link.linkId === link.linkData) return this.attachedStandings(network?.attachedRouters);
      const designated = this.getNeighbors().find((neighbor) => neighbor.ipAddress === link.linkId);
      return [this.standingOf(designated?.routerId, network?.attachedRouters.includes(this.config.routerId))];
    });
  }

  protected designationOf(party: { ipAddress: string }): string {
    return party.ipAddress;
  }

  protected helloFor(iface: OSPFInterface): OSPFHelloPacket {
    return {
      type: 'ospf',
      version: OSPF_VERSION_2,
      packetType: 1,
      routerId: this.config.routerId,
      areaId: iface.areaId,
      networkMask: this.isVirtual(iface) ? '0.0.0.0' : iface.mask,
      helloInterval: this.announcedHelloInterval(iface),
      options: this.optionsFor(iface.areaId),
      priority: iface.priority,
      deadInterval: iface.deadInterval,
      designatedRouter: iface.dr,
      backupDesignatedRouter: iface.bdr,
      neighbors: Array.from(iface.neighbors.keys()),
    };
  }

  protected checksumOf(lsa: LSA): number {
    return computeOSPFLSAChecksum(lsa);
  }

  protected checksumHolds(lsa: LSA): boolean {
    return verifyOSPFLSAChecksum(lsa);
  }

  protected neighborFrom(iface: OSPFInterface, srcIP: string): OSPFNeighbor | null {
    return [...iface.neighbors.values()].find((neighbor) => neighbor.ipAddress === srcIP) ?? null;
  }

  protected routerLsaId(): string {
    return this.config.routerId;
  }

  protected flushNetworkLSA(iface: OSPFInterface): void {
    this.flushOwnLSA(iface.areaId, 2, iface.ipAddress);
  }

  protected flushExternalLSA(areaId: string, lsType: LSAType, destination: OspfDestination): void {
    this.flushOwnLSA(areaId, lsType, destination.network);
  }

  protected destinationOf(lsa: LSA): OspfDestination {
    return { network: lsa.linkStateId, mask: (lsa as ExternalLSA).networkMask };
  }

  protected asbrDescribedBy(lsa: LSA): string {
    return lsa.linkStateId;
  }

  protected override describesOwnNetwork(lsa: LSAHeader): boolean {
    return lsa.lsType === 2 && [...this.interfaces.values()].some((iface) => iface.ipAddress === lsa.linkStateId);
  }

  protected virtualSourceAddress(transit: OSPFInterface): string {
    return transit.ipAddress;
  }

  protected virtualPeerAddress(_link: OspfVirtualLink, vertex: SPFVertex): string | null {
    const back = (vertex.lsa as RouterLSA).links.find((link) =>
      (link.type === 1 || link.type === 2) && link.linkId === vertex.parent?.id);
    return back?.linkData ?? null;
  }

  protected interfaceTowards(nextHop: string): string | null {
    return this.findIfaceForNextHop(nextHop);
  }

  protected pathToAddress(address: string, routes: readonly OSPFRouteEntry[]): OspfPath | null {
    const route = routes.find((candidate) => this.isInSameSubnet(address, candidate.network, candidate.mask));
    if (route) return { nextHop: route.nextHop, iface: route.iface, cost: route.cost };
    const attached = [...this.interfaces.values()].find((iface) => this.isInSameSubnet(address, iface.ipAddress, iface.mask));
    return attached ? { nextHop: address, iface: attached.name, cost: 0 } : null;
  }

  // ─── LSA Origination ──────────────────────────────────────────

  /**
   * Originate a Router-LSA (Type 1) for the given area.
   * RFC 2328 §12.4.1
   */
  originateRouterLSA(areaId: string): RouterLSA {
    const links: RouterLSALink[] = [];
    const flags = this.routerLsaFlags(areaId);

    // Generate links for each interface in this area
    for (const [, iface] of this.interfaces) {
      if (!areasEqual(iface.areaId, areaId)) continue;
      if (iface.state === 'Down') continue;

      if (iface.networkType === 'loopback') {
        // RFC 2328 §12.4.1.1 : une interface de bouclage est annoncée
        // comme un lien de type 3 dont le LinkID est SON ADRESSE et le
        // LinkData 255.255.255.255 — un hôte isolé, pas le sous-réseau.
        // C'est cela que signifie « treated as a stub Host », et c'est
        // ce qui fait qu'une loopback en /24 est vue en /32 par les
        // voisins tant qu'on n'a pas changé son type de réseau.
        links.push({
          linkId: iface.ipAddress,
          linkData: '255.255.255.255',
          type: 3,
          numTOS: 0,
          metric: this.loopbacksAreFree ? 0 : iface.cost,
        });
      } else if (iface.networkType === 'point-to-point') {
        // Add point-to-point link for each Full neighbor
        for (const [, neighbor] of iface.neighbors) {
          if (announcedAsFull(neighbor)) {
            links.push({
              linkId: neighbor.routerId,
              linkData: iface.ipAddress,
              type: 1, // Point-to-point
              numTOS: 0,
              metric: iface.cost,
            });
          }
        }
        // Stub network for the interface subnet
        const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
        links.push({
          linkId: networkAddr,
          linkData: iface.mask,
          type: 3, // Stub network
          numTOS: 0,
          metric: iface.cost,
        });
      } else {
        // Broadcast: Transit or Stub
        if (iface.state === 'DR' || iface.state === 'Backup' || iface.state === 'DROther') {
          const hasFullNeighbor = this.hasFullNeighborOnInterface(iface);
          if (hasFullNeighbor && iface.dr !== '0.0.0.0') {
            // Transit network
            links.push({
              linkId: iface.dr,
              linkData: iface.ipAddress,
              type: 2, // Transit network
              numTOS: 0,
              metric: iface.cost,
            });
          } else {
            // Stub network
            const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
            links.push({
              linkId: networkAddr,
              linkData: iface.mask,
              type: 3, // Stub network
              numTOS: 0,
              metric: iface.cost,
            });
          }
        } else if (iface.state === 'Waiting' || iface.state === 'Loopback') {
          // Waiting state (no neighbors yet) or Loopback: advertise as stub
          const networkAddr = this.computeNetwork(iface.ipAddress, iface.mask);
          links.push({
            linkId: networkAddr,
            linkData: iface.mask,
            type: 3, // Stub network
            numTOS: 0,
            metric: iface.cost,
          });
        }
      }
    }

    // Virtual link type 4 links (RFC 2328 §12.4.1.1) — only in backbone Router-LSA
    if (isBackboneAreaId(areaId)) {
      for (const [peerRouterId, vl] of this.virtualLinks) {
        const vlNeighbor = vl.iface.neighbors.get(peerRouterId);
        if (announcedAsFull(vlNeighbor)) {
          links.push({
            linkId: peerRouterId,
            linkData: vl.iface.ipAddress || '0.0.0.0',
            type: 4, // Virtual link
            numTOS: 0,
            metric: vl.iface.cost,
          });
        }
      }
    }

    const lsa: RouterLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 1,
      linkStateId: this.config.routerId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 24 + links.length * 12,
      flags,
      numLinks: links.length,
      links: links.map((link) => ({ ...link, metric: this.linkMetric(link.metric, link.type === 3) })),
    };

    return this.originateOwnLSA(areaId, lsa);
  }

  /**
   * Originate a Network-LSA (Type 2) — only if we are the DR.
   * RFC 2328 §12.4.2
   */
  originateNetworkLSA(iface: OSPFInterface): NetworkLSA | null {
    if (iface.state !== 'DR') {
      this.flushOwnLSA(iface.areaId, 2, iface.ipAddress);
      return null;
    }

    const attachedRouters: string[] = [this.config.routerId];

    for (const [, neighbor] of iface.neighbors) {
      if (announcedAsFull(neighbor)) {
        attachedRouters.push(neighbor.routerId);
      }
    }

    if (attachedRouters.length < 2) {
      this.flushOwnLSA(iface.areaId, 2, iface.ipAddress);
      return null;
    }

    const lsa: NetworkLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 2,
      linkStateId: iface.ipAddress,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 24 + attachedRouters.length * 4,
      networkMask: iface.mask,
      attachedRouters,
    };

    return this.originateOwnLSA(iface.areaId, lsa);
  }

  // ─── Type 3 Summary LSA (RFC 2328 §12.4.3) ────────────────────

  /**
   * Originate a Summary-LSA (Type 3) for an IP network into the given area.
   * Called by ABR to advertise intra-area routes from one area into another.
   * RFC 2328 §12.4.3
   */
  originateSummaryLSA(intoAreaId: string, network: string, mask: string, metric: number): SummaryLSA {
    const lsa: SummaryLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 3,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      // 20-byte header + 4 (networkMask) + 4 (TOS count 1B pad + 3B metric) = 28
      length: 28,
      networkMask: mask,
      metric: this.summaryMetric(metric),
    };
    return this.originateOwnLSA(intoAreaId, lsa);
  }

  // ─── Type 4 Summary ASBR LSA (RFC 2328 §12.4.4) ───────────────

  /**
   * Originate a Summary-LSA (Type 4) advertising an ASBR into the given area.
   * Called by ABR when it knows of an ASBR in an adjacent area.
   * RFC 2328 §12.4.4: Link State ID = ASBR Router ID, networkMask = 0.0.0.0.
   */
  originateASBRSummaryLSA(intoAreaId: string, asbrRouterId: string, metric: number): ASBRSummaryLSA {
    const lsa: ASBRSummaryLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 4,
      linkStateId: asbrRouterId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 28,
      networkMask: '0.0.0.0',
      metric: this.summaryMetric(metric),
    };
    return this.originateOwnLSA(intoAreaId, lsa);
  }

  // ─── Type 7 NSSA External LSA (RFC 3101) ───────────────────────

  /**
   * Originate an NSSA-External-LSA (Type 7) for an external route.
   * Only originated by ASBRs in NSSA areas.
   * RFC 3101 §2.4
   */
  originateNSSAExternalLSA(
    areaId: string,
    network: string,
    mask: string,
    metric: number,
    metricType: 1 | 2 = 2,
    forwardingAddress: string = '0.0.0.0',
    externalRouteTag = 0,
  ): NSSAExternalLSA {
    const lsa: NSSAExternalLSA = {
      lsAge: 0,
      // N-bit (0x08) set to indicate NSSA LSA; E-bit also set
      options: 0x08 | 0x02,
      lsType: 7,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      // Same structure as Type 5: 20-byte header + 16 bytes body = 36
      length: 36,
      networkMask: mask,
      metricType,
      metric,
      forwardingAddress,
      externalRouteTag,
    };
    return this.originateOwnLSA(areaId, lsa);
  }

  /**
   * Translate an NSSA-External-LSA (Type 7) into an AS-External-LSA (Type 5).
   * Called by the ABR with the highest Router ID when it receives a Type 7.
   * RFC 3101 §3.2: The ABR becomes the advertising router of the Type 5.
   */
  translateNSSAtoExternal(nssaLsa: NSSAExternalLSA): ExternalLSA {
    const lsa: ExternalLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 5,
      linkStateId: nssaLsa.linkStateId,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 36,
      networkMask: nssaLsa.networkMask,
      metricType: nssaLsa.metricType,
      metric: nssaLsa.metric,
      forwardingAddress: nssaLsa.forwardingAddress,
      externalRouteTag: nssaLsa.externalRouteTag,
    };
    return this.originateOwnLSA(this.backboneAreaId(), lsa);
  }

  /**
   * Originate an AS-External-LSA (Type 5) for a redistributed route.
   * Type 5 LSAs are AS-wide and stored in the external LSDB.
   * RFC 2328 §12.4.5
   */
  originateExternalLSA(
    network: string,
    mask: string,
    metric: number,
    metricType: 1 | 2 = 2,
    forwardingAddress: string = '0.0.0.0',
    externalRouteTag = 0,
  ): ExternalLSA {
    const lsa: ExternalLSA = {
      lsAge: 0,
      options: 0x02,
      lsType: 5,
      linkStateId: network,
      advertisingRouter: this.config.routerId,
      lsSequenceNumber: OSPF_INITIAL_SEQUENCE_NUMBER,
      checksum: 0,
      length: 36,
      networkMask: mask,
      metricType,
      metric: this.externalMetric(metric),
      forwardingAddress,
      externalRouteTag,
    };
    return this.originateOwnLSA(this.backboneAreaId(), lsa);
  }

  /**
   * Returns true when routeNet/routeMask is a subnet of (or equal to) rangeNet/rangeMask.
   * The range mask must be at least as general (shorter prefix) as the route mask.
   */
  protected routeInRange(
    routeNet: string, routeMask: string,
    rangeNet: string, rangeMask: string,
  ): boolean {
    const rMask    = ipToUint32(rangeMask);
    // Use >>> 0 after each & to stay in unsigned territory for comparison
    const rNet     = (ipToUint32(rangeNet)  & rMask) >>> 0;
    const route    = (ipToUint32(routeNet)  & rMask) >>> 0;
    const rMaskNum = ipToUint32(routeMask);
    // The range mask must be at least as long (more specific) as the range mask
    return route === rNet && ((rMaskNum & rMask) >>> 0) === rMask;
  }

  /**
   * Build intra-area + inter-area routes from a pre-computed SPF tree.
   * Used by both full SPF (fresh tree) and partial SPF (cached tree).
   */
  protected attachedStubRoutes(areaId: string): OSPFRouteEntry[] {
    const own = this.lookupLSA(areaId, 1, this.config.routerId, this.config.routerId) as RouterLSA | undefined;
    if (!own) return [];
    return own.links.filter((link) => link.type === 3).map((link) => ({
      network: link.linkId,
      mask: link.linkData,
      routeType: 'intra-area' as const,
      areaId,
      nextHop: '',
      iface: [...this.interfaces.values()].find((iface) => areasEqual(iface.areaId, areaId)
        && this.computeNetwork(iface.ipAddress, link.linkData) === link.linkId)?.name ?? '',
      cost: link.metric,
      advertisingRouter: this.config.routerId,
    }));
  }

  protected buildRoutesFromTree(areaId: string, tree: Map<string, SPFVertex>): OSPFRouteEntry[] {
    const routes: OSPFRouteEntry[] = [];
    const areaDB = this.lsdb.areas.get(areaId);
    if (!areaDB) return routes;

    // Intra-area routes from tree vertices
    for (const [id, vertex] of tree) {
      if (id === this.config.routerId) continue;

      if (vertex.type === 'router') {
        const rLSA = vertex.lsa as RouterLSA;
        for (const link of rLSA.links) {
          if (link.type === 3) { // Stub network
            const nextHop = vertex.nextHop || vertex.id;
            const outIface = vertex.outInterface || this.findIfaceForNextHop(nextHop);
            if (outIface) {
              routes.push({
                network: link.linkId,
                mask: link.linkData,
                routeType: 'intra-area',
                areaId,
                nextHop,
                iface: outIface,
                cost: vertex.distance + link.metric,
                advertisingRouter: rLSA.advertisingRouter,
              });
            }
          }
        }
      } else if (vertex.type === 'network') {
        const nLSA = vertex.lsa as NetworkLSA;
        const nextHop = vertex.nextHop || '';
        const outIface = vertex.outInterface || this.findIfaceForNextHop(nextHop);
        if (outIface) {
          const netAddr = this.computeNetwork(nLSA.linkStateId, nLSA.networkMask);
          routes.push({
            network: netAddr,
            mask: nLSA.networkMask,
            routeType: 'intra-area',
            areaId,
            nextHop,
            iface: outIface,
            cost: vertex.distance,
            advertisingRouter: nLSA.advertisingRouter,
          });
        }
      }
    }

    if (!this.examinesSummariesOf(areaId)) return routes;
    // Inter-area routes from Type 3 Summary LSAs (RFC 2328 §16.2)
    for (const [, lsa] of areaDB) {
      if (lsa.lsType !== 3) continue;
      const sumLsa = lsa as SummaryLSA;
      if (sumLsa.lsAge >= OSPF_MAX_AGE) continue;
      if (sumLsa.metric >= OSPF_INFINITY_METRIC) continue;
      if (sumLsa.advertisingRouter === this.config.routerId) continue;

      const abrVertex = tree.get(sumLsa.advertisingRouter);
      if (!abrVertex) continue;

      const totalCost = abrVertex.distance + sumLsa.metric;
      if (totalCost >= OSPF_INFINITY_METRIC) continue;

      const nextHop = abrVertex.nextHop || abrVertex.id;
      const outIface = abrVertex.outInterface || this.findIfaceForNextHop(nextHop);
      if (!outIface) continue;

      routes.push({
        network: sumLsa.linkStateId,
        mask: sumLsa.networkMask,
        routeType: 'inter-area',
        areaId,
        nextHop,
        iface: outIface,
        cost: totalCost,
        advertisingRouter: sumLsa.advertisingRouter,
      });
    }

    return routes;
  }

  protected addCandidatesFromVertex(
    vertex: SPFVertex,
    areaId: string,
    areaDB: Map<LSDBKey, LSA>,
    tree: Map<string, SPFVertex>,
    candidates: SPFVertex[],
  ): void {
    if (vertex.type === 'router') {
      const rLSA = vertex.lsa as RouterLSA;
      for (const link of rLSA.links) {
        if (link.type === 1) {
          // Point-to-point to another router
          const neighborKey = makeLSDBKey(1, link.linkId, link.linkId);
          const neighborLSA = areaDB.get(neighborKey) as RouterLSA | undefined;
          if (!neighborLSA) continue;
          if (tree.has(link.linkId)) continue;

          const newDist = vertex.distance + link.metric;
          const nextHop = vertex.distance === 0 ? this.getDirectNextHop(link.linkId) : vertex.nextHop;
          const outIface = vertex.distance === 0 ? this.findIfaceForNeighbor(link.linkId) : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: link.linkId,
            type: 'router',
            distance: newDist,
            parent: vertex,
            lsa: neighborLSA,
            nextHop: nextHop,
            outInterface: outIface,
          });
        } else if (link.type === 2) {
          // Transit network — look up Network-LSA
          const drIP = link.linkId;
          // Need to find the Network-LSA by link state ID (DR IP)
          let networkLSA: NetworkLSA | undefined;
          for (const [k, lsa] of areaDB) {
            if (lsa.lsType === 2 && lsa.linkStateId === drIP) {
              networkLSA = lsa as NetworkLSA;
              break;
            }
          }
          if (!networkLSA) continue;
          if (tree.has(OSPFEngine.spfVertexKey('network', drIP))) continue;

          const newDist = vertex.distance + link.metric;
          const nextHop = vertex.distance === 0 ? null : vertex.nextHop;
          const outIface = vertex.distance === 0 ? this.findIfaceByIP(link.linkData) : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: drIP,
            type: 'network',
            distance: newDist,
            parent: vertex,
            lsa: networkLSA,
            nextHop: nextHop,
            outInterface: outIface,
          });
        } else if (link.type === 4) {
          // Virtual link — only meaningful in backbone SPF (RFC 2328 §15)
          if (!isBackboneAreaId(areaId)) continue;
          const peerRouterId = link.linkId;
          const neighborKey = makeLSDBKey(1, peerRouterId, peerRouterId);
          const neighborLSA = areaDB.get(neighborKey) as RouterLSA | undefined;
          if (!neighborLSA) continue;
          if (tree.has(peerRouterId)) continue;

          const newDist = vertex.distance + link.metric;

          // Next-hop and outgoing interface: use the VL neighbor's known transit IP
          // and the transit area interface (from SPF cache or direct lookup).
          const nextHop = vertex.parent === null ? this.virtualPath(peerRouterId).nextHop : vertex.nextHop;
          const outIface = vertex.parent === null ? this.virtualPath(peerRouterId).iface : vertex.outInterface;

          this.addOrUpdateCandidate(candidates, {
            id: peerRouterId,
            type: 'router',
            distance: newDist,
            parent: vertex,
            lsa: neighborLSA,
            nextHop,
            outInterface: outIface,
          });
        }
      }
    } else if (vertex.type === 'network') {
      const nLSA = vertex.lsa as NetworkLSA;
      for (const routerId of nLSA.attachedRouters) {
        if (routerId === this.config.routerId) continue;
        if (tree.has(routerId)) continue;

        const routerKey = makeLSDBKey(1, routerId, routerId);
        const routerLSA = areaDB.get(routerKey) as RouterLSA | undefined;
        if (!routerLSA) continue;

        const newDist = vertex.distance + 0; // Network→Router cost is 0
        const nextHop = vertex.parent?.id === this.config.routerId
          ? this.getNextHopViaNetwork(routerId, nLSA)
          : vertex.nextHop;
        const outIface = vertex.outInterface;

        this.addOrUpdateCandidate(candidates, {
          id: routerId,
          type: 'router',
          distance: newDist,
          parent: vertex,
          lsa: routerLSA,
          nextHop: nextHop,
          outInterface: outIface,
        });
      }
    }
  }

  // ─── Helper methods for SPF ─────────────────────────────────────

  protected getDirectNextHop(neighborRouterId: string): string | null {
    for (const [, iface] of this.interfaces) {
      const neighbor = iface.neighbors.get(neighborRouterId);
      if (neighbor && announcedAsFull(neighbor)) {
        return neighbor.ipAddress;
      }
    }
    return null;
  }

  protected getNextHopViaNetwork(routerId: string, networkLSA: NetworkLSA): string | null {
    // The next hop is the router's interface IP on the network
    // We need to find the router's link data for this network
    for (const [, iface] of this.interfaces) {
      const neighbor = iface.neighbors.get(routerId);
      if (neighbor) return neighbor.ipAddress;
    }
    return null;
  }

  protected findIfaceForNeighbor(routerId: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (iface.neighbors.has(routerId)) return iface.name;
    }
    return null;
  }

  protected findIfaceByIP(ip: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (iface.ipAddress === ip) return iface.name;
    }
    return null;
  }

  protected findIfaceForNextHop(nextHop: string): string | null {
    for (const [, iface] of this.interfaces) {
      if (this.isInSameSubnet(nextHop, iface.ipAddress, iface.mask)) {
        return iface.name;
      }
    }
    return null;
  }

  protected computeNetwork(ip: string, mask: string): string {
    return networkAddress(ip, mask);
  }

  protected isInSameSubnet(ip1: string, ip2: string, mask: string): boolean {
    return inSameSubnet(ip1, ip2, mask);
  }

  /**
   * Check which interfaces match configured network statements.
   * Returns matching { interfaceName, areaId } pairs.
   */
  matchInterfaces(routerInterfaces: Array<{ name: string; ip: string; mask: string }>): Array<{ name: string; ip: string; mask: string; areaId: string }> {
    const matches: Array<{ name: string; ip: string; mask: string; areaId: string }> = [];

    for (const ri of routerInterfaces) {
      for (const net of this.config.networks) {
        if (this.wildcardMatch(ri.ip, net.network, net.wildcard)) {
          matches.push({ ...ri, areaId: net.areaId });
          break;
        }
      }
    }

    return matches;
  }

  protected wildcardMatch(ip: string, network: string, wildcard: string): boolean {
    return wildcardMatches(ip, network, wildcard);
  }
}
