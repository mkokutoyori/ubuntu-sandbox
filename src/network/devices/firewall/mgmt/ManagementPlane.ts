import type { IPv4Packet } from '../../../core/types';
import type { SshAlgorithmPreferences } from '../../../protocols/ssh/transport/SshTransport';
import { withinMask, type AccessMatrix } from '../authz/AccessMatrix';
import {
  adminAcceptsPublicKey, adminHasNoPassword, adminTrustsSource, applyAdminAccount, authenticateAdmin,
  type AdminAccountDraft,
  type ApiPrincipal,
  type ApiUserDraft,
  authenticateApiKey,
} from '../identity/AdminAccounts';
import { PasswordHistory } from '../identity/PasswordHistory';
import type { AdminHttpServer } from './AdminHttpServer';
import type { FirewallCliServer } from './FirewallCliServer';
import {
  DEFAULT_MANAGEMENT_PORTS, MANAGEMENT_IDLE_TIMEOUT_MIN, ManagementLockout,
  serviceOnPort, tcpDestinationPort, withManagementPorts,
  type ManagementPorts,
} from './ManagementAccess';

export interface PasswordExpiryPolicy {
  readonly enabled: boolean;
  readonly days: number;
}

export interface ManagementSource {
  readonly network: string;
  readonly mask: string;
}

export const NO_PASSWORD_EXPIRY: PasswordExpiryPolicy =
  Object.freeze({ enabled: false, days: 0 });

const DAY_MS = 24 * 60 * 60 * 1000;

export class ManagementPlane {
  private readonly allowed = new Map<string, ReadonlySet<string>>();
  private readonly serviceSources = new Map<string, readonly ManagementSource[]>();
  private readonly secrets = new Map<string, string>();
  private readonly history = new PasswordHistory();
  private readonly lockout: ManagementLockout;
  private cliServer: FirewallCliServer | null = null;
  private adminServer: AdminHttpServer | null = null;
  private ports: ManagementPorts = DEFAULT_MANAGEMENT_PORTS;
  private idleTimeoutMin = MANAGEMENT_IDLE_TIMEOUT_MIN;
  private sshAlgorithmPreferences: SshAlgorithmPreferences = {};
  private httpsRedirect = true;
  private serverCertificate = 'self-sign';
  private expiry: PasswordExpiryPolicy = NO_PASSWORD_EXPIRY;
  private readonly now: () => number;

  constructor(private readonly access: AccessMatrix, now: () => number) {
    this.lockout = new ManagementLockout(now);
    this.now = now;
  }

  attachCliServer(server: FirewallCliServer): void {
    this.cliServer = server;
    server.refresh();
  }

  attachAdminServer(server: AdminHttpServer): void {
    this.adminServer = server;
    server.refresh();
  }

  adminHttpsRedirect(): boolean { return this.httpsRedirect; }

  setAdminHttpsRedirect(enabled: boolean): void {
    this.httpsRedirect = enabled;
  }

  adminServerCertificateName(): string { return this.serverCertificate; }

  setAdminServerCertificate(name: string): void {
    this.serverCertificate = name;
    this.adminServer?.refresh();
  }

  managementPorts(): ManagementPorts { return this.ports; }

  setManagementPorts(patch: Partial<ManagementPorts>): void {
    this.ports = withManagementPorts(this.ports, patch);
    this.cliServer?.refresh();
    this.adminServer?.refresh();
  }

  private adminSshPassword = true;

  sshPasswordAllowed(): boolean { return this.adminSshPassword; }

  setSshPasswordAllowed(allowed: boolean): void { this.adminSshPassword = allowed; }

  sshAlgorithms(): SshAlgorithmPreferences { return this.sshAlgorithmPreferences; }

  setSshAlgorithms(algorithms: SshAlgorithmPreferences): void {
    this.sshAlgorithmPreferences = algorithms;
  }

  idleTimeoutMs(user?: string): number {
    const profile = user === undefined ? undefined : this.access.getAdmin(user)?.profile;
    const override = profile === undefined ? undefined : this.access.getProfile(profile)?.idleTimeoutMin;
    return (override ?? this.idleTimeoutMin) * 60_000;
  }

  setIdleTimeout(minutes: number): void { this.idleTimeoutMin = minutes; }

  setLockout(threshold: number, durationSec: number): void {
    this.lockout.configure(threshold, durationSec);
  }

  lockoutTable(): ManagementLockout { return this.lockout; }

  setAllowedAccess(iface: string, services: readonly string[]): void {
    this.allowed.set(iface, new Set(services.map(s => s.toLowerCase())));
    this.adminServer?.refresh();
  }

  setServiceSources(service: string, iface: string, sources: readonly ManagementSource[]): void {
    this.serviceSources.set(`${service.toLowerCase()}@${iface}`, sources);
  }

  clearServiceSources(service: string, iface: string): void {
    this.serviceSources.delete(`${service.toLowerCase()}@${iface}`);
  }

  sourceAdmitted(service: string, iface: string, source: string): boolean {
    const declared = this.serviceSources.get(`${service.toLowerCase()}@${iface}`);
    if (declared === undefined) return true;
    return declared.some(entry => withinMask(source, entry.network, entry.mask));
  }

  allowsAccess(iface: string, service: string): boolean {
    if (this.allowed.size === 0) return true;
    return this.allowed.get(iface)?.has(service.toLowerCase()) ?? false;
  }

  servedAnywhere(service: string): boolean {
    if (this.allowed.size === 0) return true;
    for (const services of this.allowed.values()) {
      if (services.has(service.toLowerCase())) return true;
    }
    return false;
  }

  allowedAccessOn(iface: string): readonly string[] {
    return [...(this.allowed.get(iface) ?? [])];
  }

  isServicePort(port: number): boolean { return serviceOnPort(this.ports, port) !== undefined; }

  servesPort(iface: string, port: number): boolean {
    const service = serviceOnPort(this.ports, port);
    return service !== undefined && this.allowsAccess(iface, service);
  }

  servesSource(iface: string, port: number, source: string): boolean {
    const service = serviceOnPort(this.ports, port);
    return service !== undefined && this.allowsAccess(iface, service) && this.sourceAdmitted(service, iface, source);
  }

  admitsTcp(iface: string, packet: IPv4Packet): boolean {
    const port = tcpDestinationPort(packet);
    if (port === undefined) return true;

    const service = serviceOnPort(this.ports, port);
    if (service === undefined) return true;
    if (!this.allowsAccess(iface, service)) return false;
    if (!this.sourceAdmitted(service, iface, packet.sourceIP.toString())) return false;
    return this.trustedSource(packet.sourceIP.toString());
  }

  trustedSource(source: string): boolean {
    const names = this.access.adminNames();
    if (names.length === 0) return true;
    return names.some(name => adminTrustsSource(this.access, name, source));
  }

  refusesSource(source: string): boolean {
    return !this.trustedSource(source);
  }

  isLockedOut(user: string): boolean {
    return this.lockout.isLockedOut(user);
  }

  private secretMatches: (stored: string, typed: string) => boolean = (stored, typed) => stored === typed;

  setSecretMatcher(matches: (stored: string, typed: string) => boolean): void { this.secretMatches = matches; }

  removeAdmin(name: string): boolean {
    this.secrets.delete(name);
    return this.access.removeAdmin(name);
  }

  applyAdmin(admin: AdminAccountDraft): void {
    applyAdminAccount(this.access, this.secrets, admin, this.history, this.now());
  }

  private readonly apiUsers = new Map<string, ApiUserDraft>();

  applyApiUser(user: ApiUserDraft): void {
    this.apiUsers.set(user.name, user);
  }

  removeApiUser(name: string): void {
    this.apiUsers.delete(name);
  }

  authenticateApiKey(key: string, source: string, scheduleActive: (name: string) => boolean): ApiPrincipal | null {
    return authenticateApiKey(this.apiUsers, key, source, scheduleActive);
  }

  applyPasswordExpiry(policy: PasswordExpiryPolicy): void {
    this.expiry = policy;
  }

  passwordExpired(name: string): boolean {
    if (!this.expiry.enabled) return false;
    const changed = this.history.changedAt(name);
    if (changed === undefined) return false;
    return this.now() - changed >= this.expiry.days * DAY_MS;
  }

  passwordHistory(): PasswordHistory { return this.history; }

  authenticate(name: string, password: string, source?: string): boolean {
    return authenticateAdmin(this.access, this.secrets, name, password, source, this.secretMatches);
  }

  acceptsPublicKey(name: string, material: string, source: string): boolean {
    if (this.lockout.isLockedOut(name)) return false;
    return adminAcceptsPublicKey(this.access, name, material, source);
  }

  trustsSource(name: string, source: string): boolean {
    return adminTrustsSource(this.access, name, source);
  }

  login(user: string, password: string, source?: string): boolean {
    if (this.lockout.isLockedOut(user)) return false;
    const accepted = this.authenticate(user, password, source);
    if (accepted) this.lockout.recordSuccess(user);
    else this.lockout.recordFailure(user);
    return accepted;
  }

  requiresPasswordChange(name: string): boolean {
    return adminHasNoPassword(this.access, this.secrets, name)
      || this.passwordExpired(name);
  }

  failedLoginsOf(user: string): number { return this.lockout.failuresOf(user); }

  noteLogin(user: string): void { this.lockout.recordSuccess(user); }

  noteAuthFailure(user: string): void { this.lockout.recordFailure(user); }
}
