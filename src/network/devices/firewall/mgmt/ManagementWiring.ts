import type { HttpMessage } from '@/network/http/semantics/types';
import type { VdomRoutes } from '../ha/HaRouteSync';
import type { IPv6DataPlane } from '../../router/IPv6DataPlane';
import type { EthernetFrame, IPv4Packet } from '../../../core/types';
import type { SystemClock } from '../../../core/SystemClock';
import type { SshHostKey, SshKeyAlgorithm } from '../../../protocols/ssh/SshHostKey';
import type { SshAlgorithmPreferences } from '../../../protocols/ssh/transport/SshTransport';
import type { UdpSendRequest } from '../../../layers/transport/UdpEgress';
import type { IEventBus } from '../../../../events/EventBus';
import type { IScheduler } from '../../../../events/Scheduler';
import type { TcpStack } from '../../../tcp/TcpStack';
import type { Port } from '../../../hardware/Port';
import type { VdomSessions } from '../ha/HaTypes';
import type { VdomContext } from '../vdom/VdomRegistry';
import type { CertificateStore } from '../vpn/CertificateStore';
import type { SslVpnTunnelHost } from '../vpn/SslVpnTunnels';
import type { SslVpnPortNeighbour } from '../vpn/SslVpnPortal';
import type { RemoteAuthOutcome } from '../auth/AuthPortal';
import { buildFirewallPortals, type FirewallPortals } from '../auth/FirewallPortals';
import { buildFirewallHa, type FirewallHa } from '../ha/FirewallHa';
import type { HaInterfaceStats } from '../ha/HaTypes';
import { buildFirewallNtp, type FirewallNtp } from './FirewallNtp';
import {
  CAPTURED_HTTP_PORT, CaptivePortalRedirect,
} from '../auth/CaptivePortalRedirect';
import {
  AdminHttpServer, type AdminHttpApp, type AdminServerCertificate,
} from './AdminHttpServer';
import {
  FirewallCliServer, type AdminLoginFacts, type ManagementCli, type ManagementDialect,
} from './FirewallCliServer';
import type { LoginBannerStage } from './LoginBanners';
import type { ManagementPorts } from './ManagementAccess';

export const HA_COMMAND_SOURCE = 'ha-cluster';

export interface ManagementHost {
  readonly deviceId: string;
  readonly deviceName: string;
  hostname(): string;
  bus(): IEventBus;
  now(): number;
  tcp(): TcpStack;
  vdom(name?: string): VdomContext;
  certificates(): CertificateStore;
  vdomOfClient(address: string): string;
  readonly sslVpnNeighbour: SslVpnPortNeighbour;
  sslVpnTunnelHost(vdom: string): Omit<SslVpnTunnelHost, 'random'>;
  remoteAuthenticate(
    vdom: string, server: string, user: string, password: string,
  ): Promise<RemoteAuthOutcome>;
  deliverSecondFactorCode(vdom: string, recipient: string, code: string): Promise<boolean>;
  serial(): string;
  cpuStates(): { user: number; nice: number; system: number; idle: number };
  memoryPercent(): number;
  conserveThresholdPercent(): number;
  deadMonitorsWeight(ifaces: readonly string[]): number;
  port(iface: string): Port | undefined;
  ports(): Port[];
  sendFrame(iface: string, frame: EthernetFrame): void;
  sendUdpDatagram(request: UdpSendRequest): boolean;
  systemClock(): SystemClock;
  scheduler(): IScheduler;
  sessions(): readonly VdomSessions[];
  routes(): readonly VdomRoutes[];
  ipv6DataPlane(): IPv6DataPlane;
  connectedRoutes(): ReadonlyArray<{ network: string; mask: string; iface: string }>;
  addressOf(iface: string): string | undefined;
  authenticated(iface: string, address: string): boolean;
  authRequiredByPolicy(): boolean;
  portalUsesHttps(): boolean;
  managementPorts(): ManagementPorts;
  sshIdentification(): string | undefined;
  sshAlgorithms(): SshAlgorithmPreferences;
  sshPasswordAllowed(): boolean;
  sshHostKeyAlgorithm(): SshKeyAlgorithm;
  sshHostKeys(): readonly SshHostKey[];
  createManagementCli(user: string, origin: string): ManagementCli | null;
  authenticateAdmin(user: string, password: string, source: string): boolean;
  adminReaches(user: string, localAddress: string): boolean;
  adminAcceptsPublicKey(user: string, material: string, source: string): boolean;
  leaveCluster(iface: string, ip: string, mask: string): string;
  setDevicePriority(priority: number): string;
  knownAdmin(user: string): boolean;
  refuseManagementSource(source: string): boolean;
  managementIdleTimeoutMs(user?: string): number | null;
  runningConfig(): string;
  onManagementLogin(session: AdminLoginFacts): void;
  onAdminLogout(user: string): void;
  onManagementAuthFailure(failure: AdminLoginFacts): void;
  loginBannerLines(stage: LoginBannerStage): readonly string[];
  managementDialect(): ManagementDialect;
  adminHttpsRedirect(): boolean;
  adminServerCertificate(): AdminServerCertificate | undefined;
  managementServedAnywhere(service: 'http' | 'https'): boolean;
  adminHttpApp(): AdminHttpApp | null;
  resolveName(name: string): string | null;
  routingVrfs?(): readonly number[];
  capturedAnswer?(client: { ip: string; port: number }, request: HttpMessage): Promise<HttpMessage> | null;
}

export interface ManagementServices {
  readonly portals: FirewallPortals;
  readonly ha: FirewallHa;
  readonly ntp: FirewallNtp;
  readonly captivePortal: CaptivePortalRedirect;
  readonly cli: FirewallCliServer;
  readonly admin: AdminHttpServer;
}

const LINK_DOWN_MEDIUM = '00';

function interfaceStatsOf(port: Port | undefined): HaInterfaceStats | undefined {
  if (!port) return undefined;
  const up = port.isConnected() && port.isOperationallyUp();
  const counters = port.getCounters();
  return {
    iface: port.getName(),
    medium: up ? `${port.getNegotiatedSpeed()}auto` : LINK_DOWN_MEDIUM,
    up,
    rx: {
      bytes: counters.bytesIn, packets: counters.framesIn,
      dropped: counters.dropsIn, errors: counters.errorsIn,
    },
    tx: {
      bytes: counters.bytesOut, packets: counters.framesOut,
      dropped: counters.dropsOut, errors: counters.errorsOut,
    },
  };
}

export function buildManagementServices(host: ManagementHost): ManagementServices {
  const portals = buildFirewallPortals({
    tcp: host.tcp(),
    now: () => host.now(),
    vdom: (name?: string) => host.vdom(name),
    certificates: () => host.certificates(),
    vdomOfClient: (address) => host.vdomOfClient(address),
    scheduler: () => host.scheduler(),
    sslVpnNeighbour: host.sslVpnNeighbour,
    sslVpnTunnelHost: (vdom) => host.sslVpnTunnelHost(vdom),
    remoteAuthenticate: (vdom, server, user, password) =>
      host.remoteAuthenticate(vdom, server, user, password),
    deliverSecondFactorCode: (vdom, recipient, code) => host.deliverSecondFactorCode(vdom, recipient, code),
  });

  const ha = buildFirewallHa({
    serial: () => host.serial(),
    hostname: () => host.hostname(),
    now: () => host.now(),
    sendFrame: (iface, frame) => { host.sendFrame(iface, frame); },
    port: (iface) => host.port(iface),
    sessions: () => host.sessions(),
    routes: () => host.routes(),
    ipv6DataPlane: () => host.ipv6DataPlane(),
    cpuStates: () => host.cpuStates(),
    memoryPercent: () => host.memoryPercent(),
    conserveThresholdPercent: () => host.conserveThresholdPercent(),
    deadMonitorsWeight: (ifaces) => host.deadMonitorsWeight(ifaces),
    interfaceStats: (iface) => interfaceStatsOf(host.port(iface)),
    authenticateAdmin: (admin, secret) =>
      host.authenticateAdmin(admin, secret, HA_COMMAND_SOURCE),
    runManagementCommand: (admin, line) =>
      host.createManagementCli(admin, HA_COMMAND_SOURCE)?.execute(line) ?? '',
    leaveCluster: (iface, ip, mask) => host.leaveCluster(iface, ip, mask),
    setDevicePriority: (priority) => host.setDevicePriority(priority),
  });

  const ntp = buildFirewallNtp({
    deviceId: host.deviceId,
    deviceName: host.deviceName,
    hostname: () => host.hostname(),
    port: (name) => host.port(name),
    ports: () => host.ports(),
    sendFrame: (name, frame) => { host.sendFrame(name, frame); },
    sendUdpDatagram: (request) => host.sendUdpDatagram(request),
    systemClock: () => host.systemClock(),
    scheduler: () => host.scheduler(),
    vrfs: () => host.routingVrfs?.() ?? [0],
    resolveName: (name) => host.resolveName(name),
    bus: () => host.bus(),
  });

  const admin = new AdminHttpServer({
    tcp: () => host.tcp(),
    ports: () => host.managementPorts(),
    httpsRedirect: () => host.adminHttpsRedirect(),
    serverCertificate: () => host.adminServerCertificate(),
    app: () => host.adminHttpApp(),
    capturePort: () => (captivePortal.isArmed() ? CAPTURED_HTTP_PORT : null),
    capturedResponse: (client, request) => host.capturedAnswer?.(client, request) ?? captivePortal.responseFor(client),
    servedAnywhere: (service) => host.managementServedAnywhere(service),
  });

  const captivePortal = new CaptivePortalRedirect({
    tcp: () => host.tcp(),
    portalPort: () => (host.portalUsesHttps() ? portals.ports().https : portals.ports().http),
    portalScheme: () => (host.portalUsesHttps() ? 'https' : 'http'),
    connectedRoutes: () => host.connectedRoutes(),
    addressOf: (iface) => host.addressOf(iface),
    authenticated: (iface, address) => host.authenticated(iface, address),
    authRequiredByPolicy: () => host.authRequiredByPolicy(),
    onArmedChanged: () => { admin.refresh(); },
  });

  const cli = new FirewallCliServer({
    tcp: () => host.tcp(),
    hostname: () => host.hostname(),
    ports: () => host.managementPorts(),
    createCli: (user, origin) => host.createManagementCli(user, origin),
    authenticate: (user, password, source) =>
      host.authenticateAdmin(user, password, source),
    acceptsPublicKey: (user, material, source) =>
      host.adminAcceptsPublicKey(user, material, source),
    adminReaches: (user, localAddress) => host.adminReaches(user, localAddress),
    knownAdmin: (user) => host.knownAdmin(user),
    refuseSource: (source) => host.refuseManagementSource(source),
    idleTimeoutMs: (user) => host.managementIdleTimeoutMs(user),
    sshIdentification: () => host.sshIdentification(),
    sshAlgorithms: () => host.sshAlgorithms(),
    sshPasswordAllowed: () => host.sshPasswordAllowed(),
    sshHostKeyAlgorithm: () => host.sshHostKeyAlgorithm(),
    sshHostKeys: () => host.sshHostKeys(),
    runningConfig: () => host.runningConfig(),
    onLogin: (session) => { host.onManagementLogin(session); },
    onLogout: (user) => { host.onAdminLogout(user); },
    onAuthFailure: (failure) => { host.onManagementAuthFailure(failure); },
    bannerLines: (stage) => host.loginBannerLines(stage),
    dialect: () => host.managementDialect(),
  });

  return Object.freeze({ portals, ha, ntp, captivePortal, cli, admin });
}

export function ipv4Claimed(
  captivePortal: CaptivePortalRedirect, iface: string, packet: IPv4Packet,
): boolean {
  return captivePortal.claims(iface, packet);
}
