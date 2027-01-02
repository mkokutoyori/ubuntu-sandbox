import { isNafInterface, vdomOfNaf } from '../nat/CrossFamilySession';
import { isSslVpnInterface, vdomOfSslVpnInterface } from '../vpn/SslVpnInterface';
import type { FirewallDns64Settings } from '../l3/FirewallDnsServer';
import { ShaperStore } from '../model/TrafficShaper';
import type { AddressObject } from '../model/AddressObject';
import type { IScheduler } from '@/events/Scheduler';
import type { ServiceObject } from '../model/ServiceObject';
import { ZoneTable } from '../model/ZoneTable';
import { ObjectStore } from '../model/ObjectStore';
import { PolicyStore } from '../model/PolicyStore';
import { NatPolicyStore } from '../nat/NatPolicyStore';
import { IpPoolAllocator } from '../nat/IpPool';
import type { RealServerPool } from '../nat/RealServerPool';
import type { FirewallNatEngine, FirewallNatEngineDeps } from '../nat/FirewallNatEngine';
import { RouteTable } from '../l3/RouteTable';
import { PolicyRouteTable } from '../l3/PolicyRouteTable';
import { SessionTtlTable } from '../session/SessionTtlTable';
import { SessionTable, type FirewallSession, type SessionCloseReason } from '../session/SessionTable';
import type { FlowDirection } from '../session/TcpStateMachine';
import type { SecurityRule } from '../model/SecurityRule';
import { ExpectedFlowTable } from '../session/ExpectedFlowTable';
import { PolicyEvaluator } from '../policy/PolicyEvaluator';
import { DosPolicyStore } from '../dos/DosPolicyStore';
import { DosSensor } from '../dos/DosSensor';
import { ScheduleStore } from '../model/ScheduleObject';
import type { TimeZone } from '../../../core/time/TimeZone';
import { FirewallLogStore, type FirewallLogRecord } from '../logging/FirewallLogStore';
import { LogSettings } from '../logging/LogSettings';
import { UtmProfileStore } from '../inspection/UtmProfiles';
import { IdentityTable } from '../identity/IdentityTable';
import { UserDirectory } from '../identity/UserDirectory';
import { IpsecTunnelTable, type Phase1Tunnel, type TunnelStatus } from '../vpn/IpsecTunnelTable';
import { CertificateStore } from '../vpn/CertificateStore';
import { PkiPeerStore } from '../vpn/PkiPeers';
import { OcspPolicyStore } from '../vpn/OcspPolicy';
import { CrlPolicyStore } from '../vpn/CrlPolicy';
import { IpsecConcentratorStore } from '../vpn/IpsecConcentratorStore';
import { seedFactoryCertificates } from '../vpn/FactoryCertificates';
import { NetworkOsCredentialStore } from '../../router/aaa/NetworkOsCredentialStore';
import type { ConnectedRoute } from '../l3/InterfaceTable';
import type { IEventBus } from '../../../../events/EventBus';

export type DeploymentMode = 'nat' | 'transparent';

export interface VdomSettings {
  opmode: DeploymentMode;
  centralNat: boolean;
  dns64?: FirewallDns64Settings;
  tcpSessionWithoutSyn: boolean;
  recordsDeniedSessions: boolean;
  strictSourceCheck: boolean;
  asymmetricRouting: { tcp: boolean; icmp: boolean };
  manageIP?: string;
  manageMask?: string;
  gateway?: string;
}

export interface VdomContext {
  readonly name: string;
  readonly zones: ZoneTable;
  readonly objects: ObjectStore;
  readonly policy: PolicyStore;
  readonly egressPolicy: PolicyStore;
  readonly localIn: PolicyStore;
  readonly localIn6: PolicyStore;
  readonly dos: DosPolicyStore;
  readonly dos6: DosPolicyStore;
  readonly dosSensor: DosSensor;
  readonly dosSensor6: DosSensor;
  readonly natPolicy: NatPolicyStore;
  readonly pools: IpPoolAllocator;
  readonly nat: FirewallNatEngine;
  readonly routes: RouteTable;
  readonly policyRoutes: PolicyRouteTable;
  readonly sessionTtl: SessionTtlTable;
  readonly sessions: SessionTable;
  readonly expectedFlows: ExpectedFlowTable;
  readonly evaluator: PolicyEvaluator;
  readonly schedules: ScheduleStore;
  readonly shapers: ShaperStore;
  readonly logs: FirewallLogStore;
  readonly logSettings: LogSettings;
  readonly utm: UtmProfileStore;
  readonly identities: IdentityTable;
  readonly users: UserDirectory;
  readonly tunnels: IpsecTunnelTable;
  readonly certificates: CertificateStore;
  readonly pkiPeers: PkiPeerStore;
  readonly ocsp: OcspPolicyStore;
  readonly crls: CrlPolicyStore;
  readonly ipsecConcentrators: IpsecConcentratorStore;
  readonly settings: VdomSettings;
}

export const ROOT_VDOM = 'root';

export interface VdomRegistryDeps {
  natEngine: (deps: FirewallNatEngineDeps) => FirewallNatEngine;
  policyRoutes?: () => PolicyRouteTable | undefined;
  readonly now: () => number;
  readonly monotonicNow: () => number;
  readonly onRoutesChanged?: (vdom: string, source: string | undefined) => void;
  readonly scheduler?: () => IScheduler;
  readonly timezone: () => TimeZone;
  readonly deviceId: string;
  readonly bus: () => IEventBus;
  readonly onTunnelInterface?: (vdom: string, tunnel: string, boundTo: string) => void;
  readonly onTunnelRemoved?: (vdom: string, tunnel: string) => void;
  readonly onTunnelStatus?: (vdom: string, tunnel: Phase1Tunnel, status: TunnelStatus) => void;
  readonly policyKeyedBy: 'zone' | 'interface';
  readonly implicitPolicy: 'deny-all' | 'security-level';
  readonly applicationShift: boolean;
  readonly maxGroupNesting: number;
  readonly resolveFqdn?: (fqdn: string) => readonly string[];
  readonly countryOf?: (candidate: string) => string | undefined;
  readonly observedNames?: (candidate: string) => readonly string[];
  readonly policyNamesZones?: boolean;
  readonly predefinedAddresses?: readonly AddressObject[];
  readonly predefinedServices?: readonly ServiceObject[];
  readonly connectedRoutes: (vdom: string) => readonly ConnectedRoute[];
  readonly interfaceForDestination: (vdom: string, address: string) => string | undefined;
  readonly isInterfaceUp: (iface: string) => boolean;
  readonly interfaceAddress: (iface: string) => string | undefined;
  readonly interfaceHasBoundPolicy: (iface: string) => boolean;
  readonly securityLevelOf: (vdom: string, zone: string) => number | undefined;
  readonly sameSecurityInterAllowed: () => boolean;
  readonly onSessionClosed: (
    vdom: string, session: FirewallSession, reason: SessionCloseReason) => void;
  readonly outlivesIdle?: (sessions: SessionTable, session: FirewallSession) => boolean;
  readonly onSessionTraffic: (session: FirewallSession, direction: FlowDirection, bytes: number) => void;
  readonly onPolicyHit: (rule: SecurityRule) => void;
  readonly onSessionCountChanged?: (count: number, created: boolean) => void;
  readonly realServerPool?: (name: string) => RealServerPool | undefined;
  readonly onLogRecord?: (record: FirewallLogRecord) => void;
  readonly tcpSessionWithoutSyn: boolean;
  readonly recordsDeniedSessions: boolean;
}

export class VdomAssignedInterfacesError extends Error {
  constructor(readonly vdom: string, readonly interfaces: readonly string[]) {
    super(`vdom '${vdom}' still owns ${interfaces.join(', ')}`);
    this.name = 'VdomAssignedInterfacesError';
  }
}

export class VdomRegistry {
  private readonly contexts = new Map<string, VdomContext>();
  private readonly interfaceOwner = new Map<string, string>();
  private savedLogsToCome = false;

  constructor(private readonly deps: VdomRegistryDeps) {
    this.create(ROOT_VDOM);
  }

  private logStoreOf(name: string): FirewallLogStore {
    const store = new FirewallLogStore(name, () => this.savedLogsToCome);
    const relay = this.deps.onLogRecord;
    if (relay) store.addSink(relay);
    return store;
  }

  awaitSavedLogs(): void {
    this.savedLogsToCome = true;
  }

  goOnFromSavedLogs(): void {
    this.savedLogsToCome = false;
  }

  create(name: string): VdomContext {
    const existing = this.contexts.get(name);
    if (existing) return existing;

    const created = this.build(name);
    this.contexts.set(name, created);
    return created;
  }

  get(name: string): VdomContext | undefined {
    return this.contexts.get(name);
  }

  require(name: string): VdomContext {
    return this.contexts.get(name) ?? this.create(name);
  }

  has(name: string): boolean {
    return this.contexts.has(name);
  }

  names(): readonly string[] {
    return Object.freeze([...this.contexts.keys()]);
  }

  all(): readonly VdomContext[] {
    return Object.freeze([...this.contexts.values()]);
  }

  remove(name: string): boolean {
    if (name === ROOT_VDOM || !this.contexts.has(name)) return false;

    const owned = this.interfacesOf(name);
    if (owned.length > 0) throw new VdomAssignedInterfacesError(name, owned);

    return this.contexts.delete(name);
  }

  assignInterface(iface: string, vdom: string): void {
    this.require(vdom);
    this.interfaceOwner.set(iface, vdom);
  }

  releaseInterface(iface: string): void {
    this.interfaceOwner.delete(iface);
  }

  vdomOfInterface(iface: string): string {
    const owner = this.interfaceOwner.get(iface);
    if (owner !== undefined) return owner;
    if (isNafInterface(iface)) return vdomOfNaf(iface);
    return isSslVpnInterface(iface) ? vdomOfSslVpnInterface(iface) : ROOT_VDOM;
  }

  interfacesOf(vdom: string): readonly string[] {
    const owned: string[] = [];
    for (const [iface, owner] of this.interfaceOwner) {
      if (owner === vdom) owned.push(iface);
    }
    return Object.freeze(owned);
  }

  contextOfInterface(iface: string): VdomContext {
    return this.require(this.vdomOfInterface(iface));
  }

  private build(name: string): VdomContext {
    const deps = this.deps;
    const settings: VdomSettings = {
      opmode: 'nat', centralNat: false,
      tcpSessionWithoutSyn: deps.tcpSessionWithoutSyn,
      recordsDeniedSessions: deps.recordsDeniedSessions,
      strictSourceCheck: false,
      asymmetricRouting: { tcp: false, icmp: false },
    };
    const zones = new ZoneTable();
    const objects = new ObjectStore({
      maxGroupNesting: deps.maxGroupNesting,
      resolveFqdn: (fqdn) => deps.resolveFqdn?.(fqdn) ?? [],
      now: deps.now,
      countryOf: (candidate) => deps.countryOf?.(candidate),
      observedNames: (candidate) => deps.observedNames?.(candidate) ?? [],
    });
    for (const object of deps.predefinedAddresses ?? []) objects.addAddress(object);
    for (const object of deps.predefinedServices ?? []) objects.addService(object);

    const policy = new PolicyStore();
    const egressPolicy = new PolicyStore();
    const localIn = new PolicyStore();
    const localIn6 = new PolicyStore();
    const dos = new DosPolicyStore();
    const dos6 = new DosPolicyStore();
    const natPolicy = new NatPolicyStore();
    const pools = new IpPoolAllocator(deps.now);
    const schedules = new ScheduleStore(deps.timezone);
    const shapers = new ShaperStore();

    const routes = new RouteTable({
      now: () => deps.monotonicNow(),
      onChanged: (source) => deps.onRoutesChanged?.(name, source),
      connectedRoutes: () => deps.connectedRoutes(name),
      interfaceForDestination: (address) => deps.interfaceForDestination(name, address),
      isInterfaceUp: (iface) => deps.isInterfaceUp(iface),
    });

    const expectedFlows = new ExpectedFlowTable();
    const sessions = new SessionTable({
      now: deps.now,
      scheduler: deps.scheduler,
      onTraffic: deps.onSessionTraffic,
      outlivesIdle: (session) => deps.outlivesIdle?.(sessions, session) === true,
      onCreated: () => deps.onSessionCountChanged?.(sessions.count(), true),
      onClosed: (session, reason) => {
        expectedFlows.forgetChildrenOf(session.id);
        if (session.translation !== undefined) nat.sessionEnded(session.translation);
        deps.onSessionClosed(name, session, reason);
        deps.onSessionCountChanged?.(sessions.count(), false);
      },
    });

    const identities = new IdentityTable({ now: this.deps.now });

    const evaluator = new PolicyEvaluator({
      objects,
      userOf: (address) => identities.lookup(address)?.user,
      userGroupsOf: (user) => {
        for (const identity of identities.list()) {
          if (identity.user === user) return identity.groups;
        }
        return [];
      },
      policyKeyedBy: deps.policyKeyedBy,
      policyNamesZones: deps.policyNamesZones,
      implicitPolicy: deps.implicitPolicy,
      intraZoneAllowed: (zone) => zones.getZone(zone)?.intraZoneAction === 'allow',
      applicationShift: deps.applicationShift,
      securityLevelOf: (zone) => deps.securityLevelOf(name, zone),
      interfaceHasBoundPolicy: deps.interfaceHasBoundPolicy,
      scheduleActive: (schedule, at) => schedules.activeAt(schedule, at),
      sameSecurityInterAllowed: deps.sameSecurityInterAllowed,
      now: deps.now,
      onHit: deps.onPolicyHit,
    });

    const nat = deps.natEngine({
      objects,
      policy: natPolicy,
      pools,
      interfaceAddress: deps.interfaceAddress,
    });
    if (deps.realServerPool) nat.setPoolResolver(deps.realServerPool);

    return Object.freeze({
      name,
      zones,
      objects,
      policy,
      egressPolicy,
      localIn,
      localIn6,
      dos,
      dos6,
      dosSensor: new DosSensor({ now: deps.now, sessions: () => sessions.view() }),
      dosSensor6: new DosSensor({ now: deps.now, sessions: () => sessions.view() }),
      natPolicy,
      pools,
      nat,
      routes,
      policyRoutes: this.deps.policyRoutes?.() ?? new PolicyRouteTable({ now: this.deps.now }),
      sessionTtl: new SessionTtlTable(),
      sessions,
      expectedFlows,
      evaluator,
      schedules,
      shapers,
      logs: this.logStoreOf(name),
      logSettings: new LogSettings(),
      utm: new UtmProfileStore(),
      identities,
      tunnels: new IpsecTunnelTable({
        now: this.deps.now,
        onInterfaceCreated: (tunnel, boundTo) =>
          this.deps.onTunnelInterface?.(name, tunnel, boundTo),
        onInterfaceRemoved: (tunnel) => this.deps.onTunnelRemoved?.(name, tunnel),
        onStatusChange: (tunnel, status) => this.deps.onTunnelStatus?.(name, tunnel, status),
      }),
      certificates: buildCertificateStore(this.deps.now()),
      pkiPeers: new PkiPeerStore(),
      ocsp: new OcspPolicyStore(),
      crls: new CrlPolicyStore(),
      ipsecConcentrators: new IpsecConcentratorStore(),
      users: new UserDirectory({
        credentials: new NetworkOsCredentialStore({
          deviceId: `${this.deps.deviceId}:${name}`,
          bus: this.deps.bus(),
          now: this.deps.now,
        }),
        now: this.deps.now,
      }),
      settings,
    });
  }
}

function buildCertificateStore(now: number): CertificateStore {
  const store = new CertificateStore();
  seedFactoryCertificates(store, now);
  return store;
}
