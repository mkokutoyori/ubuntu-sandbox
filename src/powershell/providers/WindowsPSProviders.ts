/**
 * WindowsPSProviders — Device-backed implementation of PSProviders.
 *
 * Wraps a WindowsPC's managers (filesystem, services, processes, users) so the
 * PSInterpreter can read/write the same simulated state as the rest of the
 * device (and as the legacy PowerShellExecutor). Phase 1 of the executor →
 * interpreter migration: this lets the interpreter access device state via
 * its existing PSProviders DI bag instead of going through the legacy
 * string-based PowerShellExecutor.
 *
 * Network / event-log surfaces are partial — only the calls needed by the
 * core cmdlets that are already migrated. The rest throw `NotImplemented`
 * which the cmdlet layer treats as a fallback signal.
 */


import { taskLogonRefusal, type TaskLogon } from '@/network/devices/windows/ScheduledTaskLogon';
import type { IisBinding } from '@/network/devices/windows/server/iis/IisBindings';
import { WindowsLapsAdapter } from './WindowsLapsAdapter';
import { WSUS_PORT } from '@/network/devices/windows/server/wsus/WsusRole';
import { configureIntranetServer } from '@/network/devices/windows/updates/WindowsUpdatePolicy';
import type { CaInstallationInfo, CaInstallationResultInfo, PfxExportResult, PfxImportResult } from './PSProviders';
import { certToPem, fileTextToCert } from '@/network/pki/pem';
import { isSelfSigned, type X509Certificate } from '@/network/pki/X509Certificate';
import { decodePkcs12, encodePkcs12 } from '@/network/pki/der/Pkcs12Der';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import { systemRandom } from '@/crypto/random';
import { certificateThumbprint } from '@/network/pki/thumbprint';
import type { RouteRemovalFilter } from '@/network/devices/EndHost';
import type { DnsLookupFailure } from '@/network/devices/windows/dnsLookupFailure';
import type { DhcpFailoverChanges, DhcpFailoverRequest } from '@/network/devices/windows/server/dhcp/WindowsDhcpServerRole';
import { findWmiClass } from '@/network/devices/windows/WmiClasses';
import { isAceInheritFlag, type WindowsFileSystem } from '@/network/devices/windows/WindowsFileSystem';
import { CmdletRegistry } from '@/powershell/runtime/PSCmdletRegistry';
import { ACTIVE_DIRECTORY_CAPABILITY, RSAT_CAPABILITIES } from '@/powershell/cmdlets/core/rsatCapabilities';
import { OPENSSH_CAPABILITIES, installOpenSsh, openSshCapabilityNamed, openSshInstalled, removeOpenSsh } from '@/network/devices/windows/openSshCapabilities';
import type { WindowsPC } from '@/network/devices/WindowsPC';
import { ServiceControlError, type ServiceStartType } from '@/network/devices/windows/WindowsServiceManager';
import type { WindowsServer } from '@/network/devices/WindowsServer';
import type { DirectoryStore } from '@/network/devices/windows/server/ad/DirectoryStore';
import { MAIL_FOLDER_NAMES, type Mailbox as MailboxRecord } from '@/network/devices/windows/server/exchange/MailboxStore';
import { domainOf } from '@/network/smtp/relay';
import { PSRegistryProvider, WINDOWS_CLIENT_PRODUCT_IDENTITY, WINDOWS_SERVER_PRODUCT_IDENTITY, type RegistryValueType } from '@/network/devices/windows/PSRegistryProvider';
import type { RegistryAce, RegistryRight, RegistrySecurity } from '@/network/devices/windows/RegistryAccess';
import { PSEventLogProvider } from '@/network/devices/windows/PSEventLogProvider';
import {
  LOOPBACK_IFINDEX, toDisplayName, toPortName, formatLinkSpeedMbps, withWindowsZone,
} from '@/network/devices/windows/WindowsInterfaceNaming';
import { NO_MATCHING_INTERFACE } from '@/network/devices/windows/netIpAddress';
import { type DnsAnswerRow, type DnsCacheRow, dnsAnswerRowOf, dnsCacheRowsOf } from '@/network/devices/windows/dnsClientCache';
import { type NetPrefixPolicyRow, prefixPolicyRowsOf } from '@/network/devices/windows/netPrefixPolicy';
import { resolveAdapter, resolveAdapterPortName } from '@/network/devices/windows/netAdapter';
import {
  memberFailureReason, memberStatus, normaliseAdminMode, normaliseLacpTimer,
  normaliseLbAlgorithm, normaliseTeamingMode, teamStatus, type TeamMember,
} from '@/network/devices/windows/WindowsNicTeam';
import { IPAddress, IPv6Address, MACAddress, SubnetMask } from '@/network/core/types';
import type { NetNeighborPlan, NetNeighborState } from '@/network/devices/windows/netNeighbor';
import { isValidIPv4 } from '@/network/core/ip';
import { findHostByAddress } from '@/network/devices/linux/network/HostLookup';
import { INBOX_PRINTERS } from '@/network/devices/windows/installedPrinters';
import { discoverDc, rootDnOf } from '@/network/devices/windows/domain/DcHostnameDiscovery';
import { dialLdap } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import type { PSScriptBlock } from '@/powershell/parser/PSASTNode';
import type { ReplayAwait } from '@/powershell/nativeAsync';

/**
 * Map a Port's IPv4 provenance to the Windows PrefixOrigin/SuffixOrigin pair
 * reported by Get-NetIPAddress. The RFC 3927 link-local fallback (APIPA) is
 * WellKnown/Link, matching a real host that failed to reach a DHCP server.
 */
function mapV4Origin(origin: 'manual' | 'dhcp' | 'link-local'): { prefixOrigin: string; suffixOrigin: string } {
  switch (origin) {
    case 'dhcp':       return { prefixOrigin: 'Dhcp', suffixOrigin: 'Dhcp' };
    case 'link-local': return { prefixOrigin: 'WellKnown', suffixOrigin: 'Link' };
    default:           return { prefixOrigin: 'Manual', suffixOrigin: 'Manual' };
  }
}
import { probeEchoes } from '@/network/devices/windows/TestConnectionProbe';
import { JobProvider } from '@/powershell/providers/JobProvider';
import { WindowsDnsClientAdapter } from '@/powershell/providers/WindowsDnsClientAdapter';
import { generateSelfSignedCertificate } from '@/network/pki/SelfSignedCertificate';
import { WINDOWS_LOOPBACK_ROUTES, WINDOWS_LOOPBACK_ROUTES_V6, LOOPBACK_IFALIAS } from '@/network/devices/windows/WindowsLoopbackRoutes';
import type {
  PSProviders,
  IFileSystemProvider, IRegistryProvider, IServiceProvider, ServiceCredential,
  INetworkProvider, PingProbeOptions, IProcessProvider, IUserProvider, IEventLogProvider,
  IVpnProvider, IScheduledTaskProvider, IDiskProvider, IEnvironmentProvider,
  IRemotingProvider, RemoteConnectionRequest, RemoteRunspace, PSSessionEntry, ICapabilityProvider, CapabilityInfo,
  IRoleProvider, IBitLockerProvider, WindowsFeatureInfo,
  ISmbProvider, SmbShareInfo, SmbSessionInfo,
  IAdProvider, AdUserInfo, AdGroupInfo, AdComputerInfo, AdOrgUnitInfo, AdOpResult, AdSiteInfo,
  AdSubnetInfo, AdSiteLinkInfo, AdUpToDatenessVectorRowInfo,
  AdKdsRootKeyInfo, AdServiceAccountInfo,
  AdGenericObjectInfo, AdOptionalFeatureInfo, AddGroupMemberOptions, AdMemberLink, NetIPAddressOptions, NetIPAddressUpdate, NetRouteAttributes,
  AdAttributeSchemaInfo, AdObjectClassSchemaInfo, AdForestInfo, AdDomainInfo, AdTrustInfo,
  AdReplicationConnectionInfo, AdReplicationReport, AdReplicationScope, AdDomainControllerInfo, AdPasswordPolicyInfo, AdFineGrainedPasswordPolicyInfo, AdAccessRuleInfo, AdSecurityHeader,
  IComputerProvider, DomainMembershipInfo,
  IGpoProvider, GpoInfo, GpLinkOptions, GpRegistryValueInfo,
  IIisProvider, IisOpResult, WebsiteInfo, AppPoolInfo, NewAppPoolOptions, WebModuleInfo,
  IExchangeProvider, ExchangeOpResult, ExchangeServerInfo,
  MailboxOpResult, MailboxInfo, MailboxStatisticsInfo, MailFolderName,
  DistributionGroupInfo, GalEntryInfo, ReceiveConnectorInfo, SendConnectorInfo, TransportRuleInfo, QueueInfo, MailboxDatabaseCopyInfo, TransportServiceInfo, TransportServiceChange, MessageTrackingFilterInfo, MessageTrackingEntryInfo,
  ServiceHealthCheckInfo, MailflowTestResultInfo,
  IAdcsProvider, AdcsOpResult, CaTemplateInfo, CertificateRequestResultInfo,
  IPkiProvider, StoredCertificateInfo,
  IDfsProvider, DfsOpResult, DfsTargetInfo, DfsFolderInfo, DfsrSyncResultInfo,
  DfsReferralPriorityClassInfo, DfsrGroupInfoView, DfsrMembershipInfoView,
  IRdpProvider, RdpOpResult, RdpSessionInfo,
  IClusterProvider, ClusterOpResult, ClusterNodeInfo, ClusterPeerInfo, ClusterGroupInfo,
  IWsusProvider,
  IWindowsUpdateProvider,
  IPrintProvider, PrinterInfo, PrintOpResult, PrintJobInfo,
  ILicensingProvider, LicenseStateInfo,
  IDnsServerProvider, DnsOpResult, DnsZoneInfo, DnsRecordInfo, DnsDynamicUpdateMode, DnsRecordSpec, DnsForwarderInfo,
  DnsPrimaryZoneOptions, DnsPrimaryZoneChanges, DnsTransferPolicy, DnsCacheEntryInfo, DnsCacheSettings, DnsEdnsSettings, DnsGlobalNames, DnsServerSettingEntry, DnsServerSettingValue, DnsDiagnosticsChanges, DnsDiagnosticsEntry, ServerStatisticsSnapshot, DnsZoneStatisticsResult, ClientSubnetAction, ClientSubnetView, ResponseRateLimitingChanges, ResponseRateLimitingSettings, NewPolicy, PolicyChanges, PolicyView, DnsPolicyListResult, DnsZoneScopeListResult, RecursionScopeChanges, RecursionScopeView, GlobalQueryBlock, DnsRootHintInfo, DnsNotifyPolicy, DnsRecordOptions, DnsZoneAgingInfo, DnsScavengingInfo,
  IDhcpServerProvider, DhcpOpResult, DhcpScopeInfo, DhcpLeaseInfo,
  INpsProvider, NpsOpResult, NasClientInfo, NetworkPolicyInfo,
  ConnectionRequestPolicyConditionsInfo, ConnectionRequestPolicyInfo,
  DirEntry, FileSecurityDescription, ServiceInfo, ProcessInfo, UserInfo, GroupInfo, GroupMemberInfo, LocalUserChanges,
  NetAdapterEntry, AdapterStatisticsInfo, IPAddressInfo, RouteInfo, EventLogEntryInfo,
  NicTeamInfo, NicTeamMemberInfo, NicTeamNicInfo, NewNicTeamRequest, SetNicTeamRequest,
  ScheduledTaskInfo, DiskInfo, VolumeInfo, PartitionInfo, IWmiProvider,
  NeighborInfo,
} from '@/powershell/providers/PSProviders';
import { POWERSHELL_HOME, POWERSHELL_HOST_APPLICATION, type PSValue } from '@/powershell/runtime/PSEnvironment';
import type { AccountLockoutState } from '@/network/devices/windows/server/ad/adUser';
import type { AddsForestOptions } from '@/network/devices/windows/server/ad/adFunctionalLevels';
import type { GpoPermissionLevel } from '@/network/devices/windows/server/ad/gpoSecurity';
import type { GpInheritanceInfo, GpoPermissionInfo, GroupWriteOptions, OrgUnitWriteOptions, UserStateChanges, UserWriteOptions } from '@/network/devices/windows/server/ad/DirectoryStore';
import type { AdComputer, AdGroup, AdUser, Gpo } from '@/network/devices/windows/server/ad/AdTypes';
import { DEFAULT_LOCKOUT_POLICY, DEFAULT_PASSWORD_AGE_DAYS } from '@/network/devices/windows/server/ad/AdTypes';
import { UNREACHABLE, withRemoteDirectory, type DirectoryIdentity, type DirectoryServer, type DirectoryTarget } from './adRemoteDirectory';
import { reportingRefusals, type RemoteDirectoryStore } from '@/network/devices/windows/server/ad/RemoteDirectoryStore';
import { DirectoryRefusal } from '@/network/devices/windows/server/ad/ldap/RemoteDirectoryTree';
import { getForestForDomain } from '@/network/devices/windows/server/ad/forest/Forest';
import { LDAP_PORT } from '@/network/ldap/openldap/ldapUrl';
import { fsmoRoleNamed, operationMasterRoleHolder, type FsmoRole } from '@/network/devices/windows/server/ad/ldap/directoryOperations';
import {
  directoryNamingContexts, dsaDnsAlias, invocationGuid, ntdsSettingsDn, replicationLinks, serverObjectDn, serverObjectGuid, type ReplicationDirection,
} from '@/network/devices/windows/server/ad/replication/ReplicationNeighbors';
import { isGlobalCatalog } from '@/network/devices/windows/WinRepadmin';
import { PRIVILEGED_ACCESS_MANAGEMENT_FEATURE, TTL_WITHOUT_PAM_FEATURE } from '@/network/devices/windows/server/ad/adOptionalFeatures';
import type { NetIPAddressEntry } from '@/network/devices/windows/netIpAddress';
import {
  type NetRouteEntry, type NetRouteIdentity, type NetRouteUpdate,
  UNSPECIFIED_NEXT_HOP, netRouteKey,
} from '@/network/devices/windows/netRoute';
import {
  type NetFirewallRuleEntry, firewallRuleKey,
} from '@/network/devices/windows/netFirewallRule';
import type {
  FirewallProfileName, NetFirewallProfileRow,
} from '@/network/devices/windows/netFirewallProfile';
import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { expandHomePath } from './homePath';
import { probeTlsPeer } from '@/network/tls/tlsPeerProbe';
import type { ContinueRequest } from '@/powershell/credential/ChoicePrompt';
import { WINRM_CANNOT_CONNECT, WINRM_NAME_NOT_RESOLVED, WINRM_UNREACHABLE } from '@/network/devices/windows/server/winrm/WinRmClient';
import { WINRM_HTTP_PORT, WINRM_HTTPS_PORT, type WinRmListenerSettings, type WinRmTransport } from '@/network/devices/windows/WindowsWinRmConfig';
import { winRmConfigTree, winRmListenerContainer, type WinRmContainer } from '@/network/devices/windows/WinRmConfigTree';
import { decodeItems, encodeInvocation } from '@/powershell/remoting/RemoteInvocation';
import { NON_INTERACTIVE_HOST } from '@/powershell/cmdlets/confirmation';
import type { CredentialRequest } from '@/powershell/credential/CredentialRequest';
import { newGuid } from '@/powershell/runtime/newGuid';
import { WIN32_MESSAGES } from '@/network/devices/windows/Win32Messages';
import { shippedImagePath } from '@/network/devices/windows/WinPrograms';
import { directoryNotFoundMessage, DotNetIoError, fileNotFoundMessage, UnauthorizedAccessError } from '@/powershell/runtime/semantics/DotNetIoMessages';
import { powerShellModulePath } from '@/powershell/runtime/ModulePath';

function groupInfoOf(g: AdGroup): AdGroupInfo {
  return {
    sam: g.sam, dn: g.dn, name: g.name, sid: g.sid, scope: g.scope, category: g.category,
    properties: { ...g.properties }, members: [...g.members],
  };
}

function gpoInfoOf(gpo: Gpo, store: DirectoryStore): GpoInfo {
  return {
    id: gpo.id, name: gpo.name, description: gpo.description, links: gpo.links,
    createdAt: gpo.createdAt, modifiedAt: gpo.modifiedAt, versions: gpo.versions,
    domainName: store.dnsName, netbiosName: store.netbiosName, flags: gpo.flags, wmiFilter: gpo.wmiFilter,
  };
}

function computerInfoOf(c: AdComputer): AdComputerInfo {
  return {
    name: c.name, dn: c.dn, enabled: c.enabled, servicePrincipalNames: c.servicePrincipalNames,
    sam: c.sam, sid: c.sid, guid: c.guid, creatorSid: c.creatorSid, lastLogonDate: c.lastLogonDate,
  };
}

function userInfoOf(u: AdUser): AdUserInfo {
  return {
    guid: u.guid, commonName: u.commonName, memberOfDns: [...u.memberOfDns],
    sam: u.sam, upn: u.upn, dn: u.dn, sid: u.sid, enabled: u.enabled, memberOf: u.memberOf, fullName: u.fullName,
    department: u.department, title: u.title, emailAddress: u.emailAddress, passwordLastSet: u.passwordLastSet,
    passwordNeverExpires: u.passwordNeverExpires, servicePrincipalNames: u.servicePrincipalNames,
    profilePath: u.profilePath, homeDirectory: u.homeDirectory, homeDrive: u.homeDrive,
    properties: { ...u.properties }, flags: { ...u.flags },
    accountExpirationDate: u.accountExpirationDate,
    cannotChangePassword: u.cannotChangePassword, changePasswordAtLogon: u.changePasswordAtLogon,
    lastLogonDate: u.lastLogonDate,
  };
}

// ── Filesystem adapter ────────────────────────────────────────────────────

const DOTNET_IO_MESSAGES: ReadonlyArray<readonly [string | undefined, (path: string) => string]> = [
  [WIN32_MESSAGES.get(3), directoryNotFoundMessage],
  [WIN32_MESSAGES.get(2), fileNotFoundMessage],
];

function dotNetIoMessage(absPath: string, win32Error: string | undefined): string {
  if (win32Error === undefined) return directoryNotFoundMessage(absPath);
  const translated = DOTNET_IO_MESSAGES.find(([win32]) => win32 === win32Error);
  return translated === undefined ? win32Error : translated[1](absPath);
}

function dotNetIoError(absPath: string, win32Error: string | undefined): Error {
  if (win32Error === WIN32_MESSAGES.get(5)) return new UnauthorizedAccessError(absPath);
  const translated = DOTNET_IO_MESSAGES.some(([win32]) => win32 === win32Error);
  const failure = translated || win32Error === undefined ? null : DotNetIoError.fromWin32(win32Error, absPath);
  return failure ?? new Error(dotNetIoMessage(absPath, win32Error));
}

class WindowsFileSystemAdapter implements IFileSystemProvider {
  constructor(private readonly pc: WindowsPC) {}

  private fs() { return this.pc.currentFileSystem(); }

  exists(path: string): boolean {
    return this.fs().exists(this.abs(path));
  }
  readFile(path: string): string {
    const abs = this.abs(path);
    const r = this.fs().readFile(abs);
    if (!r.ok) throw dotNetIoError(abs, r.error);
    return r.content ?? '';
  }
  tailFile(path: string, lines: number): string[] {
    const all = this.readFile(path).split(/\r?\n/);
    return all.slice(Math.max(0, all.length - lines));
  }
  writeFile(path: string, content: string): void {
    const abs = this.abs(path);
    const r = this.fs().createFile(abs, content);
    if (!r.ok) throw dotNetIoError(abs, r.error);
  }
  appendFile(path: string, content: string): void {
    const abs = this.abs(path);
    if (!this.fs().exists(abs)) {
      this.writeFile(path, content);
      return;
    }
    const r = this.fs().appendFile(abs, content);
    if (!r.ok) throw dotNetIoError(abs, r.error);
  }
  listDir(path: string): DirEntry[] { return this.directoryEntries(this.fs().listDirectory(this.abs(path))); }
  enumerateDir(path: string): DirEntry[] { return this.directoryEntries(this.fs().enumerateDirectory(this.abs(path))); }
  private directoryEntries(entries: ReturnType<WindowsFileSystem['listDirectory']>): DirEntry[] {
    return entries.map(e => ({
      name: e.name,
      isDirectory: e.entry.type === 'directory',
      size: e.entry.size,
      mtime: e.entry.mtime,
      ctime: e.entry.ctime,
      attributes: new Set(e.entry.attributes),
      owner: e.entry.owner,
    }));
  }
  createFile(path: string): void {
    this.writeFile(path, '');
  }
  createDir(path: string): void {
    const abs = this.abs(path);
    const made = this.fs().makeDirectories(abs);
    if (!made.ok) throw dotNetIoError(abs, made.error);
  }
  remove(path: string, recurse: boolean): void {
    const abs = this.abs(path);
    if (this.fs().isDirectory(abs)) {
      const r = recurse
        ? this.fs().rmdirRecursive(abs)
        : this.fs().rmdir(abs);
      if (!r.ok) throw r.error === undefined ? new Error(`Cannot remove ${path}`) : dotNetIoError(abs, r.error);
    } else {
      const r = this.fs().deleteFile(abs);
      if (!r.ok) throw r.error === undefined ? new Error(`Cannot remove ${path}`) : dotNetIoError(abs, r.error);
    }
  }
  readDenied(path: string): boolean {
    return this.pc.currentAccessDenied(this.abs(path), 'read');
  }
  copy(src: string, dest: string): void {
    const origin = this.abs(src);
    if (this.readDenied(origin)) throw new UnauthorizedAccessError(origin);
    const target = this.abs(dest);
    const r = this.fs().copyFile(origin, target);
    if (!r.ok) throw r.error === undefined ? new Error('Cannot copy') : dotNetIoError(target, r.error);
  }
  move(src: string, dest: string): void {
    const origin = this.abs(src);
    const r = this.fs().moveFile(origin, this.abs(dest));
    if (!r.ok) throw r.error === undefined ? new Error('Cannot move') : dotNetIoError(origin, r.error);
  }
  private driveAliases: () => ReadonlyMap<string, string> = () => new Map();

  attachDriveAliases(roots: () => ReadonlyMap<string, string>): void {
    this.driveAliases = roots;
  }

  private aliased(path: string): string {
    const alias = /^([A-Za-z][A-Za-z0-9_]*):(?:[\\/]+(.*))?$/.exec(path);
    const root = alias === null ? undefined : this.driveAliases().get(alias[1].toLowerCase());
    if (alias === null || root === undefined) return path;
    const rest = alias[2] ?? '';
    return rest === '' ? root : `${root.replace(/\\+$/, '')}\\${rest}`;
  }

  normalizePath(path: string, cwd: string): string {
    return this.fs().normalizePath(expandHomePath(this.aliased(path), this.pc.getEnvVars().get('USERPROFILE') ?? 'C:\\Users\\User'), cwd);
  }
  getCwd(): string {
    return this.pc.getCwd();
  }
  setCwd(path: string): void {
    this.pc.setCwd(this.fs().canonicalLeaf(this.abs(path)));
  }
  driveLocation(letter: string): string {
    return this.pc.driveDirectory(letter);
  }
  isDirectory(path: string): boolean {
    return this.fs().isDirectory(this.abs(path));
  }
  attributesOf(path: string): ReadonlySet<string> | null {
    return this.fs().resolve(this.abs(path))?.attributes ?? null;
  }
  clearAttributes(path: string, names: readonly string[]): void {
    const attributes = this.fs().resolve(this.abs(path))?.attributes;
    for (const name of names) attributes?.delete(name);
  }
  getAcl(path: string) {
    const abs = this.abs(path);
    const e = this.fs().resolve(abs);
    if (!e) return null;
    const users = this.pc.getUserManager();
    return {
      owner: e.owner,
      protected: e.aclProtected === true,
      acl: this.fs().aclOf(abs).map(a => ({
        principal: users.qualifiedAccountName(a.principal) ?? a.principal, type: a.type, permissions: [...a.permissions],
        inherit: a.inherit ?? [], inherited: a.inherited === true, generic: a.generic === true,
      })),
    };
  }
  sddlOf({ owner, group, isProtected, access, audit }: FileSecurityDescription): string {
    return this.pc.ownedFileSddlOf({ owner, aclProtected: isProtected, acl: access, sacl: audit.map(rule => ({ ...rule, inherit: [...(rule.inherit ?? [])] })) }, group);
  }

  replaceAcl(path: string, aces: Array<{ principal: string; type: 'allow' | 'deny'; permissions: string[]; inherit?: readonly string[] }>): boolean {
    const abs = this.abs(path);
    const e = this.fs().resolve(abs);
    if (!e || this.fs().isRemote(abs)) return false;
    const users = this.pc.getUserManager();
    const previous = this.fs().effectiveDescriptorOf(abs);
    e.acl = aces.map((ace) => ({
      principal: users.accessEntryName(ace.principal) ?? ace.principal, type: ace.type, permissions: [...ace.permissions],
      ...(ace.inherit && ace.inherit.length > 0 ? { inherit: ace.inherit.filter(isAceInheritFlag) } : {}),
    }));
    delete e.keepsAclOrder;
    if (previous !== null) this.pc.announceDescriptorChange(abs, previous);
    return true;
  }
  mayReadPermissions(path: string): boolean {
    return this.pc.currentMayReadPermissions(this.abs(path));
  }
  mayChangePermissions(path: string): boolean {
    return this.pc.currentMayChangePermissions(this.abs(path));
  }
  setOwner(path: string, owner: string): boolean {
    return this.fs().setOwner(this.abs(path), owner);
  }
  addAce(path: string, ace: { principal: string; type: 'allow' | 'deny'; permissions: string[] }): boolean {
    const abs = this.abs(path);
    const previous = this.fs().effectiveDescriptorOf(abs);
    const ok = this.fs().addACE(abs, { ...ace });
    if (ok && previous !== null) this.pc.announceDescriptorChange(abs, previous);
    return ok;
  }
  getAudit(path: string) {
    return this.fs().saclOf(this.abs(path));
  }
  setAudit(path: string, rules: Parameters<WindowsFileSystem['setSacl']>[1]): boolean {
    const abs = this.abs(path);
    const previous = this.fs().effectiveDescriptorOf(abs);
    const ok = this.fs().setSacl(abs, rules);
    if (ok && previous !== null) this.pc.announceDescriptorChange(abs, previous);
    return ok;
  }
  setAclProtected(path: string, isProtected: boolean, preserveInherited = false): boolean {
    return this.fs().setAclProtection(this.abs(path), isProtected, preserveInherited);
  }

  private abs(p: string): string {
    return this.normalizePath(p, this.pc.getCwd());
  }
}

// ── Service adapter ────────────────────────────────────────────────────────

class WindowsServiceAdapter implements IServiceProvider {
  constructor(private readonly pc: WindowsPC) {}

  private mgr() { return this.pc.getServiceManager(); }
  private isAdmin(): boolean { return this.pc.getUserManager().isCurrentUserAdmin(); }

  listServices(nameFilter?: string): ServiceInfo[] {
    const all = this.mgr().getAllServices()
      .filter(s => s.serviceType !== 'KERNEL_DRIVER')
      .sort((a, b) => (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1));
    const filtered = nameFilter
      ? all.filter(s => s.name.toLowerCase().includes(nameFilter.toLowerCase()))
      : all;
    return filtered.map(s => toServiceInfo(s, this.mgr(), this.pc.getProcessManager()));
  }
  getService(name: string): ServiceInfo | null {
    const s = this.mgr().getService(name);
    return s ? toServiceInfo(s, this.mgr(), this.pc.getProcessManager()) : null;
  }
  startService(name: string): number {
    const admin = this.isAdmin();
    const refusal = this.mgr().startRefusal(name, admin);
    if (refusal !== ServiceControlError.None && refusal !== ServiceControlError.FileNotFound) return refusal;
    const failure = this.mgr().startService(name, admin);
    return refusal === ServiceControlError.None && failure !== '' ? ServiceControlError.ServiceLogonFailed : refusal;
  }
  stopService(name: string, force?: boolean): number {
    const admin = this.isAdmin();
    const mgr = this.mgr();
    const refusal = mgr.stopRefusal(name, admin);
    const cascades = force === true && refusal === ServiceControlError.DependentServicesRunning;
    if (refusal !== ServiceControlError.None && !cascades) return refusal;
    const unstopped = cascades ? mgr.stopServiceCascade(name, admin) : mgr.stopService(name, admin);
    return unstopped === '' ? ServiceControlError.None : mgr.stopRefusal(name, admin);
  }
  setService(name: string, opts: { credential?: ServiceCredential; startType?: string; description?: string; displayName?: string; status?: string }): string {
    const admin = this.isAdmin();
    const m = this.mgr();
    const msgs: string[] = [];
    if (opts.credential && admin) {
      const invalid = this.invalidAccount(opts.credential);
      if (invalid !== null) return invalid;
      msgs.push(m.setAccount(name, opts.credential.username, admin, this.pc.getUserManager().currentUser, opts.credential.password));
    }
    // normalizeStartupType (ServiceCmdlets.ts) maps known -StartupType values
    // onto ServiceStartType and passes unrecognized input through verbatim -
    // setStartType itself does no runtime validation either (pre-existing).
    if (opts.startType)   msgs.push(m.setStartType(name, opts.startType as ServiceStartType, admin));
    if (opts.displayName) msgs.push(m.setDisplayName(name, opts.displayName, admin));
    if (opts.description) msgs.push(m.setDescription(name, opts.description, admin));
    if (opts.status === 'Running') msgs.push(m.startService(name, admin));
    if (opts.status === 'Stopped') msgs.push(m.stopService(name, admin));
    return msgs.filter(Boolean).join('\n');
  }
  private invalidAccount({ username }: ServiceCredential): string | null {
    return WIN32_MESSAGES.get(this.mgr().accountRefusal(username) || -1) ?? null;
  }
  suspendService(name: string): number {
    return this.mgr().pauseService(name, this.isAdmin());
  }
  resumeService(name: string): number {
    return this.mgr().resumeService(name, this.isAdmin());
  }
  newService(name: string, opts: { credential?: ServiceCredential; binaryPath: string; displayName?: string; startType?: string; description?: string; dependsOn?: string[] }): string {
    const invalid = this.isAdmin() && opts.credential ? this.invalidAccount(opts.credential) : null;
    if (invalid !== null) return invalid;
    return this.mgr().createService(name, {
      ...(opts.credential ? { account: opts.credential.username, logonSecret: opts.credential.password } : {}),
      binaryPath: opts.binaryPath,
      displayName: opts.displayName ?? name,
      startType: (opts.startType as ServiceStartType) ?? 'Manual',
      description: opts.description ?? '',
      dependencies: opts.dependsOn ?? [],
    }, this.isAdmin(), this.pc.getUserManager().currentUser);
  }
  removeService(name: string): string {
    return this.mgr().deleteService(name, this.isAdmin());
  }
  registerInstanceWatcher(serviceName: string, cb: (evt: { previousState: string; newState: string; timestamp: Date }) => void): string {
    return this.mgr().registerInstanceWatcher(serviceName, cb);
  }
  unregisterInstanceWatcher(id: string): void {
    this.mgr().unregisterInstanceWatcher(id);
  }
}

// ── Role adapter (Server Manager — WindowsServer only) ─────────────────────

function bitLockerProviderOf(pc: WindowsPC): IBitLockerProvider {
  return {
    get computerName() { return pc.getHostname().toUpperCase(); },
    available: () => pc.hasBitLocker(),
    elevated: () => pc.getUserManager().isCurrentUserAdmin(),
    volumes: () => pc.bitLocker,
  };
}

class WindowsRoleAdapter implements IRoleProvider {
  constructor(private readonly pc: WindowsPC) {}

  private mgr() { return this.pc.getRoleManager()!; }
  private isAdmin(): boolean { return this.pc.getUserManager().isCurrentUserAdmin(); }

  listFeatures(): WindowsFeatureInfo[] { return this.mgr().listFeatures(); }
  getFeature(name: string): WindowsFeatureInfo | null { return this.mgr().getFeature(name); }
  isInstalled(name: string): boolean { return this.mgr().isInstalled(name); }
  installFeature(name: string, opts?: { includeManagementTools?: boolean; whatIf?: boolean }) {
    return this.mgr().install(name, opts, this.isAdmin());
  }
  uninstallFeature(name: string) {
    return this.mgr().uninstall(name, this.isAdmin());
  }
}

// ── SMB adapter ──

class WindowsSmbAdapter implements ISmbProvider {
  constructor(private readonly pc: WindowsPC) {}

  serverConfiguration(): Array<[string, boolean | number | string]> {
    return this.pc.smbServerConfiguration.snapshot();
  }
  setServerConfiguration(name: string, value: boolean | number | string): { ok: boolean; message: string } {
    const result = this.pc.smbServerConfiguration.set(name, value);
    return 'message' in result ? { ok: false, message: result.message } : { ok: true, message: '' };
  }
  clientConfiguration(): Array<[string, boolean | number | string]> {
    return this.pc.smbClientConfiguration.snapshot();
  }
  setClientConfiguration(name: string, value: boolean | number | string): { ok: boolean; message: string } {
    const result = this.pc.smbClientConfiguration.set(name, value);
    return 'message' in result ? { ok: false, message: result.message } : { ok: true, message: '' };
  }

  private toShareInfo(view: { name: string; path: string; description: string; special: boolean; encryptData: boolean }): SmbShareInfo {
    return { name: view.name, path: view.path, description: view.description, special: view.special, encryptData: view.encryptData };
  }

  listShares(): SmbShareInfo[] {
    return this.pc.smbShares.list().map(s => this.toShareInfo(this.pc.smbShares.toView(s)));
  }
  getShare(name: string): SmbShareInfo | null {
    const s = this.pc.smbShares.get(name);
    return s ? this.toShareInfo(this.pc.smbShares.toView(s)) : null;
  }
  newShare(name: string, path: string, opts?: { description?: string; fullAccess?: string[]; changeAccess?: string[]; readAccess?: string[]; encryptData?: boolean }) {
    const permissions = new Map<string, 'Full' | 'Change' | 'Read'>();
    for (const p of opts?.fullAccess ?? []) permissions.set(this.shareAccount(p), 'Full');
    for (const p of opts?.changeAccess ?? []) permissions.set(this.shareAccount(p), 'Change');
    for (const p of opts?.readAccess ?? []) permissions.set(this.shareAccount(p), 'Read');
    if (permissions.size === 0) permissions.set('Everyone', 'Read');
    const res = this.pc.smbShares.add(name, path, { description: opts?.description, permissions, encryptData: opts?.encryptData });
    // 5142 — « un objet de partage réseau a été ajouté ». C'est
    // l'événement de la *création* ; 5140 est celui de l'*accès*, et les
    // confondre revient à croire qu'un partage créé a déjà été utilisé.
    if (res.ok) {
      this.pc.auditShareAdded?.(name, path);
      this.pc.allowFileSharingThroughFirewall?.();
    }
    return res;
  }
  private shareAccount(account: string): string {
    const users = this.pc.getUserManager();
    return users.qualifiedAccountName(account) === null ? users.accessEntryName(account) ?? account : account;
  }
  removeShare(name: string) {
    return this.pc.smbShares.remove(name);
  }
  listShareAccess(name: string) {
    const share = this.pc.smbShares.get(name);
    return share ? [...share.permissions.entries()].map(([account, access]) => ({ account, access })) : null;
  }
  grantShareAccess(name: string, account: string, access: 'Full' | 'Change' | 'Read') {
    return this.pc.smbShares.grant(name, this.shareAccount(account), access);
  }
  revokeShareAccess(name: string, account: string) {
    return this.pc.smbShares.revoke(name, this.shareAccount(account));
  }
  listSessions(): SmbSessionInfo[] {
    const now = this.pc.simulatedDate().getTime();
    const users = this.pc.getUserManager();
    return this.pc.smbSessions.list().map(s => {
      const view = this.pc.smbSessions.toView(s, now);
      return { ...view, user: users.qualifiedAccountName(view.user) ?? view.user };
    });
  }
  setShareEncryption(name: string, encryptData: boolean) {
    return this.pc.smbShares.setEncryptData(name, encryptData);
  }
  closeSession(id: number): boolean {
    return this.pc.smbSessions.terminate(id);
  }
  listConnections() { return this.pc.listSmbConnections(); }

  listMappings() { return this.pc.listNetworkDrives(); }
  mapDrive(local: string, remote: string, credential?: { username: string; password: string }, requirements?: { sign?: boolean; encrypt?: boolean }) {
    return this.pc.mapNetworkDrive(local, remote, credential, requirements);
  }
  unmapDrive(target: string) { return this.pc.unmapNetworkDrive(target); }
}

const THIS_CONTROLLER: DirectoryServer = { address: '127.0.0.1', port: LDAP_PORT };
const OPERATION_MASTER_ROLES: readonly FsmoRole[] = ['SchemaMaster', 'DomainNamingMaster', 'PDCEmulator', 'RIDMaster', 'InfrastructureMaster'];
const NO_DEFAULT_SERVER = 'Unable to find a default server with Active Directory Web Services running.';

// ── AD DS adapter (Server Manager — WindowsServer only, gated on AD-Domain-Services) ──

class WindowsAdAdapter implements IAdProvider {
  constructor(private readonly pc: WindowsPC) {}

  private session: { readonly store: DirectoryStore; readonly remote: RemoteDirectoryStore | null } | null = null;

  get servedRemotely(): boolean {
    return (this.session?.remote ?? null) !== null;
  }

  withDirectory<T>(cmdletName: string, target: DirectoryTarget, work: () => T): T {
    this.requireTools(cmdletName);
    const local = this.pc.getDirectoryStore();
    const here = local !== null && this.namesThisController(target.server, local);
    if (here && target.credential === undefined) return this.during({ store: local, remote: null }, work);
    const server = here ? THIS_CONTROLLER : this.directoryServer(target.server);
    if (server === null) throw new DirectoryRefusal(target.server === undefined ? NO_DEFAULT_SERVER : UNREACHABLE);
    return this.connected(server, target, (remote) => this.during({ store: reportingRefusals(remote), remote }, work));
  }

  private connected<T>(server: DirectoryServer, target: DirectoryTarget, work: (store: RemoteDirectoryStore) => T): T {
    return withRemoteDirectory(
      { tcpStack: this.pc.getTcpStack(), now: () => this.pc.simulatedDate() },
      server, target.credential ?? this.sessionIdentity(), target.authType, work,
    );
  }

  private sessionIdentity(): DirectoryIdentity {
    const domain = this.pc.getDomainMembership()?.dnsName;
    const ticket = this.pc.getDomainSession() === null ? null : this.pc.getKerberosTicketCache().getTgt();
    const { account, secret } = this.pc.networkIdentity();
    return { username: account, password: secret, ...(domain === undefined || ticket === null ? {} : { ticketGranting: { domain, ticket: ticket.ticket, sessionKey: ticket.sessionKey } }) };
  }

  private during<T>(session: NonNullable<WindowsAdAdapter['session']>, work: () => T): T {
    const outer = this.session;
    this.session = session;
    try {
      return work();
    } finally {
      this.session = outer;
    }
  }

  private namesThisController(server: string | undefined, store: DirectoryStore): boolean {
    if (server === undefined) return true;
    const host = this.pc.getHostname().toLowerCase();
    const domain = store.dnsName.toLowerCase();
    const named = server.toLowerCase().replace(/:389$/, '');
    if (['localhost', '127.0.0.1', host, `${host}.${domain}`, domain, store.netbiosName.toLowerCase()].includes(named)) return true;
    return this.pc.getInterfaces().some((port) => port.getIPAddress()?.toString() === named);
  }

  private directoryServer(named: string | undefined): DirectoryServer | null {
    if (named === undefined) {
      const membership = this.pc.getDomainMembership();
      return membership === null ? null : this.controllerOf(membership.dnsName) ?? { address: membership.dcAddress, port: LDAP_PORT };
    }
    const [, name, port] = /^(.*?)(?::(\d+))?$/.exec(named)!;
    const address = IPAddress.tryParse(name) ?? this.pc.resolveHostnameSync(name);
    if (address !== null) return { address: address.toString(), port: port === undefined ? LDAP_PORT : Number(port) };
    return this.controllerOf(name);
  }

  private controllerOf(domain: string): DirectoryServer | null {
    const { located } = this.pc.locateDomainControllerFor(domain);
    return located === null ? null : { address: located.address.toString(), port: LDAP_PORT };
  }

  private requireTools(cmdletName: string): void {
    const roles = this.pc.getRoleManager();
    const installed = roles === null
      ? this.pc.rsatCapabilities.has(ACTIVE_DIRECTORY_CAPABILITY)
      : roles.isInstalled('AD-Domain-Services') || roles.isInstalled('RSAT-AD-PowerShell');
    if (!installed) throw new Error(commandNotFoundMessage(cmdletName));
  }

  /** `Get/New/Set/Remove-AD*` only exist once the AD-Domain-Services role is installed — checked live, matching `WindowsSmbAdapter`'s FS-FileServer gate. */
  private requireRole(cmdletName: string): void {
    if (!this.pc.getRoleManager()?.isInstalled('AD-Domain-Services')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  /** Most AD cmdlets additionally need this server to actually be a promoted DC (`Install-ADDSForest` succeeded) — the real error a real DC-less member gets is a domain-controller-locator failure. */
  private requireStore(cmdletName: string): DirectoryStore {
    if (this.session !== null) return this.session.store;
    this.requireTools(cmdletName);
    const store = this.pc.getDirectoryStore();
    if (!store) throw new Error(`${cmdletName} : ${NO_DEFAULT_SERVER}`);
    return store;
  }

  private isAdmin(): boolean { return this.pc.getUserManager().isCurrentUserAdmin(); }
  private requireAdmin(cmdletName: string): AdOpResult | null {
    return this.servedRemotely || this.isAdmin() ? null : { ok: false, message: `${cmdletName} : Access is denied.` };
  }

  installForest(domainName: string, netbiosName: string | undefined, safeModeAdminPassword: string, opts?: AddsForestOptions): AdOpResult {
    this.requireRole('Install-ADDSForest');
    const denied = this.requireAdmin('Install-ADDSForest');
    if (denied) return denied;
    const server = this.pc as WindowsServer;
    if (typeof server.installADDSForest !== 'function') {
      return { ok: false, message: 'Install-ADDSForest : This computer cannot be promoted to a domain controller.' };
    }
    return server.installADDSForest(domainName, netbiosName, safeModeAdminPassword, opts);
  }

  isForestInstalled(): boolean {
    this.requireRole('Get-ADDomain');
    return this.pc.getDirectoryStore() !== null;
  }

  installDomainController(
    domainName: string, netbiosName: string | undefined, sourceDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts?: { installDns?: boolean; siteName?: string; globalCatalog?: boolean },
  ): AdOpResult {
    this.requireRole('Install-ADDSDomainController');
    const denied = this.requireAdmin('Install-ADDSDomainController');
    if (denied) return denied;
    const server = this.pc as WindowsServer;
    if (typeof server.installADDSDomainController !== 'function') {
      return { ok: false, message: 'Install-ADDSDomainController : This computer cannot be promoted to a domain controller.' };
    }
    return server.installADDSDomainController(domainName, netbiosName, sourceDcAddress, credentialUser, credentialPassword, safeModeAdminPassword, opts);
  }

  listDomainControllers(): AdDomainControllerInfo[] {
    const store = this.requireStore('Get-ADDomainController');
    const selfName = this.servedRemotely ? '' : this.pc.getHostname().toLowerCase();
    const selfIp = this.pc.getInterfaces().find(p => p.getIPAddress() !== null)?.getIPAddress()?.toString() ?? null;
    const forestRoot = store.getConfigurationNamingContext().split(',').slice(1).map((rdn) => rdn.slice(3)).join('.');
    const roleHolders = OPERATION_MASTER_ROLES.map((role) => ({ role, holder: this.roleHolder(store, role).toLowerCase() }));
    return store.listDomainControllers().map(c => {
      const ip = c.name.toLowerCase() === selfName ? selfIp : store.ipForDc(c.name);
      const site = store.siteForDc(c.name) ?? (ip ? store.siteForIp(ip) : null);
      const agent = store.agentFacts(c.name);
      return {
        name: c.name, dn: c.dn, enabled: c.enabled, servicePrincipalNames: c.servicePrincipalNames, site, ipv4Address: ip,
        domain: store.dnsName, forest: forestRoot, hostName: this.fqdn(c.name, store.dnsName), defaultPartition: store.getDomainDn(),
        invocationId: agent.invocationId === undefined ? null : invocationGuid(agent.invocationId),
        isGlobalCatalog: isGlobalCatalog(agent.options ?? 0),
        ntdsSettingsObjectDn: ntdsSettingsDn(store, c.name), serverObjectDn: serverObjectDn(store, c.name), serverObjectGuid: serverObjectGuid(store, c.name),
        operatingSystem: agent.operatingSystem ?? null, operatingSystemVersion: agent.operatingSystemVersion ?? null,
        operationMasterRoles: roleHolders.filter(({ holder }) => holder === c.name.toLowerCase()).map(({ role }) => role),
        partitions: [...(agent.namingContexts ?? directoryNamingContexts(store, false))],
      };
    });
  }

  private roleHolder(store: DirectoryStore, role: FsmoRole): string {
    const remote = this.session?.remote ?? null;
    return remote !== null && (role === 'SchemaMaster' || role === 'DomainNamingMaster') ? remote.forestRoleHolder(role) : operationMasterRoleHolder(store, role);
  }

  answeringDomainController(): string {
    return this.session?.remote?.answeringServer ?? this.pc.getHostname();
  }

  replicationLinksOf(targets: readonly string[], scope: AdReplicationScope, direction: ReplicationDirection): AdReplicationReport[] {
    const store = this.requireStore('Get-ADReplicationPartnerMetadata');
    return this.controllersInScope(store, targets, scope).map(({ target, controller }) => {
      const status = controller === null ? null : this.pc.replicationStatusOf(store, controller);
      if (controller === null || status === null) return { target, links: null };
      const links = replicationLinks({ store, controller, log: status.log, direction });
      return {
        target,
        links: links.filter((link) => link.lastAttempt !== null).map((link) => ({
          server: status.fqdn, partitions: [...status.namingContexts],
          partner: ntdsSettingsDn(store, link.partner), partnerAddress: dsaDnsAlias(store, link.partner), partnerGuid: link.partnerGuid,
          partnerInvocationId: link.partnerInvocationId === null ? null : invocationGuid(link.partnerInvocationId),
          lastAttemptMs: (link.lastAttempt?.timestamp ?? 0) * 1000, lastResult: link.lastAttempt?.status ?? 0,
          lastSuccessMs: link.lastSuccess === null ? null : link.lastSuccess.timestamp * 1000,
          firstFailureMs: link.firstFailure === null ? null : link.firstFailure.timestamp * 1000,
          consecutiveFailures: link.consecutiveFailures,
          lastChangeUsn: link.partnerInvocationId === null ? 0
            : status.outboundVector.find(([invocationId]) => invocationId === link.partnerInvocationId)?.[1] ?? 0,
        })),
      };
    });
  }

  private controllersInScope(store: DirectoryStore, targets: readonly string[], scope: AdReplicationScope): Array<{ target: string; controller: string | null }> {
    const controllers = store.listDomainControllers().map((dc) => dc.name);
    const lastLabel = (name: string): string => name.split('.')[0].toLowerCase();
    const wanted = targets.length > 0 ? targets : [scope === 'server' ? this.answeringDomainController() : '*'];
    return wanted.flatMap((target) => {
      if (target === '*') return controllers.map((controller) => ({ target: controller, controller }));
      if (scope === 'server') return [{ target, controller: controllers.find((name) => name.toLowerCase() === lastLabel(target)) ?? null }];
      if (scope === 'site') {
        return store.getSite(target) === null ? [{ target, controller: null }]
          : controllers.filter((name) => store.siteForDc(name)?.toLowerCase() === target.toLowerCase()).map((controller) => ({ target: controller, controller }));
      }
      return controllers.map((controller) => ({ target: controller, controller }));
    });
  }

  /** `Get-ADReplicationUpToDatenessVectorTable -Target <dc>` — this (local) DC's own view of how far it has absorbed each replication partner's changes: one row per partner it has ever successfully pulled from, keyed by that partner's own USN as last observed here (`highestKnownUsnFor`, the same source `repadmin`'s `usnForInvocation` reads). */
  listUpToDatenessVector(): AdUpToDatenessVectorRowInfo[] {
    const store = this.requireStore('Get-ADReplicationUpToDatenessVectorTable');
    const server = this.pc as WindowsServer;
    const byPartnerInvocation = new Map<string, { partnerAddress: string; remoteInvocationId: string; lastSuccess: number }>();
    for (const e of server.getReplicationSignals().log.get()) {
      if ((e.direction ?? 'inbound') !== 'inbound' || !e.ok || !e.remoteInvocationId) continue;
      const existing = byPartnerInvocation.get(e.remoteInvocationId);
      if (!existing || e.timestamp > existing.lastSuccess) {
        byPartnerInvocation.set(e.remoteInvocationId, { partnerAddress: e.partnerAddress, remoteInvocationId: e.remoteInvocationId, lastSuccess: e.timestamp });
      }
    }
    return [...byPartnerInvocation.values()].map(entry => ({
      server: store.dcForIp(entry.partnerAddress) ?? entry.partnerAddress,
      usnFilter: store.highestKnownUsnFor(entry.remoteInvocationId),
      lastReplicationSuccess: new Date(entry.lastSuccess * 1000).toUTCString(),
    }));
  }

  listReplicationConnections(): AdReplicationConnectionInfo[] {
    const store = this.requireStore('Get-ADReplicationConnection');
    const selfName = (this.session?.remote?.answeringServer ?? this.pc.getHostname()).toLowerCase();
    return store.listDomainControllers()
      .filter(c => c.name.toLowerCase() !== selfName)
      .map(c => ({
        name: `${c.name}-connection`,
        autoGenerated: true,
        replicateFromDirectoryServer: `${c.name}.${store.dnsName}`,
        interSiteTransportProtocol: 'RPC',
      }));
  }

  private toPolicyInfo(p: { minPasswordLength?: number; passwordHistoryLength?: number; maxPasswordAge?: number; minPasswordAge?: number; lockoutThreshold?: number; lockoutDurationMinutes?: number; lockoutWindowMinutes?: number; complexityEnabled?: boolean; reversibleEncryptionEnabled?: boolean }): AdPasswordPolicyInfo {
    return {
      minPasswordLength: p.minPasswordLength ?? 7,
      passwordHistoryCount: p.passwordHistoryLength ?? 24,
      maxPasswordAgeDays: p.maxPasswordAge ?? DEFAULT_PASSWORD_AGE_DAYS.maximum,
      minPasswordAgeDays: p.minPasswordAge ?? DEFAULT_PASSWORD_AGE_DAYS.minimum,
      lockoutThreshold: p.lockoutThreshold ?? DEFAULT_LOCKOUT_POLICY.threshold,
      lockoutDurationMinutes: p.lockoutDurationMinutes ?? DEFAULT_LOCKOUT_POLICY.durationMinutes,
      lockoutObservationWindowMinutes: p.lockoutWindowMinutes ?? DEFAULT_LOCKOUT_POLICY.windowMinutes,
      complexityEnabled: p.complexityEnabled ?? true,
      reversibleEncryptionEnabled: p.reversibleEncryptionEnabled ?? false,
    };
  }

  private fromPolicyPatch(patch: Partial<AdPasswordPolicyInfo>): {
    minPasswordLength?: number; passwordHistoryLength?: number; maxPasswordAge?: number; minPasswordAge?: number;
    lockoutThreshold?: number; lockoutDurationMinutes?: number; lockoutWindowMinutes?: number;
    complexityEnabled?: boolean; reversibleEncryptionEnabled?: boolean;
  } {
    const out: ReturnType<WindowsAdAdapter['fromPolicyPatch']> = {};
    if (patch.minPasswordLength !== undefined) out.minPasswordLength = patch.minPasswordLength;
    if (patch.passwordHistoryCount !== undefined) out.passwordHistoryLength = patch.passwordHistoryCount;
    if (patch.maxPasswordAgeDays !== undefined) out.maxPasswordAge = patch.maxPasswordAgeDays;
    if (patch.minPasswordAgeDays !== undefined) out.minPasswordAge = patch.minPasswordAgeDays;
    if (patch.lockoutThreshold !== undefined) out.lockoutThreshold = patch.lockoutThreshold;
    if (patch.lockoutDurationMinutes !== undefined) out.lockoutDurationMinutes = patch.lockoutDurationMinutes;
    if (patch.lockoutObservationWindowMinutes !== undefined) out.lockoutWindowMinutes = patch.lockoutObservationWindowMinutes;
    if (patch.complexityEnabled !== undefined) out.complexityEnabled = patch.complexityEnabled;
    if (patch.reversibleEncryptionEnabled !== undefined) out.reversibleEncryptionEnabled = patch.reversibleEncryptionEnabled;
    return out;
  }

  private toPsoInfo(pso: { name: string; precedence: number; description: string; settings: Parameters<WindowsAdAdapter['toPolicyInfo']>[0] }): AdFineGrainedPasswordPolicyInfo {
    return { name: pso.name, precedence: pso.precedence, description: pso.description, ...this.toPolicyInfo(pso.settings) };
  }

  getAcl(dn: string): AdAccessRuleInfo[] | null {
    const store = this.requireStore('Get-ACL');
    return store.getAcl(dn);
  }

  describeSecurity(dn: string): AdSecurityHeader | null {
    return this.requireStore('Get-ACL').describeSecurity(dn);
  }

  setAcl(dn: string, rules: AdAccessRuleInfo[], owner?: string): AdOpResult {
    const store = this.requireStore('Set-ACL');
    return store.setAcl(dn, rules, owner);
  }

  getDefaultDomainPasswordPolicy(): AdPasswordPolicyInfo {
    const store = this.requireStore('Get-ADDefaultDomainPasswordPolicy');
    return this.toPolicyInfo(store.getDefaultDomainPasswordPolicy());
  }

  setDefaultDomainPasswordPolicy(patch: Partial<AdPasswordPolicyInfo>): AdOpResult {
    const store = this.requireStore('Set-ADDefaultDomainPasswordPolicy');
    return store.setDefaultDomainPasswordPolicy(this.fromPolicyPatch(patch));
  }

  newFineGrainedPasswordPolicy(name: string, precedence: number, settings: Partial<AdPasswordPolicyInfo>, description?: string): AdOpResult {
    const store = this.requireStore('New-ADFineGrainedPasswordPolicy');
    return store.newFineGrainedPasswordPolicy(name, precedence, this.fromPolicyPatch(settings), description);
  }

  getFineGrainedPasswordPolicy(name: string): AdFineGrainedPasswordPolicyInfo | null {
    const store = this.requireStore('Get-ADFineGrainedPasswordPolicy');
    const pso = store.getFineGrainedPasswordPolicy(name);
    return pso ? this.toPsoInfo(pso) : null;
  }

  listFineGrainedPasswordPolicies(): AdFineGrainedPasswordPolicyInfo[] {
    const store = this.requireStore('Get-ADFineGrainedPasswordPolicy');
    return store.listFineGrainedPasswordPolicies().map(pso => this.toPsoInfo(pso));
  }

  addFineGrainedPasswordPolicySubject(name: string, subjects: string[]): AdOpResult {
    const store = this.requireStore('Add-ADFineGrainedPasswordPolicySubject');
    return store.addFineGrainedPasswordPolicySubject(name, subjects);
  }

  listFineGrainedPasswordPolicySubjects(name: string): string[] {
    const store = this.requireStore('Get-ADFineGrainedPasswordPolicySubject');
    return store.listFineGrainedPasswordPolicySubjects(name);
  }

  getResultantPasswordPolicy(userIdentity: string): AdFineGrainedPasswordPolicyInfo | null {
    const store = this.requireStore('Get-ADUserResultantPasswordPolicy');
    const pso = store.getResultantPasswordPolicy(userIdentity);
    return pso ? this.toPsoInfo(pso) : null;
  }

  addKdsRootKey(): AdKdsRootKeyInfo {
    return this.requireStore('Add-KdsRootKey').addKdsRootKey();
  }
  getKdsRootKey(): AdKdsRootKeyInfo | null {
    return this.requireStore('Get-KdsRootKey').getKdsRootKey();
  }
  newServiceAccount(name: string, opts: {
    dnsHostName: string; description?: string; path?: string;
    principalsAllowed?: string[]; managedPasswordIntervalDays?: number; restrictToSingleComputer?: boolean;
  }): AdOpResult {
    const store = this.requireStore('New-ADServiceAccount');
    const denied = this.requireAdmin('New-ADServiceAccount');
    if (denied) return denied;
    return store.newServiceAccount(name, opts);
  }
  getServiceAccount(identity: string): AdServiceAccountInfo | null {
    const store = this.requireStore('Get-ADServiceAccount');
    const a = store.getServiceAccount(store.resolveIdentity(identity));
    return a ? { ...a } : null;
  }
  addServiceAccountSpns(identity: string, addSpns: string[]): AdOpResult {
    const store = this.requireStore('Set-ADServiceAccount');
    const denied = this.requireAdmin('Set-ADServiceAccount');
    if (denied) return denied;
    return store.addServiceAccountSpns(store.resolveIdentity(identity), addSpns);
  }
  addComputerServiceAccount(computerIdentity: string, serviceAccountIdentity: string): AdOpResult {
    const store = this.requireStore('Add-ADComputerServiceAccount');
    const denied = this.requireAdmin('Add-ADComputerServiceAccount');
    if (denied) return denied;
    return store.addComputerServiceAccount(store.resolveIdentity(computerIdentity).replace(/\$$/, ''), store.resolveIdentity(serviceAccountIdentity));
  }

  removeDomainController(name: string): AdOpResult {
    const store = this.requireStore('Remove-ADDomainController');
    const denied = this.requireAdmin('Remove-ADDomainController');
    if (denied) return denied;
    return store.removeComputer(name);
  }

  newUser(sam: string, opts: { password: string; fullName?: string; path?: string; enabled?: boolean; department?: string; title?: string; emailAddress?: string; passwordNeverExpires?: boolean } & UserWriteOptions): AdOpResult {
    const store = this.requireStore('New-ADUser');
    const denied = this.requireAdmin('New-ADUser');
    if (denied) return denied;
    return store.newUser(sam, {
      password: opts.password, fullName: opts.fullName, enabled: opts.enabled,
      ou: opts.path,
      department: opts.department, title: opts.title, emailAddress: opts.emailAddress,
      passwordNeverExpires: opts.passwordNeverExpires,
      commonName: opts.commonName, attributes: opts.attributes, flags: opts.flags, spns: opts.spns,
      accountExpires: opts.accountExpires, changePasswordAtLogon: opts.changePasswordAtLogon,
      cannotChangePassword: opts.cannotChangePassword,
    });
  }
  getUser(identity: string): AdUserInfo | null {
    const store = this.requireStore('Get-ADUser');
    const u = store.getUser(store.resolveIdentity(identity));
    return u ? userInfoOf(u) : null;
  }
  setUser(identity: string, opts: { enabled?: boolean; fullName?: string; password?: string; department?: string; title?: string; addSpns?: string[]; removeSpns?: string[]; profilePath?: string; homeDirectory?: string; homeDrive?: string; samAccountName?: string } & UserStateChanges): AdOpResult {
    const store = this.requireStore('Set-ADUser');
    const denied = this.requireAdmin('Set-ADUser');
    if (denied) return denied;
    return store.setUser(store.resolveIdentity(identity), opts);
  }
  unlockAccount(identity: string): AdOpResult {
    const store = this.requireStore('Unlock-ADAccount');
    const denied = this.requireAdmin('Unlock-ADAccount');
    if (denied) return denied;
    return store.unlockUser(identity);
  }
  setAccountExpiration(cmdletName: string, identity: string, accountExpires: string): AdOpResult {
    return this.setUser(identity, { accountExpires });
  }
  setAccountControl(identity: string, change: { flags: Record<string, boolean>; cannotChangePassword?: boolean }): AdOpResult {
    const store = this.requireStore('Set-ADAccountControl');
    const denied = this.requireAdmin('Set-ADAccountControl');
    if (denied) return denied;
    return store.setAccountControl(identity, change);
  }
  listUsers(): AdUserInfo[] {
    return this.requireStore('Get-ADUser').listUsers().map(userInfoOf);
  }
  listObjectsWithSpns(): Array<{ name: string; servicePrincipalNames: string[] }> {
    return this.requireStore('Get-ADObject').listObjectsWithSpns();
  }
  listLockedOutUsers(): Array<{ sam: string; name: string; badPwdCount: number }> {
    return this.requireStore('Search-ADAccount').listLockedOutUsers();
  }
  lockoutState(identity: string): AccountLockoutState {
    return this.requireStore('Get-ADUser').lockoutState(identity);
  }
  removeUser(identity: string): AdOpResult {
    const store = this.requireStore('Remove-ADUser');
    const denied = this.requireAdmin('Remove-ADUser');
    if (denied) return denied;
    return store.removeUser(store.resolveIdentity(identity));
  }

  newGroup(sam: string, scope: AdGroupInfo['scope'], path?: string, category?: AdGroupInfo['category'], opts?: GroupWriteOptions): AdOpResult {
    const store = this.requireStore('New-ADGroup');
    const denied = this.requireAdmin('New-ADGroup');
    if (denied) return denied;
    return store.newGroup(sam, scope, path, category, opts);
  }
  setGroup(identity: string, attributes: Record<string, string>): AdOpResult {
    const store = this.requireStore('Set-ADGroup');
    const denied = this.requireAdmin('Set-ADGroup');
    if (denied) return denied;
    return store.setGroupAttributes(identity, attributes);
  }
  getGroup(identity: string): AdGroupInfo | null {
    const store = this.requireStore('Get-ADGroup');
    const g = store.getGroup(store.resolveIdentity(identity));
    return g ? groupInfoOf(g) : null;
  }
  listGroups(): AdGroupInfo[] {
    return this.requireStore('Get-ADGroup').listGroups().map(groupInfoOf);
  }
  private outsidePartition(store: DirectoryStore, identity: string, partition: string | undefined): AdOpResult | null {
    const root = rootDnOf(store.dnsName);
    if (partition === undefined || partition.toLowerCase() === root.toLowerCase()) return null;
    return { ok: false, message: `Cannot find an object with identity: '${identity}' under: '${partition}'.` };
  }
  addGroupMember(groupIdentity: string, members: string[], opts: AddGroupMemberOptions = {}): AdOpResult {
    const store = this.requireStore('Add-ADGroupMember');
    const misplaced = this.outsidePartition(store, groupIdentity, opts.partition);
    if (misplaced) return misplaced;
    const denied = this.requireAdmin('Add-ADGroupMember');
    if (denied) return denied;
    if (opts.ttlSeconds !== undefined && !store.isOptionalFeatureEnabled(PRIVILEGED_ACCESS_MANAGEMENT_FEATURE)) {
      return { ok: false, message: TTL_WITHOUT_PAM_FEATURE };
    }
    const group = store.resolveIdentity(groupIdentity);
    const resolved: string[] = [];
    for (const m of members) {
      // `<remoteRealm>\<sam>` naming a domain other than this one (trust-
      // relationships gap 1) — real AD stores this as a local
      // `foreignSecurityPrincipal` stub rather than the actual foreign
      // object, gated on a real established trust (`addForeignSecurityPrincipal`).
      const backslash = m.indexOf('\\');
      const domainPart = backslash !== -1 ? m.slice(0, backslash) : '';
      const isForeign = backslash !== -1
        && domainPart.toLowerCase() !== store.netbiosName.toLowerCase()
        && domainPart.toLowerCase() !== store.dnsName.toLowerCase();
      if (isForeign) {
        const fsp = store.addForeignSecurityPrincipal(domainPart, m.slice(backslash + 1));
        if (!fsp.ok) return fsp;
        resolved.push(fsp.sam!);
        continue;
      }
      resolved.push(store.resolveIdentity(m));
    }
    return store.addGroupMembers(group, resolved, {
      permissiveModify: opts.permissiveModify, ttlSeconds: opts.ttlSeconds,
    });
  }

  groupMemberLinks(groupIdentity: string): AdMemberLink[] {
    const store = this.requireStore('Get-ADGroup');
    const group = store.resolveIdentity(groupIdentity);
    const ttls = store.memberTimeToLive(group);
    return store.getGroupMembersDetailed(group).map(m => {
      const remaining = ttls.get(m.dn.toLowerCase());
      return remaining === undefined ? { dn: m.dn } : { dn: m.dn, ttlSeconds: remaining };
    });
  }
  removeGroupMember(groupIdentity: string, members: string[], opts: AddGroupMemberOptions = {}): AdOpResult {
    const store = this.requireStore('Remove-ADGroupMember');
    const misplaced = this.outsidePartition(store, groupIdentity, opts.partition);
    if (misplaced) return misplaced;
    const denied = this.requireAdmin('Remove-ADGroupMember');
    if (denied) return denied;
    return store.removeGroupMembers(
      store.resolveIdentity(groupIdentity),
      members.map(m => store.resolveIdentity(m)),
      { permissiveModify: opts.permissiveModify },
    );
  }
  getGroupMembers(groupIdentity: string): Array<{ sam: string; dn: string; guid: string; sid: string; objectClass: 'user' | 'computer' | 'group' | 'foreignSecurityPrincipal' }> {
    const store = this.requireStore('Get-ADGroupMember');
    return store.getGroupMembersDetailed(store.resolveIdentity(groupIdentity));
  }
  removeGroup(identity: string): AdOpResult {
    const store = this.requireStore('Remove-ADGroup');
    const denied = this.requireAdmin('Remove-ADGroup');
    if (denied) return denied;
    return store.removeGroup(store.resolveIdentity(identity));
  }

  // ── AD Recycle Bin ──────────────────────────────────────────────────
  getConfigurationNamingContext(): string {
    return this.requireStore('Get-ADRootDSE').getConfigurationNamingContext();
  }
  getOptionalFeature(name: string): AdOptionalFeatureInfo | null {
    return this.requireStore('Get-ADOptionalFeature').getOptionalFeature(name);
  }
  enableOptionalFeature(name: string, scopeDn: string): AdOpResult {
    const store = this.requireStore('Enable-ADOptionalFeature');
    const denied = this.requireAdmin('Enable-ADOptionalFeature');
    if (denied) return denied;
    return store.enableOptionalFeature(name, scopeDn);
  }
  getGenericObject(dn: string, includeDeleted: boolean): AdGenericObjectInfo | null {
    return this.requireStore('Get-ADObject').getObjectByDn(dn, includeDeleted);
  }
  listGenericObjects(opts: { includeDeleted: boolean; searchBaseDn?: string }): AdGenericObjectInfo[] {
    return this.requireStore('Get-ADObject').listObjects(opts);
  }
  newGenericObject(name: string, objectClass: string, containerDn: string, attributes: Record<string, string>): AdOpResult {
    const store = this.requireStore('New-ADObject');
    return this.requireAdmin('New-ADObject') ?? store.newObject(name, objectClass, containerDn, attributes);
  }
  setGenericObject(dn: string, replace: Record<string, string>): AdOpResult {
    const store = this.requireStore('Set-ADObject');
    const denied = this.requireAdmin('Set-ADObject');
    if (denied) return denied;
    return store.setObjectAttributes(dn, replace);
  }
  restoreObject(identity: string, targetPathDn?: string, newName?: string): AdOpResult {
    const store = this.requireStore('Restore-ADObject');
    const denied = this.requireAdmin('Restore-ADObject');
    if (denied) return denied;
    return store.restoreObject(identity, targetPathDn, newName);
  }

  removeObject(identity: string, opts: { recursive: boolean; includeDeleted: boolean }): AdOpResult {
    const store = this.requireStore('Remove-ADObject');
    return this.requireAdmin('Remove-ADObject') ?? store.removeObject(identity, opts);
  }

  getComputer(identity: string): AdComputerInfo | null {
    const store = this.requireStore('Get-ADComputer');
    const name = store.resolveIdentity(identity).replace(/\$$/, '');
    const c = store.getComputer(name);
    return c ? computerInfoOf(c) : null;
  }
  listComputers(): AdComputerInfo[] {
    return this.requireStore('Get-ADComputer').listComputers().map(computerInfoOf);
  }

  setComputerAllowedToDelegateTo(identity: string, targetServiceNames: string[]): AdOpResult {
    const store = this.requireStore('Set-ADComputer');
    const denied = this.requireAdmin('Set-ADComputer');
    if (denied) return denied;
    const name = store.resolveIdentity(identity).replace(/\$$/, '');
    return store.setAllowedToDelegateTo(name, targetServiceNames);
  }

  setComputerSamAccountName(identity: string, newSam: string): AdOpResult {
    const store = this.requireStore('Set-ADComputer');
    const denied = this.requireAdmin('Set-ADComputer');
    if (denied) return denied;
    return store.renameComputerSam(store.resolveIdentity(identity).replace(/\$$/, ''), newSam);
  }

  moveObject(identity: string, targetPath: string): AdOpResult {
    const store = this.requireStore('Move-ADObject');
    const denied = this.requireAdmin('Move-ADObject');
    if (denied) return denied;
    return store.moveObject(identity, targetPath);
  }

  getPrincipalGroups(identity: string): AdGroupInfo[] | null {
    const store = this.requireStore('Get-ADPrincipalGroupMembership');
    const groups = store.getPrincipalGroups(store.resolveIdentity(identity));
    return groups ? groups.map(groupInfoOf) : null;
  }

  newOrganizationalUnit(name: string, path?: string, opts?: OrgUnitWriteOptions): AdOpResult {
    const store = this.requireStore('New-ADOrganizationalUnit');
    const denied = this.requireAdmin('New-ADOrganizationalUnit');
    if (denied) return denied;
    return store.newOrgUnit(name, path, opts);
  }
  setOrganizationalUnit(identity: string, attributes: Record<string, string>, protectedFlag?: boolean): AdOpResult {
    const store = this.requireStore('Set-ADOrganizationalUnit');
    const denied = this.requireAdmin('Set-ADOrganizationalUnit');
    if (denied) return denied;
    if (protectedFlag !== undefined) {
      const res = store.setOrgUnitProtectionByIdentity(identity, protectedFlag);
      if (!res.ok) return res;
    }
    return store.setOrgUnitAttributes(identity, attributes);
  }
  removeOrganizationalUnit(identity: string, recursive?: boolean): AdOpResult {
    const store = this.requireStore('Remove-ADOrganizationalUnit');
    const denied = this.requireAdmin('Remove-ADOrganizationalUnit');
    if (denied) return denied;
    return store.removeOrgUnit(identity, { recursive });
  }
  getOrganizationalUnit(identity: string): AdOrgUnitInfo | null {
    const store = this.requireStore('Get-ADOrganizationalUnit');
    const ou = store.getOrgUnit(store.resolveIdentity(identity));
    return ou ? { ...ou, gpLinks: [...ou.gpLinks], properties: { ...ou.properties } } : null;
  }
  listOrganizationalUnits(): AdOrgUnitInfo[] {
    return this.requireStore('Get-ADOrganizationalUnit').listOrgUnits().map(ou => ({ ...ou, gpLinks: [...ou.gpLinks], properties: { ...ou.properties } }));
  }

  newReplicationSite(name: string, description?: string): AdOpResult {
    const store = this.requireStore('New-ADReplicationSite');
    const denied = this.requireAdmin('New-ADReplicationSite');
    if (denied) return denied;
    const res = store.newSite(name, description ?? '');
    if (res.ok) store.ensureDefaultSiteLink();
    return res;
  }
  renameReplicationSite(identity: string, newName: string): AdOpResult {
    const store = this.requireStore('Set-ADReplicationSite');
    const denied = this.requireAdmin('Set-ADReplicationSite');
    if (denied) return denied;
    return store.renameSite(identity, newName);
  }
  listReplicationSites(): AdSiteInfo[] {
    const store = this.requireStore('Get-ADReplicationSite');
    return store.listSites();
  }
  newReplicationSubnet(cidr: string, siteName: string, description?: string): AdOpResult {
    const store = this.requireStore('New-ADReplicationSubnet');
    const denied = this.requireAdmin('New-ADReplicationSubnet');
    if (denied) return denied;
    return store.newSubnet(cidr, siteName, description ?? '');
  }
  listReplicationSubnets(): AdSubnetInfo[] {
    const store = this.requireStore('Get-ADReplicationSubnet');
    return store.listSubnets();
  }

  newReplicationSiteLink(
    name: string, sitesIncluded: string[],
    opts?: { cost?: number; replicationFrequencyInMinutes?: number; transport?: 'IP' | 'SMTP'; description?: string },
  ): AdOpResult {
    const store = this.requireStore('New-ADReplicationSiteLink');
    const denied = this.requireAdmin('New-ADReplicationSiteLink');
    if (denied) return denied;
    return store.newSiteLink(name, sitesIncluded, opts);
  }
  listReplicationSiteLinks(): AdSiteLinkInfo[] {
    const store = this.requireStore('Get-ADReplicationSiteLink');
    return store.listSiteLinks();
  }
  getReplicationSiteLink(name: string): AdSiteLinkInfo | null {
    const store = this.requireStore('Get-ADReplicationSiteLink');
    return store.getSiteLink(name);
  }
  setReplicationSiteLink(
    name: string, patch: { cost?: number; replicationFrequencyInMinutes?: number; sitesIncluded?: string[]; description?: string },
  ): AdOpResult {
    const store = this.requireStore('Set-ADReplicationSiteLink');
    const denied = this.requireAdmin('Set-ADReplicationSiteLink');
    if (denied) return denied;
    return store.setSiteLink(name, patch);
  }

  moveDirectoryServer(identity: string, siteName: string): AdOpResult {
    const store = this.requireStore('Move-ADDirectoryServer');
    return this.requireAdmin('Move-ADDirectoryServer') ?? store.moveDirectoryServer(identity, siteName);
  }

  newAttribute(schema: AdAttributeSchemaInfo): AdOpResult {
    const store = this.requireStore('New-ADAttribute');
    const denied = this.requireAdmin('New-ADAttribute');
    if (denied) return denied;
    return store.newAttribute(schema);
  }
  newObjectClass(schema: AdObjectClassSchemaInfo): AdOpResult {
    const store = this.requireStore('New-ADObjectClass');
    const denied = this.requireAdmin('New-ADObjectClass');
    if (denied) return denied;
    return store.newObjectClass(schema);
  }

  newDomain(
    newDomainDnsName: string, netbiosName: string | undefined, parentDomainName: string, parentDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts?: { installDns?: boolean },
  ): AdOpResult {
    this.requireRole('New-ADDomain');
    const denied = this.requireAdmin('New-ADDomain');
    if (denied) return denied;
    const server = this.pc as WindowsServer;
    if (typeof server.newADDomain !== 'function') {
      return { ok: false, message: 'New-ADDomain : This computer cannot be promoted to a domain controller.' };
    }
    return server.newADDomain(newDomainDnsName, netbiosName, parentDomainName, parentDcAddress, credentialUser, credentialPassword, safeModeAdminPassword, opts);
  }

  private fqdn(shortHostname: string, dnsName: string): string {
    return shortHostname === '' ? '' : `${shortHostname}.${dnsName}`;
  }

  getForest(): AdForestInfo {
    const store = this.requireStore('Get-ADForest');
    const remote = this.session?.remote ?? null;
    const forest = remote === null ? getForestForDomain(store.dnsName) : null;
    const roles = remote === null ? store.forestFsmoRoles() : {
      schemaMaster: remote.forestRoleHolder('SchemaMaster'), domainNamingMaster: remote.forestRoleHolder('DomainNamingMaster'),
    };
    return {
      functionalLevel: store.forestMode(), domains: (forest?.listDomains() ?? store.forestDomains()).map(d => ({ ...d })),
      schemaMaster: this.fqdn(roles.schemaMaster, store.dnsName), domainNamingMaster: this.fqdn(roles.domainNamingMaster, store.dnsName),
    };
  }

  getDomain(): AdDomainInfo {
    const store = this.requireStore('Get-ADDomain');
    return {
      dnsRoot: store.dnsName, netBiosName: store.netbiosName, domainMode: this.session?.remote?.domainModeServed() ?? store.domainMode,
      infrastructureMaster: this.fqdn(store.getDomainFsmoRoleOwner('InfrastructureMaster'), store.dnsName),
      pdcEmulator: this.fqdn(store.getDomainFsmoRoleOwner('PDCEmulator'), store.dnsName),
      ridMaster: this.fqdn(store.getDomainFsmoRoleOwner('RIDMaster'), store.dnsName),
    };
  }

  moveOperationMasterRole(targetHostname: string, roles: string[], force: boolean, target: DirectoryTarget): AdOpResult {
    const store = this.requireStore('Move-ADDirectoryServerOperationMasterRole');
    const denied = this.requireAdmin('Move-ADDirectoryServerOperationMasterRole');
    if (denied) return denied;
    const isOwnServer = targetHostname.split('.')[0].toLowerCase() === this.pc.getHostname().toLowerCase();
    if (!this.servedRemotely && isOwnServer) return (this.pc as WindowsServer).moveOperationMasterRole(targetHostname, roles, force);
    const wanted = roles.map((role) => ({ role, named: fsmoRoleNamed(role) }));
    const unknown = wanted.find(({ named }) => named === null);
    if (unknown !== undefined) return { ok: false, message: `"${unknown.role}" is not a valid operation master role.` };
    const controller = targetHostname.split('.')[0];
    const recorded = this.servedRemotely ? null : store.ipForDc(controller);
    const holder = recorded === null ? this.directoryServer(this.fqdn(controller, store.dnsName)) : { address: recorded, port: LDAP_PORT };
    if (holder === null) return { ok: false, message: UNREACHABLE };
    return this.connected(holder, target, (remote) => {
      for (const { named } of wanted) if (named !== null) remote.takeRole(named, force);
      return { ok: true, message: '' };
    });
  }

  newTrust(
    remoteRealm: string, remoteDcAddress: string, direction: AdTrustInfo['direction'], transitive: boolean,
    credentialUser: string, credentialPassword: string,
  ): AdOpResult {
    this.requireRole('New-ADTrust');
    const denied = this.requireAdmin('New-ADTrust');
    if (denied) return denied;
    const server = this.pc as WindowsServer;
    if (typeof server.newADTrust !== 'function') {
      return { ok: false, message: 'New-ADTrust : This computer cannot be promoted to a domain controller.' };
    }
    return server.newADTrust(remoteRealm, remoteDcAddress, direction, transitive, credentialUser, credentialPassword);
  }

  getTrust(remoteRealm: string): AdTrustInfo | null {
    return this.listTrusts().find((trust) => trust.remoteRealm.toLowerCase() === remoteRealm.toLowerCase()) ?? null;
  }

  listTrusts(): AdTrustInfo[] {
    return this.requireStore('Get-ADTrust').listTrusts()
      .map(({ remoteRealm, direction, transitive }) => ({ remoteRealm, direction, transitive }));
  }
}

// ── DNS Server adapter (PRD-Windows-Server.md §5 P7) ─────────────────────

class WindowsDnsServerAdapter implements IDnsServerProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string): void {
    if (!this.pc.getRoleManager()?.isInstalled('DNS')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  private role() {
    this.requireRole('DnsServer cmdlet');
    const role = this.pc.getDnsServerRole();
    if (!role) throw new Error('DnsServer cmdlet : The DNS Server service is not available on this computer.');
    return role;
  }

  addPrimaryZone(name: string, options?: DnsPrimaryZoneOptions): DnsOpResult { return this.role().addPrimaryZone(name, options); }
  serverName(): string { return this.pc.getHostname(); }
  addSecondaryZone(name: string, masters: string[], zoneFile?: string, loadExisting?: boolean): DnsOpResult { return this.role().addSecondaryZone(name, masters, zoneFile, loadExisting); }
  addConditionalForwarderZone(name: string, masters: string[], timeoutSeconds?: number, useRecursion?: boolean, zoneFile?: string): DnsOpResult { return this.role().addConditionalForwarderZone(name, masters, timeoutSeconds, useRecursion, zoneFile); }
  renameZoneFile(name: string, zoneFile: string): DnsOpResult { return this.role().renameZoneFile(name, zoneFile); }
  setPrimaryZone(name: string, changes: DnsPrimaryZoneChanges): DnsOpResult { return this.role().setPrimaryZone(name, changes); }
  setSecondaryZone(name: string, changes: { masters?: string[]; secureSecondaries?: DnsTransferPolicy; secondaryServers?: string[]; notify?: DnsNotifyPolicy; notifyServers?: string[] }): DnsOpResult {
    return this.role().setSecondaryZone(name, changes);
  }
  setConditionalForwarderMasters(name: string, masters: string[] | undefined, timeoutSeconds?: number, useRecursion?: boolean): DnsOpResult { return this.role().setConditionalForwarderMasters(name, masters, timeoutSeconds, useRecursion); }
  startZoneTransfer(name: string): DnsOpResult { return this.role().startZoneTransfer(name); }
  removeZone(name: string): DnsOpResult { return this.role().removeZone(name); }
  getZone(name: string): DnsZoneInfo | null { return this.role().getZone(name); }
  listZones(): DnsZoneInfo[] { return this.role().listZones(); }

  addRecord(zone: string, name: string, spec: DnsRecordSpec, ttl?: number, createPtr?: boolean, options?: DnsRecordOptions): DnsOpResult { return this.role().addRecord(zone, name, spec, ttl, undefined, createPtr, options); }
  addARecord(zone: string, name: string, ipv4: string, ttl?: number): DnsOpResult { return this.role().addARecord(zone, name, ipv4, ttl); }
  addAaaaRecord(zone: string, name: string, ipv6: string, ttl?: number): DnsOpResult { return this.role().addAaaaRecord(zone, name, ipv6, ttl); }
  addCnameRecord(zone: string, name: string, hostNameAlias: string, ttl?: number): DnsOpResult { return this.role().addCnameRecord(zone, name, hostNameAlias, ttl); }
  addMxRecord(zone: string, name: string, preference: number, mailExchange: string, ttl?: number): DnsOpResult { return this.role().addMxRecord(zone, name, preference, mailExchange, ttl); }
  addPtrRecord(zone: string, name: string, ptrDomainName: string, ttl?: number): DnsOpResult { return this.role().addPtrRecord(zone, name, ptrDomainName, ttl); }
  addSrvRecord(zone: string, name: string, target: { priority: number; weight: number; port: number; target: string }, ttl?: number): DnsOpResult {
    return this.role().addSrvRecord(zone, name, target, ttl);
  }
  removeRecord(zone: string, name: string, type: string, data?: Record<string, string | number>, scope?: string): DnsOpResult { return this.role().removeRecord(zone, name, type, data, scope); }
  replaceRecord(zone: string, name: string, previous: DnsRecordSpec, next: DnsRecordSpec, ttl?: number, scope?: string): DnsOpResult {
    return this.role().replaceRecord(zone, name, previous, next, ttl, scope);
  }
  getRecords(zone: string, name?: string, type?: string, scope?: string): DnsRecordInfo[] | null { return this.role().getRecords(zone, name, type, scope); }
  getZoneScopes(zone: string): DnsZoneScopeListResult { return this.role().getZoneScopes(zone); }
  addZoneScope(zone: string, name: string, loadExisting: boolean): DnsOpResult { return this.role().addZoneScope(zone, name, loadExisting); }
  removeZoneScope(zone: string, name: string): DnsOpResult { return this.role().removeZoneScope(zone, name); }
  setZonePaused(name: string, paused: boolean): DnsOpResult { return this.role().setZonePaused(name, paused); }
  syncZones(name: string | null): DnsOpResult { return this.role().syncZones(name); }
  ageRecords(zone: string, node: string | null, recurse: boolean): DnsOpResult { return this.role().ageRecords(zone, node, recurse); }
  exportZone(name: string, fileName: string): DnsOpResult { return this.role().exportZone(name, fileName); }
  restorePrimaryZone(name: string): DnsOpResult { return this.role().restorePrimaryZone(name); }
  restoreSecondaryZone(name: string): DnsOpResult { return this.role().restoreSecondaryZone(name); }

  setForwarders(addresses: string[]): DnsOpResult { return this.role().setForwarders(addresses); }
  addForwarders(addresses: string[]): DnsOpResult { return this.role().addForwarders(addresses); }
  removeForwarders(addresses: string[]): DnsOpResult { return this.role().removeForwarders(addresses); }
  setForwarderTimeout(seconds: number): DnsOpResult { return this.role().setForwarderTimeout(seconds); }
  setEnableReordering(enabled: boolean): DnsOpResult { return this.role().setEnableReordering(enabled); }
  setZoneAging(name: string, changes: { aging?: boolean; noRefreshSeconds?: number; refreshSeconds?: number; scavengeServers?: string[] }): DnsOpResult { return this.role().setZoneAging(name, changes); }
  getZoneAging(name: string): DnsZoneAgingInfo | null { return this.role().getZoneAging(name); }
  setScavenging(changes: { enabled?: boolean; intervalSeconds?: number; noRefreshSeconds?: number; refreshSeconds?: number; lastScavengeMs?: number; applyOnAllZones?: boolean }): DnsOpResult { return this.role().setScavenging(changes); }
  getScavenging(): DnsScavengingInfo { return this.role().getScavenging(); }
  startScavenging(): number { return this.role().startScavenging(); }
  getForwarders(): string[] { return this.role().getForwarders(); }
  getForwarderInfo(): DnsForwarderInfo { return this.role().getForwarderInfo(); }
  setUseRootHint(enabled: boolean): DnsOpResult { return this.role().setUseRootHint(enabled); }
  getRootHints(): DnsRootHintInfo[] { return this.role().getRootHints(); }
  addRootHint(nameServer: string, address: string): DnsOpResult { return this.role().addRootHint(nameServer, address); }
  removeRootHint(nameServer: string, address?: string): DnsOpResult { return this.role().removeRootHint(nameServer, address); }
  setRootHint(nameServer: string, addresses: string[]): DnsOpResult { return this.role().setRootHint(nameServer, addresses); }
  importRootHints(): DnsOpResult { return this.role().importRootHints(); }
  setRecursion(enabled: boolean): DnsOpResult { return this.role().setRecursion(enabled); }
  isRecursionEnabled(): boolean { return this.role().isRecursionEnabled(); }
  cacheEntries(): DnsCacheEntryInfo[] {
    return this.role().cacheEntries().map(e => ({ name: e.name, type: e.type, ttl: e.ttl, data: e.data }));
  }
  clearCache(): void { this.role().clearCache(); }
  getCacheSettings(): DnsCacheSettings { return this.role().getCacheSettings(); }
  setCacheSettings(changes: Partial<DnsCacheSettings>): DnsOpResult { return this.role().setCacheSettings(changes); }
  getEdnsSettings(): DnsEdnsSettings { return this.role().getEdnsSettings(); }
  setEdnsSettings(changes: Partial<DnsEdnsSettings>): DnsOpResult { return this.role().setEdnsSettings(changes); }
  getServerSettings(): DnsServerSettingEntry[] { return this.role().getServerSettings(); }
  setServerSettings(changes: ReadonlyMap<string, DnsServerSettingValue>): DnsOpResult { return this.role().setServerSettings(changes); }
  getDiagnostics(): DnsDiagnosticsEntry[] { return this.role().getDiagnostics(); }
  setDiagnostics(changes: DnsDiagnosticsChanges): DnsOpResult { return this.role().setDiagnostics(changes); }
  getStatistics(): ServerStatisticsSnapshot { return this.role().getStatistics(); }
  clearStatistics(): void { this.role().clearStatistics(); }
  getZoneStatistics(names: readonly string[], clear: boolean): DnsZoneStatisticsResult { return this.role().getZoneStatistics(names, clear); }
  clearZoneStatistics(names: readonly string[]): DnsOpResult { return this.role().clearZoneStatistics(names); }
  getClientSubnets(): ClientSubnetView[] { return this.role().getClientSubnets(); }
  addClientSubnet(name: string, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult { return this.role().addClientSubnet(name, ipv4, ipv6); }
  changeClientSubnet(name: string, action: ClientSubnetAction, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult { return this.role().changeClientSubnet(name, action, ipv4, ipv6); }
  removeClientSubnet(name: string): DnsOpResult { return this.role().removeClientSubnet(name); }
  getResponseRateLimiting(): ResponseRateLimitingSettings { return this.role().getResponseRateLimiting(); }
  setResponseRateLimiting(changes: ResponseRateLimitingChanges): DnsOpResult { return this.role().setResponseRateLimiting(changes); }
  getRateLimitingExceptionLists(): PolicyView[] { return this.role().getRateLimitingExceptionLists(); }
  addRateLimitingExceptionList(spec: NewPolicy): DnsOpResult { return this.role().addRateLimitingExceptionList(spec); }
  changeRateLimitingExceptionList(name: string, changes: PolicyChanges): DnsOpResult { return this.role().changeRateLimitingExceptionList(name, changes); }
  removeRateLimitingExceptionList(name: string): DnsOpResult { return this.role().removeRateLimitingExceptionList(name); }
  getQueryResolutionPolicies(zone: string | null): DnsPolicyListResult { return this.role().getQueryResolutionPolicies(zone); }
  addQueryResolutionPolicy(zone: string | null, spec: NewPolicy): DnsOpResult { return this.role().addQueryResolutionPolicy(zone, spec); }
  changeQueryResolutionPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult { return this.role().changeQueryResolutionPolicy(zone, name, changes); }
  removeQueryResolutionPolicy(zone: string | null, name: string): DnsOpResult { return this.role().removeQueryResolutionPolicy(zone, name); }
  getZoneTransferPolicies(zone: string | null): DnsPolicyListResult { return this.role().getZoneTransferPolicies(zone); }
  addZoneTransferPolicy(zone: string | null, spec: NewPolicy): DnsOpResult { return this.role().addZoneTransferPolicy(zone, spec); }
  changeZoneTransferPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult { return this.role().changeZoneTransferPolicy(zone, name, changes); }
  removeZoneTransferPolicy(zone: string | null, name: string): DnsOpResult { return this.role().removeZoneTransferPolicy(zone, name); }
  setPolicyEnabled(zone: string | null, name: string | null, enabled: boolean): DnsOpResult { return this.role().setPolicyEnabled(zone, name, enabled); }
  getRecursionScopes(): RecursionScopeView[] { return this.role().getRecursionScopes(); }
  addRecursionScope(name: string, forwarders: readonly string[], enableRecursion: boolean): DnsOpResult { return this.role().addRecursionScope(name, forwarders, enableRecursion); }
  changeRecursionScope(name: string, changes: RecursionScopeChanges): DnsOpResult { return this.role().changeRecursionScope(name, changes); }
  removeRecursionScope(name: string): DnsOpResult { return this.role().removeRecursionScope(name); }
  getGlobalNames(): DnsGlobalNames { return this.role().getGlobalNames(); }
  setGlobalNames(changes: Partial<DnsGlobalNames>): DnsOpResult { return this.role().setGlobalNames(changes); }
  getGlobalQueryBlock(): GlobalQueryBlock { return this.role().getGlobalQueryBlock(); }
  setGlobalQueryBlock(changes: { enabled?: boolean; list?: readonly string[] }): DnsOpResult { return this.role().setGlobalQueryBlock(changes); }

  setZoneDynamicUpdate(zone: string, mode: DnsDynamicUpdateMode): DnsOpResult {
    return this.role().setZoneDynamicUpdate(zone, mode);
  }
  addTsigKey(name: string, algorithm: string, secret: string): DnsOpResult {
    return this.role().addTsigKey(name, algorithm, secret);
  }
  removeTsigKey(name: string): DnsOpResult { return this.role().removeTsigKey(name); }
  listTsigKeys(): { name: string; algorithm: string }[] { return this.role().listTsigKeys(); }
  addTrustAnchor(name: string, cryptoAlgorithm: string, base64: string): DnsOpResult {
    return this.role().addTrustAnchor(name, cryptoAlgorithm, base64);
  }
  removeTrustAnchor(name: string): DnsOpResult { return this.role().removeTrustAnchor(name); }
  listTrustAnchors(): { name: string; keyTag: number; cryptoAlgorithm: string; digest: string }[] {
    return this.role().listTrustAnchors();
  }
}

// ── DHCP Server adapter (PRD-Windows-Server.md §5 P8) ────────────────────

class WindowsDhcpServerAdapter implements IDhcpServerProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string): void {
    if (!this.pc.getRoleManager()?.isInstalled('DHCP')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  private role() {
    this.requireRole('DhcpServer cmdlet');
    const role = this.pc.getDhcpServerRole();
    if (!role) throw new Error('DhcpServer cmdlet : The DHCP Server service is not available on this computer.');
    return role;
  }

  v6() { return this.role().v6; }

  addScope(name: string, startRange: string, endRange: string, subnetMask: string, leaseDurationSeconds?: number): DhcpOpResult {
    return this.role().addScope(name, startRange, endRange, subnetMask, leaseDurationSeconds);
  }
  getScope(name: string): DhcpScopeInfo | null { return this.role().getScope(name); }
  listScopes(): DhcpScopeInfo[] { return this.role().listScopes(); }

  addExclusionRange(startRange: string, endRange: string): DhcpOpResult { return this.role().addExclusionRange(startRange, endRange); }
  addReservation(scopeName: string, ipAddress: string, clientId: string): DhcpOpResult { return this.role().addReservation(scopeName, ipAddress, clientId); }
  setOptionValue(scopeName: string | undefined, optionId: number, values: string[]): DhcpOpResult { return this.role().setOptionValue(scopeName, optionId, values); }
  getLeases(scopeName?: string): DhcpLeaseInfo[] { return this.role().getLeases(scopeName); }

  setScope(name: string, changes: { newName?: string; leaseDuration?: number; state?: 'Active' | 'Inactive' }): DhcpOpResult {
    return this.role().setScope(name, changes);
  }
  removeScope(name: string): DhcpOpResult { return this.role().removeScope(name); }
  listExclusionRanges() { return this.role().listExclusionRanges(); }
  removeExclusionRange(startRange: string, endRange: string): DhcpOpResult {
    return this.role().removeExclusionRange(startRange, endRange);
  }
  listReservations(scopeName?: string) { return this.role().listReservations(scopeName); }
  removeReservation(scopeName: string, ipAddress: string): DhcpOpResult {
    return this.role().removeReservation(scopeName, ipAddress);
  }
  removeLease(ipAddress: string): DhcpOpResult { return this.role().removeLease(ipAddress); }
  hasScope(scopeName: string) { return this.role().hasScope(scopeName); }
  listOptionValues(scopeName?: string) { return this.role().listOptionValues(scopeName); }
  removeOptionValue(scopeName: string | undefined, optionId: number): DhcpOpResult {
    return this.role().removeOptionValue(scopeName, optionId);
  }
  scopeStatistics(scopeName: string) { return this.role().scopeStatistics(scopeName); }
  serverStatistics() { return this.role().serverStatistics(); }

  authorizeInDC(dnsName?: string, ipAddress?: string): DhcpOpResult { return this.role().authorizeInDC(dnsName, ipAddress); }
  registeredIdentity(): { dnsName: string | null; ipAddress: string | null } { return this.role().registeredIdentity(); }
  listBindings() { return this.role().listBindings(); }
  getDnsSettings() { return this.role().getDnsSettings(); }
  setDnsSettings(changes: Record<string, unknown>) {
    return this.role().setDnsSettings(changes as Parameters<ReturnType<WindowsPC['getDhcpServerRole']>['setDnsSettings']>[0]);
  }
  isAuthorizedInDC(): boolean { return this.role().isAuthorizedInDC(); }
  isRegisteredInDC(): boolean { return this.role().isRegisteredInDC(); }
  revokeInDC(): DhcpOpResult { return this.role().revokeInDC(); }
  getConflictDetectionAttempts(): number { return this.role().getConflictDetectionAttempts(); }
  setConflictDetectionAttempts(attempts: number): DhcpOpResult {
    return this.role().setConflictDetectionAttempts(attempts);
  }
  serverAddress(): string { return this.pc.getPorts()[0]?.getIPAddress()?.toString() ?? ''; }
  serverName(): string { return this.pc.getHostname(); }

  addFailover(request: DhcpFailoverRequest): DhcpOpResult { return this.role().addFailover(request); }
  getFailover(name: string) { return this.role().getFailover(name); }
  listFailovers() { return this.role().listFailovers(); }
  setFailover(name: string, changes: DhcpFailoverChanges): DhcpOpResult { return this.role().setFailover(name, changes); }
  removeFailover(name: string, force: boolean): DhcpOpResult { return this.role().removeFailover(name, force); }
  replicateFailover(name: string, scopeIds: readonly string[] | undefined, force: boolean): DhcpOpResult {
    return this.role().replicateFailover(name, scopeIds, force);
  }
}

// ── NPS (RADIUS) adapter (PRD-Windows-Server.md §5 P9) ───────────────────

class WindowsNpsAdapter implements INpsProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string): void {
    if (!this.pc.getRoleManager()?.isInstalled('NPAS')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  private role() {
    this.requireRole('NPS cmdlet');
    const role = this.pc.getNpsRole();
    if (!role) throw new Error('NPS cmdlet : The Network Policy Server service is not available on this computer.');
    return role;
  }

  addNasClient(name: string, ipAddress: string, sharedSecret: string, nasType?: string): NpsOpResult {
    return this.role().addNasClient(name, ipAddress, sharedSecret, nasType);
  }
  removeNasClient(name: string): NpsOpResult { return this.role().removeNasClient(name); }
  getNasClient(name: string): NasClientInfo | null { return this.role().getNasClient(name); }
  listNasClients(): NasClientInfo[] { return this.role().listNasClients(); }

  addNetworkPolicy(name: string, group: string, vlanId?: number, sessionTimeoutSec?: number): NpsOpResult {
    return this.role().addNetworkPolicy(name, group, { vlanId, sessionTimeoutSec });
  }
  removeNetworkPolicy(name: string): NpsOpResult { return this.role().removeNetworkPolicy(name); }
  listNetworkPolicies(): NetworkPolicyInfo[] { return this.role().listNetworkPolicies(); }

  addConnectionRequestPolicy(name: string, conditions: ConnectionRequestPolicyConditionsInfo): NpsOpResult {
    return this.role().addConnectionRequestPolicy(name, conditions);
  }
  removeConnectionRequestPolicy(name: string): NpsOpResult { return this.role().removeConnectionRequestPolicy(name); }
  listConnectionRequestPolicies(): ConnectionRequestPolicyInfo[] { return this.role().listConnectionRequestPolicies(); }

  setSqlAccounting(enabled: boolean): NpsOpResult { return this.role().setSqlAccounting(enabled); }
  isSqlAccountingEnabled(): boolean { return this.role().isSqlAccountingEnabled(); }

  queryAccounting(sql: string): Record<string, PSValue>[] | null {
    const rs = this.role().queryAccounting(sql);
    if (!rs) return null;
    return rs.rows.map((row) => {
      const obj: Record<string, PSValue> = {};
      rs.columns.forEach((col, i) => { obj[col.name] = row[i] as PSValue; });
      return obj;
    });
  }
}

function toServiceInfo(
  s: import('@/network/devices/windows/WindowsServiceManager').WindowsService,
  mgr: import('@/network/devices/windows/WindowsServiceManager').WindowsServiceManager,
  procMgr: import('@/network/devices/windows/WindowsProcessManager').WindowsProcessManager,
): ServiceInfo {
  return {
    name: s.name,
    displayName: s.displayName,
    description: s.description,
    state: String(s.state),
    startType: String(s.startType),
    serviceType: String(s.serviceType),
    binaryPath: s.binaryPath,
    account: s.account,
    dependencies: [...s.dependencies],
    dependents: mgr.getAllDependents(s.name).map(d => d.name),
    canPauseAndContinue: s.canPauseAndContinue,
    canShutdown: s.acceptsShutdown,
    canStop: s.state === 'Running' && !s.critical && !s.protected,
    processId: procMgr.getPidForService(s.name),
  };
}

// ── Process adapter ────────────────────────────────────────────────────────

class WindowsProcessAdapter implements IProcessProvider {
  constructor(private readonly pc: WindowsPC) {}

  private elevatedAccount: string | null = null;

  private mgr() { return this.pc.getProcessManager(); }
  private isAdmin(): boolean { return this.pc.getUserManager().isCurrentUserAdmin(); }
  private info(p: import('@/network/devices/windows/WindowsProcessManager').WindowsProcess): ProcessInfo {
    return toProcessInfo(p, this.mgr().qualifiedOwner(p, this.pc.getUserManager().currentUser, this.pc.getHostname()));
  }

  listProcesses(nameFilter?: string): ProcessInfo[] {
    const all = this.mgr().getAllProcesses();
    const filtered = nameFilter
      ? all.filter(p => p.name.toLowerCase().includes(nameFilter.toLowerCase()))
      : all;
    return filtered.map(p => this.info(p));
  }
  getProcess(nameOrPid: string | number): ProcessInfo | null {
    if (typeof nameOrPid === 'number') {
      const p = this.mgr().getProcess(nameOrPid);
      return p ? this.info(p) : null;
    }
    const byName = this.mgr().getProcessesByName(nameOrPid);
    return byName.length > 0 ? this.info(byName[0]) : null;
  }
  killProcess(nameOrPid: string | number): string {
    if (typeof nameOrPid === 'number') {
      return this.mgr().killProcess(nameOrPid, true, this.isAdmin());
    }
    return this.mgr().killByName(nameOrPid, true, this.isAdmin(), false);
  }
  startProcess(imageName: string, opts?: { arguments?: string; user?: string }): ProcessInfo | null {
    const mgr = this.mgr();
    // Parent the new process to explorer.exe (interactive shell session).
    const parent = mgr.getAllProcesses().find(p => p.name.toLowerCase() === 'explorer.exe');
    const ppid = parent?.pid ?? 1;
    const spawned = mgr.spawnProcess(
      imageName,
      ppid,
      opts?.user ?? (this.pc as unknown as { getCurrentUser?: () => string }).getCurrentUser?.() ?? 'User',
      { session: 'Console', sessionId: 1 },
    );
    return spawned ? this.info(spawned) : null;
  }
  requestElevation(imageName: string): 'granted' | 'cancelled' | 'denied' {
    const answer = this.pc.requestElevation(imageName);
    if (answer.outcome === 'granted') this.elevatedAccount = answer.account;
    return answer.outcome;
  }
  startElevated(imageName: string, opts: { arguments?: string }): ProcessInfo | null {
    const account = this.elevatedAccount ?? this.pc.getUserManager().currentUser;
    this.elevatedAccount = null;
    const parent = this.mgr().getAllProcesses().find(p => p.name.toLowerCase() === 'explorer.exe');
    const spawned = this.mgr().spawnProcess(imageName, parent?.pid ?? 1, account, { session: 'Console', sessionId: 1, elevation: 'full' });
    this.pc.noteElevatedLaunch({ program: imageName, commandArguments: opts.arguments ?? '', account });
    return spawned ? this.info(spawned) : null;
  }
  checkCredential(userName: string, password: string): boolean {
    return this.pc.checkPassword(userName, password);
  }
}

function toProcessInfo(p: import('@/network/devices/windows/WindowsProcessManager').WindowsProcess, owner: string): ProcessInfo {
  return {
    pid: p.pid,
    startedAtMs: p.startedAtMs,
    name: p.name,
    ppid: p.ppid,
    owner,
    handles: p.handles,
    npmK: p.npmK,
    pmK: p.pmK,
    wsK: p.wsK,
    cpuSec: p.cpuSec,
    threads: p.threads,
    cpuPercent: p.cpuPercent,
    status: p.status,
    sessionId: p.sessionId,
    critical: p.critical,
    path: p.imagePath ?? shippedImagePath(p.name),
  };
}

// ── User / group adapter ───────────────────────────────────────────────────

class WindowsUserAdapter implements IUserProvider {
  constructor(private readonly pc: WindowsPC) {}

  private mgr() { return this.pc.getUserManager(); }

  listUsers(): UserInfo[] {
    return this.mgr().getAllUsers().map((user) => toUserInfo(user, this.mgr()));
  }
  getUser(name: string): UserInfo | null {
    const u = this.mgr().getUser(name);
    return u ? toUserInfo(u, this.mgr()) : null;
  }
  createUser(name: string, opts: { password?: string; fullName?: string; description?: string; noPassword?: boolean }): string {
    return this.mgr().createUser(name, opts.password ?? '', {
      fullName: opts.fullName,
      description: opts.description,
      noPassword: opts.noPassword,
    });
  }
  removeUser(name: string): string {
    return this.mgr().deleteUser(name);
  }
  setUser(name: string, opts: LocalUserChanges): string {
    const m = this.mgr();
    const msgs: string[] = [];
    if (opts.fullName !== undefined)     msgs.push(m.setUserProperty(name, 'fullName',    opts.fullName));
    if (opts.description !== undefined)  msgs.push(m.setUserProperty(name, 'description', opts.description));
    if (opts.password !== undefined)     msgs.push(m.setUserProperty(name, 'password',    opts.password));
    if (opts.accountExpires !== undefined) {
      msgs.push(m.setUserProperty(name, 'expires', opts.accountExpires === null
        ? 'never'
        : `${opts.accountExpires.getUTCMonth() + 1}/${opts.accountExpires.getUTCDate()}/${opts.accountExpires.getUTCFullYear()}`));
    }
    if (opts.userMayChangePassword !== undefined) msgs.push(m.setUserProperty(name, 'passwordchg', opts.userMayChangePassword ? 'yes' : 'no'));
    if (opts.passwordNeverExpires !== undefined) msgs.push(m.setUserProperty(name, 'passwordneverexpires', opts.passwordNeverExpires ? 'yes' : 'no'));
    if (opts.enabled === true)           msgs.push(m.enableUser(name));
    if (opts.enabled === false)          msgs.push(m.disableUser(name));
    return msgs.filter(Boolean).join('\n');
  }
  changePassword(name: string, oldPassword: string, newPassword: string): string {
    return this.mgr().changePassword(name, oldPassword, newPassword);
  }
  enableUser(name: string): string {
    return this.mgr().enableUser(name);
  }
  disableUser(name: string): string {
    return this.mgr().disableUser(name);
  }
  renameUser(oldName: string, newName: string): string {
    return this.mgr().renameUser(oldName, newName);
  }
  renameGroup(oldName: string, newName: string): string {
    return this.mgr().renameGroup(oldName, newName);
  }

  listGroups(): GroupInfo[] {
    return this.mgr().getAllGroups().map(toGroupInfo);
  }
  getGroup(name: string): GroupInfo | null {
    const g = this.mgr().getGroup(name);
    return g ? toGroupInfo(g) : null;
  }
  createGroup(name: string, opts?: { description?: string }): string {
    return this.mgr().createGroup(name, opts?.description ?? '');
  }
  describeGroup(name: string, description: string): string {
    return this.mgr().describeGroup(name, description);
  }
  removeGroup(name: string): string {
    return this.mgr().deleteGroup(name);
  }
  addGroupMember(group: string, member: string): string {
    return this.mgr().addGroupMember(group, member);
  }
  removeGroupMember(group: string, member: string): string {
    return this.mgr().removeGroupMember(group, member);
  }
  getGroupMembers(group: string): GroupMemberInfo[] {
    const g = this.mgr().getGroup(group);
    if (!g) return [];
    this.pc.announceGroupEnumeration('group-members', g.name, POWERSHELL_HOST_APPLICATION);
    return g.members.map((member): GroupMemberInfo => {
      const local = this.mgr().getUser(member);
      if (local) return { objectClass: 'User', name: `${this.pc.getHostname().toUpperCase()}\\${local.name}`, principalSource: 'Local', sid: local.sid };
      const wellKnown = member.startsWith('NT AUTHORITY\\') ? this.mgr().resolveAccountSid(member) : undefined;
      if (wellKnown !== undefined) return { objectClass: 'Group', name: member, principalSource: 'Unknown', sid: wellKnown };
      const principal = this.mgr().domainPrincipal(member);
      return { objectClass: principal?.kind ?? 'User', name: member, principalSource: 'ActiveDirectory', sid: principal?.sid ?? '' };
    });
  }
  isAdmin(userName: string): boolean {
    return this.mgr().isAdmin(userName);
  }
  administersNow(userName: string): boolean {
    const current = userName.toLowerCase() === this.mgr().currentUser.toLowerCase();
    return current ? this.mgr().isCurrentUserAdmin() : this.mgr().isAdmin(userName);
  }
}

function toUserInfo(
  u: import('@/network/devices/windows/WindowsUserManager').WindowsUser,
  manager: import('@/network/devices/windows/WindowsUserManager').WindowsUserManager,
): UserInfo {
  const expiresAt = manager.passwordExpiresAt(u.name);
  return {
    name: u.name,
    fullName: u.fullName,
    description: u.description,
    sid: u.sid,
    enabled: u.enabled,
    passwordRequired: u.passwordRequired,
    lastLogon: u.lastLogon,
    passwordLastSet: u.passwordLastSet ?? null,
    accountExpires: u.accountExpires,
    userMayChangePassword: u.userMayChangePassword,
    passwordExpires: expiresAt === null ? null : new Date(expiresAt),
    passwordChangeableDate: u.passwordLastSet === null
      ? null : new Date(u.passwordLastSet.getTime() + manager.passwordMinimumAgeDays() * 86_400_000),
  };
}
function toGroupInfo(g: import('@/network/devices/windows/WindowsUserManager').WindowsGroup): GroupInfo {
  return {
    name: g.name,
    description: g.description,
    sid: g.sid,
    members: [...g.members],
  };
}

// ── Registry adapter (direct delegation — same string-returning shape) ─────

class WindowsRegistryAdapter implements IRegistryProvider {
  // Held at provider-construction time so the interpreter and the legacy
  // executor can share the same in-memory hive (see WindowsPSProviders ctor).
  constructor(
    private readonly reg: PSRegistryProvider,
    private readonly mayAccess: (path: string, right: RegistryRight) => boolean,
    private readonly describe: (security: RegistrySecurity, group: string) => string,
  ) {}

  private refused(cmdlet: string, path: string, right: RegistryRight): string | null {
    return this.mayAccess(path, right) ? null : `${cmdlet}: Requested registry access is not allowed.`;
  }

  private refusedOnKey(cmdlet: string, path: string, right: RegistryRight): string | null {
    return this.reg.testPath(path) ? this.refused(cmdlet, path, right) : null;
  }

  testPath(path: string): boolean { return this.reg.testPath(path); }
  keyInfo(path: string) { return this.reg.keyInfo(path); }
  childKeyInfos(path: string) { return this.reg.childKeyInfos(path); }
  readRefusal(path: string): string | null { return this.mayAccess(path, 'ReadKey') ? null : 'Requested registry access is not allowed.'; }
  securityOf(path: string) { return this.reg.securityOf(path); }
  sddlOf(security: RegistrySecurity, group: string): string { return this.describe(security, group); }
  secure(path: string, security: { readonly isProtected: boolean; readonly rules: readonly RegistryAce[] }): string {
    const refusal = this.refusedOnKey('Set-Acl', path, 'ChangePermissions');
    if (refusal !== null) return refusal;
    this.reg.secure(path, security);
    return '';
  }
  newItem(path: string, force: boolean): string {
    return this.refused('New-Item', path, 'CreateSubKey') ?? this.reg.newItem(path, force);
  }
  removeItem(path: string, recurse: boolean): string {
    return this.refusedOnKey('Remove-Item', path, 'Delete') ?? this.reg.removeItem(path, recurse);
  }
  getItemProperty(path: string, name?: string): string { return this.reg.getItemProperty(path, name); }
  getItemPropertyValues(path: string) { return this.reg.getItemPropertyValues(path); }
  setItemProperty(path: string, name: string, value: string | number, type?: RegistryValueType): string {
    return this.refusedOnKey('Set-ItemProperty', path, 'SetValue') ?? this.reg.setItemProperty(path, name, value, type);
  }
  removeItemProperty(path: string, name: string): string {
    return this.refusedOnKey('Remove-ItemProperty', path, 'SetValue') ?? this.reg.removeItemProperty(path, name);
  }
  getPSDrive(): string { return this.reg.getPSDrive(); }
}

// ── Event-log adapter (minimal — returns parsed shape where possible) ──────

class WindowsEventLogAdapter implements IEventLogProvider {
  constructor(private readonly log: PSEventLogProvider) {}

  listLogs() {
    return this.log.getAllLogsStructured();
  }
  getLogStatus(logName: string) { return this.log.getLogStatus(logName); }
  providers() { return this.log.getProvidersStructured(); }
  readExportedEntries(path: string) { return this.log.readExportedEntries(path); }
  callerMayRead(logName: string) { return this.log.callerMay(logName, 'read'); }
  getEntries(logName: string, opts?: { newest?: number; entryType?: string; source?: string }): EventLogEntryInfo[] {
    return this.log.getEntriesStructured(logName, opts ?? {}) ?? [];
  }
}

// ── Network adapter ────────────────────────────────────────────────────────

interface NetworkStateRefs {
  readonly extraIPs:             Map<string, NetIPAddressEntry>;
  readonly extraRoutes:          Map<string, NetRouteEntry>;
  readonly firewallRules: Map<string, NetFirewallRuleEntry>;
  readonly networkProfiles:      Map<number, string>;
}

class WindowsNetworkAdapter implements INetworkProvider {
  constructor(
    private readonly pc: WindowsPC,
    private readonly state: NetworkStateRefs,
  ) {}

  // ─ Hostname / adapters / IP enumeration ─────────────────────────────────

  getHostname(): string {
    return (this.pc as unknown as { name: string }).name;
  }
  getAdapters(): NetAdapterEntry[] {
    return this.pc.getPorts().map((port) => {
      const portName = port.getName();
      const connected = port.isOperationallyUp();
      const aggregated = this.pc.aggregateLinkSpeedMbps(portName);
      const card = this.pc.adapterIdentityOf(portName);
      return {
        portName,
        name: this.pc.adapterAlias(portName),
        interfaceDescription: card.description,
        interfaceGuid: card.guid,
        ifIndex: card.ifIndex,
        status: port.isAdminDown() ? 'Disabled' : (connected ? 'Up' : 'Disconnected'),
        macAddress: port.getMAC().toString(),
        linkSpeed: connected
          ? formatLinkSpeedMbps(aggregated ?? port.getNegotiatedSpeed())
          : '0 bps',
        mtu: port.getMTU(),
        physical: !port.isCarrierless() && this.pc.getVlanSubInterface(portName) === undefined,
        hidden: false,
      };
    });
  }
  getNicTeams(): NicTeamInfo[] {
    return [...this.pc.getNicTeams().values()].map(t => ({
      name: t.name,
      members: t.members.map(m => toDisplayName(m.name)),
      teamNics: t.teamNics.map(n => n.name),
      teamingMode: t.teamingMode,
      loadBalancingAlgorithm: t.loadBalancingAlgorithm,
      lacpTimer: t.lacpTimer,
      status: teamStatus(t.members, n => this.pc.activeTeamMembers(t).includes(n)),
    }));
  }

  newNicTeam(request: NewNicTeamRequest): string {
    const membres: TeamMember[] = [];
    for (const brut of request.teamMembers) {
      const port = toPortName(brut) ?? brut;
      membres.push({ name: port, adminMode: 'Active' });
    }
    const mode = request.teamingMode
      ? normaliseTeamingMode(request.teamingMode) : 'SwitchIndependent';
    if (!mode) return `'${request.teamingMode}' is not a valid teaming mode.`;
    const algo = request.loadBalancingAlgorithm
      ? normaliseLbAlgorithm(request.loadBalancingAlgorithm) : 'Dynamic';
    if (!algo) return `'${request.loadBalancingAlgorithm}' is not a valid load balancing algorithm.`;
    const timer = request.lacpTimer ? normaliseLacpTimer(request.lacpTimer) : 'Slow';
    if (!timer) return `'${request.lacpTimer}' is not a valid LACP timer.`;
    return this.pc.createNicTeam({
      name: request.name,
      members: membres,
      teamNics: [{ name: request.teamNicName ?? request.name, vlanId: null, primary: true }],
      teamingMode: mode,
      loadBalancingAlgorithm: algo,
      lacpTimer: timer,
    });
  }

  setNicTeam(name: string, request: SetNicTeamRequest): string {
    const team = this.pc.getNicTeam(name);
    if (!team) return `The team '${name}' was not found.`;
    if (request.teamingMode !== undefined) {
      const mode = normaliseTeamingMode(request.teamingMode);
      if (!mode) return `'${request.teamingMode}' is not a valid teaming mode.`;
      team.teamingMode = mode;
    }
    if (request.loadBalancingAlgorithm !== undefined) {
      const algo = normaliseLbAlgorithm(request.loadBalancingAlgorithm);
      if (!algo) return `'${request.loadBalancingAlgorithm}' is not a valid load balancing algorithm.`;
      team.loadBalancingAlgorithm = algo;
    }
    if (request.lacpTimer !== undefined) {
      const timer = normaliseLacpTimer(request.lacpTimer);
      if (!timer) return `'${request.lacpTimer}' is not a valid LACP timer.`;
      team.lacpTimer = timer;
    }
    this.pc.applyNicTeam(team.name);
    return '';
  }

  removeNicTeam(name: string): string {
    return this.pc.removeNicTeam(name) ? '' : `The team '${name}' was not found.`;
  }

  getNicTeamMembers(team?: string): NicTeamMemberInfo[] {
    const out: NicTeamMemberInfo[] = [];
    for (const t of this.pc.getNicTeams().values()) {
      if (team !== undefined && t.name.toLowerCase() !== team.toLowerCase()) continue;
      const actifs = this.pc.activeTeamMembers(t);
      for (const m of t.members) {
        const port = this.pc.getPort(m.name);
        const vitesse = port?.isOperationallyUp()
          ? formatLinkSpeedMbps(port.getNegotiatedSpeed()) : '0 bps';
        out.push({
          name: toDisplayName(m.name),
          interfaceDescription: toDisplayName(m.name),
          team: t.name,
          administrativeMode: m.adminMode,
          operationalStatus: memberStatus(
            m, port?.isOperationallyUp() === true, actifs.includes(m.name), t.teamingMode),
          transmitLinkSpeed: vitesse,
          receiveLinkSpeed: vitesse,
          failureReason: memberFailureReason(
            m, port?.isOperationallyUp() === true, actifs.includes(m.name), t.teamingMode),
        });
      }
    }
    return out;
  }

  getNicTeamNics(team?: string): NicTeamNicInfo[] {
    const out: NicTeamNicInfo[] = [];
    for (const t of this.pc.getNicTeams().values()) {
      if (team !== undefined && t.name.toLowerCase() !== team.toLowerCase()) continue;
      for (const nic of t.teamNics) {
        out.push({
          name: nic.name, team: t.name, vlanId: nic.vlanId,
          primary: nic.primary, isDefault: nic.primary && nic.vlanId === null,
        });
      }
    }
    return out;
  }

  addNicTeamNic(team: string, vlanId: number, name?: string): string {
    return this.pc.addNicTeamNic(team, vlanId, name);
  }

  removeNicTeamNic(team: string, vlanId: number): string {
    return this.pc.removeNicTeamNic(team, vlanId);
  }

  setNicTeamNic(name: string, patch: { vlanId?: number; isDefault?: boolean }): string {
    return this.pc.setNicTeamNic(name, patch);
  }

  addNicTeamMember(team: string, name: string, administrativeMode?: string): string {
    const mode = administrativeMode ? normaliseAdminMode(administrativeMode) : 'Active';
    if (!mode) return `'${administrativeMode}' is not a valid administrative mode.`;
    return this.pc.addNicTeamMember(team, { name: toPortName(name) ?? name, adminMode: mode });
  }

  setNicTeamMember(name: string, administrativeMode: string): string {
    const mode = normaliseAdminMode(administrativeMode);
    if (!mode) return `'${administrativeMode}' is not a valid administrative mode.`;
    const port = toPortName(name) ?? name;
    const team = this.pc.teamOwning(port);
    if (!team) return `The network adapter '${name}' is not a member of any team.`;
    const membre = team.members.find(m => m.name.toLowerCase() === port.toLowerCase());
    if (!membre) return `The network adapter '${name}' is not a member of any team.`;
    membre.adminMode = mode;
    this.pc.applyNicTeam(team.name);
    return '';
  }

  removeNicTeamMember(name: string): string {
    return this.pc.removeNicTeamMember(toPortName(name) ?? name);
  }

  getAdapter(name: string): NetAdapterEntry | null {
    return resolveAdapter(this.getAdapters(), name);
  }
  private portNameFor(name: string): string {
    return resolveAdapterPortName(name, this.pc.getPortsMap().values()) ?? name;
  }
  getAdapterStatistics(name: string): AdapterStatisticsInfo | null {
    const adapter = this.getAdapter(name);
    if (!adapter) return null;
    const portName = toPortName(name) ?? name;
    const ports = (this.pc as unknown as {
      getPorts: () => Array<{
        name: string;
        getCounters: () => { framesIn: number; framesOut: number; bytesIn: number; bytesOut: number; errorsIn: number; errorsOut: number; dropsIn: number; dropsOut: number };
      }>;
    }).getPorts();
    const port = ports.find(p => p.name.toLowerCase() === portName.toLowerCase())
      ?? ports.find(p => toDisplayName(p.name).toLowerCase() === adapter.name.toLowerCase());
    if (!port) return null;
    const c = port.getCounters();
    return {
      name: adapter.name,
      receivedBytes: c.bytesIn,
      receivedUnicastPackets: c.framesIn,
      receivedDiscardedPackets: c.dropsIn,
      receivedPacketErrors: c.errorsIn,
      sentBytes: c.bytesOut,
      sentUnicastPackets: c.framesOut,
      outboundDiscardedPackets: c.dropsOut,
      outboundPacketErrors: c.errorsOut,
    };
  }
  getIPAddresses(ifAlias?: string): IPAddressInfo[] {
    const out: IPAddressInfo[] = [];
    // Loopback is always present in real Windows.
    if (!ifAlias || ifAlias.toLowerCase() === LOOPBACK_IFALIAS.toLowerCase()) {
      out.push({
        ipAddress: '127.0.0.1',
        prefixLength: 8,
        ifAlias: LOOPBACK_IFALIAS,
        ifIndex: LOOPBACK_IFINDEX,
        prefixOrigin: 'WellKnown',
        suffixOrigin: 'WellKnown',
        addressFamily: 'IPv4',
      });
      out.push({
        ipAddress: '::1',
        prefixLength: 128,
        ifAlias: LOOPBACK_IFALIAS,
        ifIndex: LOOPBACK_IFINDEX,
        prefixOrigin: 'WellKnown',
        suffixOrigin: 'WellKnown',
        addressFamily: 'IPv6',
      });
    }
    const pc = this.pc as unknown as {
      getPorts: () => Array<{
        name: string;
        getIPAddress: () => unknown;
        getSubnetMask?: () => { toCIDR?: () => number } | null;
        getIPv4Origin?: () => 'manual' | 'dhcp' | 'link-local';
        getIPv6Addresses?: () => Array<{
          address: { toString: () => string };
          prefixLength: number;
          origin: string;
        }>;
      }>;
      getInterfaceLeaseLifetimes?: (ifName: string) => { validSeconds: number; preferredSeconds: number } | null;
    };
    const ports = pc.getPorts();
    const resolvedFilter = ifAlias ? (toPortName(ifAlias) ?? ifAlias) : undefined;
    const filtered = resolvedFilter
      ? ports.filter(p => p.name.toLowerCase() === resolvedFilter.toLowerCase())
      : ports;
    filtered.forEach((p) => {
      const raw = p.getIPAddress();
      if (raw) {
        const ip = String((raw as { toString: () => string }).toString());
        const origin = p.getIPv4Origin?.() ?? 'manual';
        const { prefixOrigin, suffixOrigin } = mapV4Origin(origin);
        const cidr = p.getSubnetMask?.()?.toCIDR?.();
        const lease = origin === 'dhcp' ? (pc.getInterfaceLeaseLifetimes?.(p.name) ?? null) : null;
        out.push({
          ipAddress: ip,
          prefixLength: typeof cidr === 'number' ? cidr : 24,
          ifAlias: this.pc.adapterAlias(p.name),
          ifIndex: this.pc.adapterIfIndexOf(p.name),
          prefixOrigin,
          suffixOrigin,
          addressFamily: ip.includes(':') ? 'IPv6' : 'IPv4',
          validLifetimeSeconds: lease?.validSeconds,
          preferredLifetimeSeconds: lease?.preferredSeconds,
        });
      }
      const ifIndex = this.pc.adapterIfIndexOf(p.name);
      for (const entry of p.getIPv6Addresses?.() ?? []) {
        const rendered = withWindowsZone(entry.address, ifIndex);
        const wellKnown = entry.origin === 'link-local';
        out.push({
          ipAddress: rendered,
          prefixLength: entry.prefixLength,
          ifAlias: this.pc.adapterAlias(p.name),
          ifIndex,
          prefixOrigin: wellKnown ? 'WellKnown' : 'Manual',
          suffixOrigin: wellKnown ? 'Link' : 'Manual',
          addressFamily: 'IPv6',
        });
      }
    });
    // Layer extra IPs (added via New-NetIPAddress) that aren't already
    // mirrored onto a real port — IPv4 additions are applied to the port
    // directly above, so only IPv6/unreachable entries land here.
    const seenIps = new Set(out.map(e => e.ipAddress.toLowerCase()));
    for (const [ip, meta] of this.state.extraIPs) {
      if (seenIps.has(ip.toLowerCase())) continue;
      const metaPortName = toPortName(meta.ifAlias) ?? meta.ifAlias;
      if (resolvedFilter && metaPortName.toLowerCase() !== resolvedFilter.toLowerCase()) continue;
      const ifIndex = ports.findIndex(p => p.name.toLowerCase() === metaPortName.toLowerCase()) + 1;
      out.push({
        ipAddress: ip,
        prefixLength: meta.prefixLength,
        ifAlias: this.pc.adapterAlias(metaPortName),
        ifIndex,
        prefixOrigin: meta.prefixOrigin,
        suffixOrigin: meta.suffixOrigin,
        addressFamily: meta.addressFamily,
        gateway: meta.gateway,
      });
    }
    for (const entry of out) {
      const meta = this.state.extraIPs.get(entry.ipAddress.toLowerCase());
      if (!meta) continue;
      entry.skipAsSource = meta.skipAsSource;
      entry.type = meta.type;
      entry.policyStore = meta.policyStore;
      if (meta.validLifetimeSeconds !== undefined) entry.validLifetimeSeconds = meta.validLifetimeSeconds;
      if (meta.preferredLifetimeSeconds !== undefined) entry.preferredLifetimeSeconds = meta.preferredLifetimeSeconds;
    }
    return out;
  }

  // ─ IP add / remove ──────────────────────────────────────────────────────

  resolveNetInterface(spec: { alias?: string; index?: number }): { alias: string; ifIndex: number } | null {
    const adapters = this.getAdapters();
    if (spec.index !== undefined) {
      const byIndex = adapters.find(a => a.ifIndex === spec.index);
      return byIndex ? { alias: byIndex.name, ifIndex: byIndex.ifIndex } : null;
    }
    if (spec.alias === undefined) return null;
    const wanted = spec.alias.trim();
    const exact = adapters.find(a => a.name.toLowerCase() === wanted.toLowerCase());
    if (exact) return { alias: exact.name, ifIndex: exact.ifIndex };
    const byPort = resolveAdapter(adapters, wanted);
    return byPort ? { alias: byPort.name, ifIndex: byPort.ifIndex } : null;
  }

  setDhcpEnabled(ifAlias: string, enabled: boolean): void {
    if (enabled) return;
    (this.pc as unknown as { disableDhcpOnInterface: (n: string) => void })
      .disableDhcpOnInterface(this.portNameFor(ifAlias));
  }

  addIPAddress(ip: string, prefixLength: number, ifAlias: string, opts?: NetIPAddressOptions): void {
    // Une adresse dont un octet dépasse 255 n'en est pas une. Elle
    // entrait ici sans contrôle et ressortait dans `Get-NetIPAddress` :
    // la machine croyait porter `999.1.1.1`, que `netsh` refusait au
    // même instant sur la même interface.
    if (!ip.includes(':') && !isValidIPv4(ip)) {
      throw new Error(
        `Cannot validate argument on parameter 'IPAddress'. `
        + `The argument "${ip}" is not a valid IPv4 address.`);
    }
    const key = ip.toLowerCase();
    if (this.state.extraIPs.has(key)) {
      throw new Error(`IP address ${ip} already exists.`);
    }
    this.state.extraIPs.set(key, {
      ifAlias,
      prefixLength,
      prefixOrigin: 'Manual',
      suffixOrigin: 'Manual',
      skipAsSource: opts?.skipAsSource ?? false,
      gateway: opts?.gateway,
      addressFamily: ip.includes(':') ? 'IPv6' : 'IPv4',
      type: opts?.type ?? 'Unicast',
      policyStore: opts?.policyStore ?? 'ActiveStore',
      validLifetimeSeconds: opts?.validLifetimeSeconds,
      preferredLifetimeSeconds: opts?.preferredLifetimeSeconds,
    });
    this.setDhcpEnabled(ifAlias, false);
    // Mirror onto the device port so cmd's `ipconfig` / `netsh ipv4 show
    // addresses` see the same address PowerShell just added.
    if (!ip.includes(':')) {
      const ports = this.pc.getPortsMap();
      const portName = this.portNameFor(ifAlias);
      if (ports.has(portName)) {
        const maskOctets = prefixToMaskOctets(prefixLength);
        try {
          (this.pc as unknown as { configureInterface: (n: string, ip: IPAddress, m: SubnetMask) => void })
            .configureInterface(portName, new IPAddress(ip), new SubnetMask(maskOctets));
        } catch { /* ignore — extraIPs already records the assignment */ }
      }
    }
    if (ip.includes(':')) {
      const portName = this.portNameFor(ifAlias);
      if (this.pc.getPortsMap().has(portName)) {
        this.pc.configureIPv6Interface(portName, new IPv6Address(ip), prefixLength);
      }
    }
    if (opts?.gateway) {
      this.addRoute(ip.includes(':') ? '::/0' : '0.0.0.0/0', ifAlias, opts.gateway, 256);
    }
  }
  removeIPAddress(ip: string): void {
    if (ip === '127.0.0.1' || ip === '::1') {
      throw new Error('Cannot remove loopback address.');
    }
    this.state.extraIPs.delete(ip.toLowerCase());
    if (ip.includes(':')) {
      const address = new IPv6Address(ip);
      const carrier = this.pc.getPorts().find(
        (p) => p.getIPv6Addresses().some((e) => e.address.equals(address)),
      );
      if (carrier) this.pc.removeIPv6Interface(carrier.getName(), address);
      return;
    }
    const carrier = this.pc.getPorts().find((p) => String(p.getIPAddress()) === ip);
    if (carrier) this.pc.unconfigureInterface(carrier.getName());
  }

  // ─ Routes ───────────────────────────────────────────────────────────────

  getRoutes(): RouteInfo[] {
    const out: RouteInfo[] = [];
    const real = (this.pc as unknown as {
      getRoutingTable: () => Array<{
        network: { toString(): string }; mask: { toCIDR(): number };
        nextHop: { toString(): string } | null; iface: string; metric: number;
      }>;
    }).getRoutingTable();
    const seen = new Set<string>();
    for (const r of real) {
      const row: RouteInfo = {
        destinationPrefix: `${r.network.toString()}/${r.mask.toCIDR()}`,
        ifAlias: this.pc.adapterAlias(r.iface),
        nextHop: r.nextHop ? r.nextHop.toString() : UNSPECIFIED_NEXT_HOP.IPv4,
        routeMetric: r.metric,
      };
      seen.add(netRouteKey(row));
      out.push(row);
    }
    // Troisieme copie du meme fait, trouvee en verifiant les deux
    // autres : `route print`, `Get-NetRoute` cote cmd et ce fournisseur
    // declaraient chacun leurs routes de bouclage, avec des metriques
    // differentes. Une seule declaration, trois lecteurs.
    for (const lo of WINDOWS_LOOPBACK_ROUTES) {
      const row: RouteInfo = {
        destinationPrefix: `${lo.network}/${lo.prefixLength}`,
        ifAlias: LOOPBACK_IFALIAS, nextHop: UNSPECIFIED_NEXT_HOP.IPv4, routeMetric: lo.metric,
      };
      seen.add(netRouteKey(row));
      out.push(row);
    }
    for (const lo of WINDOWS_LOOPBACK_ROUTES_V6) {
      const row: RouteInfo = {
        destinationPrefix: `${lo.prefix}/${lo.prefixLength}`,
        ifAlias: LOOPBACK_IFALIAS, nextHop: UNSPECIFIED_NEXT_HOP.IPv6, routeMetric: lo.metric,
      };
      seen.add(netRouteKey(row));
      out.push(row);
    }
    const v6 = (this.pc as unknown as {
      getIPv6RoutingTable: () => Array<{
        prefix: { toString(): string }; prefixLength: number;
        nextHop: { toString(): string } | null; iface: string; metric: number;
      }>;
    }).getIPv6RoutingTable();
    for (const r of v6) {
      const row: RouteInfo = {
        destinationPrefix: `${r.prefix.toString()}/${r.prefixLength}`,
        ifAlias: this.pc.adapterAlias(r.iface),
        nextHop: r.nextHop ? r.nextHop.toString() : UNSPECIFIED_NEXT_HOP.IPv6,
        routeMetric: r.metric,
      };
      if (seen.has(netRouteKey(row))) continue;
      seen.add(netRouteKey(row));
      out.push(row);
    }
    for (const meta of this.state.extraRoutes.values()) {
      if (meta.heldByStack || seen.has(netRouteKey(meta))) continue;
      out.push({
        destinationPrefix: meta.destinationPrefix,
        ifAlias: meta.ifAlias,
        nextHop: meta.nextHop,
        routeMetric: meta.metric,
      });
    }
    const adapters = this.getAdapters();
    for (const entry of out) {
      const meta = this.state.extraRoutes.get(netRouteKey(entry));
      entry.addressFamily = entry.destinationPrefix.includes(':') ? 'IPv6' : 'IPv4';
      entry.publish = meta?.publish ?? 'No';
      entry.protocol = meta?.protocol ?? (meta ? 'NetMgmt' : 'Local');
      entry.policyStore = meta?.policyStore ?? 'ActiveStore';
      entry.ifIndex = meta?.ifIndex
        ?? adapters.find(a => a.name.toLowerCase() === entry.ifAlias.toLowerCase())?.ifIndex
        ?? (entry.ifAlias === LOOPBACK_IFALIAS ? LOOPBACK_IFINDEX : 0);
      entry.validLifetimeSeconds = meta?.validLifetimeSeconds;
      entry.preferredLifetimeSeconds = meta?.preferredLifetimeSeconds;
    }
    return out;
  }
  addRoute(dest: string, ifAlias: string, nextHop: string, metric: number, opts?: NetRouteAttributes): void {
    const entry: NetRouteEntry = {
      destinationPrefix: dest, ifAlias, nextHop, metric,
      publish: opts?.publish, protocol: opts?.protocol as NetRouteEntry['protocol'],
      policyStore: opts?.policyStore, ifIndex: opts?.ifIndex,
      addressFamily: opts?.addressFamily as NetRouteEntry['addressFamily'],
      validLifetimeSeconds: opts?.validLifetimeSeconds,
      preferredLifetimeSeconds: opts?.preferredLifetimeSeconds,
    };
    const applied = this.tryApplyRealRoute(dest, nextHop, metric);
    if (applied && opts === undefined) return;
    entry.heldByStack = applied && !this.isDefaultPrefix(dest);
    this.state.extraRoutes.set(netRouteKey(entry), entry);
  }
  removeRoute(route: NetRouteIdentity): void {
    this.state.extraRoutes.delete(netRouteKey(route));
    this.tryRemoveRealRoute(route.destinationPrefix, route.nextHop);
  }
  private parsePrefix(dest: string): { network: IPAddress; mask: SubnetMask } | null {
    const slash = dest.lastIndexOf('/');
    if (slash === -1) return null;
    const network = IPAddress.tryParse(dest.slice(0, slash));
    const length = Number(dest.slice(slash + 1));
    if (network === null || !Number.isInteger(length) || length < 0 || length > 32) return null;
    return { network, mask: new SubnetMask(prefixToMaskOctets(length)) };
  }
  private isDefaultPrefix(dest: string): boolean {
    const parsed = this.parsePrefix(dest);
    return parsed !== null && parsed.mask.toCIDR() === 0;
  }
  private tryApplyRealRoute(dest: string, nextHop: string, metric: number): boolean {
    const parsed = this.parsePrefix(dest);
    const gw = IPAddress.tryParse(nextHop);
    if (!parsed || gw === null || gw.toString() === UNSPECIFIED_NEXT_HOP.IPv4) return false;
    const device = this.pc as unknown as {
      addStaticRoute: (n: IPAddress, m: SubnetMask, g: IPAddress, metric: number) => boolean;
      setDefaultGateway: (g: IPAddress, origin?: 'static' | 'dhcp', metric?: number) => void;
      getDefaultGateway?: () => IPAddress | null;
    };
    if (this.isDefaultPrefix(dest)) {
      const before = device.getDefaultGateway?.() ?? null;
      device.setDefaultGateway(gw, 'static', metric);
      return (device.getDefaultGateway?.() ?? before)?.toString() === gw.toString();
    }
    return device.addStaticRoute(parsed.network, parsed.mask, gw, metric);
  }
  private tryRemoveRealRoute(dest: string, nextHop?: string): boolean {
    const parsed = this.parsePrefix(dest);
    if (!parsed) return false;
    const device = this.pc as unknown as {
      removeRoute: (n: IPAddress, m: SubnetMask, filter?: RouteRemovalFilter) => boolean;
      clearDefaultGateway: () => void;
      getDefaultGateway?: () => IPAddress | null;
    };
    if (this.isDefaultPrefix(dest)) {
      const current = device.getDefaultGateway?.() ?? null;
      if (current === null) return device.removeRoute(parsed.network, parsed.mask);
      if (nextHop !== undefined && current.toString() !== nextHop) return false;
      device.clearDefaultGateway();
      return true;
    }
    const via = nextHop === undefined ? null : IPAddress.tryParse(nextHop);
    return device.removeRoute(parsed.network, parsed.mask, via === null || via.toString() === UNSPECIFIED_NEXT_HOP.IPv4 ? {} : { nextHop: via });
  }
  setRoute(route: NetRouteIdentity, update: NetRouteUpdate): string {
    const key = netRouteKey(route);
    const known = this.state.extraRoutes.get(key);
    if (update.routeMetric !== undefined) {
      const applied = this.getRoutes().find(r => netRouteKey(r) === key);
      if (applied && this.tryRemoveRealRoute(route.destinationPrefix, route.nextHop)) {
        this.tryApplyRealRoute(route.destinationPrefix, route.nextHop, update.routeMetric);
      }
    }
    const entry: NetRouteEntry = known ?? {
      destinationPrefix: route.destinationPrefix,
      ifAlias: route.ifAlias,
      nextHop: route.nextHop,
      metric: this.getRoutes().find(r => netRouteKey(r) === key)?.routeMetric ?? 256,
    };
    if (update.publish !== undefined) entry.publish = update.publish;
    if (update.routeMetric !== undefined) entry.metric = update.routeMetric;
    if (update.validLifetimeSeconds !== undefined) entry.validLifetimeSeconds = update.validLifetimeSeconds;
    if (update.preferredLifetimeSeconds !== undefined) {
      entry.preferredLifetimeSeconds = update.preferredLifetimeSeconds;
    }
    this.state.extraRoutes.set(key, entry);
    return '';
  }
  setIPAddress(ip: string, ifAlias: string, opts: NetIPAddressUpdate): string {
    if (ip === '127.0.0.1' || ip === '::1') return 'Cannot modify loopback address.';
    const key = ip.toLowerCase();
    const cur = this.state.extraIPs.get(key);
    if (cur) {
      if (opts.prefixLength !== undefined) cur.prefixLength = opts.prefixLength;
      if (opts.skipAsSource !== undefined) cur.skipAsSource = opts.skipAsSource;
      if (opts.validLifetimeSeconds !== undefined) cur.validLifetimeSeconds = opts.validLifetimeSeconds;
      if (opts.preferredLifetimeSeconds !== undefined) cur.preferredLifetimeSeconds = opts.preferredLifetimeSeconds;
    }
    if (opts.prefixLength !== undefined && !ip.includes(':')) {
      const ports = this.pc.getPortsMap();
      const portName = this.portNameFor(ifAlias);
      const port = ports.get(portName);
      if (port && String(port.getIPAddress()) === ip) {
        (this.pc as unknown as { configureInterface: (n: string, a: IPAddress, m: SubnetMask) => void })
          .configureInterface(portName, new IPAddress(ip), new SubnetMask(prefixToMaskOctets(opts.prefixLength)));
      }
    }
    return '';
  }

  // ─ DNS ──────────────────────────────────────────────────────────────────

  getTcpipNetbios(interfaceGuid: string): number { return this.pc.netbiosOptionOf(interfaceGuid); }
  setTcpipNetbios(interfaceGuid: string, option: number): number { return this.pc.setNetbiosOption(interfaceGuid, option); }
  getDnsServers(ifAlias: string): string[] {
    const m = this.pc as unknown as { getDnsServers?: (n: string) => string[] };
    return m.getDnsServers ? m.getDnsServers(toPortName(ifAlias) ?? ifAlias) : [];
  }
  setDnsServers(ifAlias: string, servers: string[]): void {
    const m = this.pc as unknown as { setDnsServers?: (n: string, s: string[]) => void };
    if (m.setDnsServers) m.setDnsServers(toPortName(ifAlias) ?? ifAlias, servers);
  }
  resetDnsServers(ifAlias: string): void {
    const m = this.pc as unknown as { resetDnsServers?: (n: string) => void };
    if (m.resetDnsServers) m.resetDnsServers(toPortName(ifAlias) ?? ifAlias);
  }
  getDefaultGateway(): string | null {
    const m = this.pc as unknown as { getDefaultGatewayString?: () => string | null };
    return m.getDefaultGatewayString ? m.getDefaultGatewayString() : null;
  }
  getDhcpServer(ifAlias: string): string | null {
    const m = this.pc as unknown as { getDhcpServer?: (n: string) => string | null };
    return m.getDhcpServer ? m.getDhcpServer(toPortName(ifAlias) ?? ifAlias) : null;
  }
  isDHCPConfigured(ifAlias: string): boolean {
    return (this.pc as unknown as { isDHCPConfigured: (n: string) => boolean })
      .isDHCPConfigured(this.portNameFor(ifAlias));
  }
  testConnection(target: string): boolean {
    const probe = this.testPingProbe(target);
    return probe?.probes[0]?.success ?? false;
  }
  attachReplayAwait(port: ReplayAwait | null): void { this.pc.attachReplayAwait(port); }
  resolveDns(name: string): string[] { return this.pc.resolveDnsSync(name); }
  resolveDnsWithOptions(name: string, options: {
    dnsOnly?: boolean; llmnrOnly?: boolean;
    noHostsFile?: boolean; cacheOnly?: boolean;
  }): string[] {
    return this.pc.resolveDnsSync(name, options);
  }
  resolveDnsViaServer(name: string, server: string): string[] { return this.pc.resolveDnsViaServerSync(name, server); }
  resolveDnsViaServerWithTtl(name: string, server: string): Array<{ ip: string; ttl: number }> {
    return this.pc.resolveDnsViaServerWithTtlSync(name, server);
  }
  resolveDnsRecords(name: string, type: string, server?: string): DnsAnswerRow[] | null {
    const records = this.pc.lookupDnsRecordsSync(name, type, server);
    return records === null ? null : records.map(dnsAnswerRowOf);
  }
  cachedDnsAnswer(name: string): DnsAnswerRow[] {
    return this.pc.cachedAnswerRecords(name).map(dnsAnswerRowOf);
  }
  dnsLookupFailure(): DnsLookupFailure | null { return this.pc.lastDnsLookupFailure(); }
  getPrefixPolicies(): NetPrefixPolicyRow[] {
    return prefixPolicyRowsOf(this.pc.prefixPolicies.listed('active'), 'Active');
  }
  getDnsClientCache(): DnsCacheRow[] {
    return dnsCacheRowsOf(this.pc.dnsCache.entries());
  }
  clearDnsClientCache(): void { this.pc.dnsCache.flush(); }
  invokeWebRequest(url: string, options?: import('@/network/devices/windows/webRequest').WebRequestOptions) { return this.pc.invokeWebRequest(url, options); }
  sendMailMessage(opts: Parameters<WindowsPC['sendMailMessage']>[0]) { return this.pc.sendMailMessage(opts); }
  openSocketConnection(server: string, port: number, transport: 'udp' | 'tcp') { return this.pc.openSocketConnection(server, port, transport); }
  ipGlobalProperties() { return this.pc.ipGlobalProperties(); }
  testPingProbe(target: string, count = 1, options: PingProbeOptions = {}) {
    const ip = this.resolveTargetSync(target);
    if (!ip) return null;
    return { resolvedIp: ip.toString(), probes: probeEchoes(this.pc, ip, count, options) };
  }
  traceRoute(target: string): string[] {
    const ip = this.resolveTargetSync(target);
    if (!ip) return ['0.0.0.0'];
    const eg = this.pc.getEgressFor(ip);
    if (!eg) return ['0.0.0.0'];
    const probe = this.pc.sendPingProbeSync(ip);
    const nextHopStr = eg.nextHopIP.toString();
    const isDirect = nextHopStr === ip.toString() || nextHopStr === '0.0.0.0';
    const hops: string[] = [];
    if (!isDirect) hops.push(nextHopStr);
    hops.push(probe.success ? ip.toString() : '0.0.0.0');
    return hops;
  }
  testTcpProbe(target: string, port: number): boolean {
    const ip = this.resolveTargetSync(target);
    if (!ip) return false;
    return this.pc.tcpProbeSync(ip, port);
  }
  egressInfoFor(target: string) {
    const ip = this.resolveTargetSync(target);
    if (!ip) return null;
    const eg = this.pc.getEgressFor(ip);
    if (!eg) return null;
    return {
      sourceIp: eg.sourceIp.toString(),
      interfaceAlias: toDisplayName(eg.interfaceName),
      nextHop: eg.nextHopIP.toString(),
    };
  }
  private resolveTargetSync(target: string): IPAddress | null {
    // Same chain as cmd's ping: literal IP / hosts file / own name first,
    // then the full DNS chain (resolver cache + configured servers over
    // the wire). Without the DNS step, Test-NetConnection failed on names
    // that ping resolved fine (audit §2.1).
    const direct = this.pc.resolveHostnameSync(target);
    if (direct) return direct;
    const viaDns = this.pc.resolveDnsSync(target).find((ip) => !ip.includes(':'));
    if (!viaDns) return null;
    try { return new IPAddress(viaDns); } catch { return null; }
  }
  getNeighbors(): NeighborInfo[] {
    const pc = this.pc as unknown as {
      arpTable: Map<string, { mac: MACAddress; iface: string; type: 'dynamic' | 'static' | 'failed' }>;
      getPorts: () => Array<{ name: string }>;
      getNeighborCache?: () => Map<string, { mac: MACAddress; iface: string; state: string }>;
    };
    const indexOf = (iface: string): number => this.pc.adapterIfIndexOf(iface);
    const arpState: Record<string, NetNeighborState> = {
      static: 'Permanent', dynamic: 'Reachable', failed: 'Unreachable',
    };
    const ndpState: Record<string, NetNeighborState> = {
      permanent: 'Permanent', reachable: 'Reachable', stale: 'Stale',
      delay: 'Delay', probe: 'Probe', incomplete: 'Incomplete',
    };
    const rows: NeighborInfo[] = [];
    for (const [ip, entry] of pc.arpTable) {
      rows.push({
        ifIndex: indexOf(entry.iface),
        ifAlias: toDisplayName(entry.iface),
        ipAddress: ip,
        linkLayerAddress: entry.mac.toWindowsString(),
        state: arpState[entry.type] ?? 'Reachable',
        addressFamily: 'IPv4',
        policyStore: entry.type === 'static' ? 'PersistentStore' : 'ActiveStore',
      });
    }
    for (const [ip, entry] of pc.getNeighborCache?.() ?? []) {
      const state = ndpState[entry.state] ?? 'Reachable';
      rows.push({
        ifIndex: indexOf(entry.iface),
        ifAlias: toDisplayName(entry.iface),
        ipAddress: ip,
        linkLayerAddress: entry.mac.toWindowsString(),
        state,
        addressFamily: 'IPv6',
        policyStore: state === 'Permanent' ? 'PersistentStore' : 'ActiveStore',
      });
    }
    return rows;
  }

  addNeighbor(plan: NetNeighborPlan): string {
    const ports = (this.pc as unknown as { getPorts: () => Array<{ name: string }> }).getPorts();
    const iface = plan.interfaceAlias !== undefined
      ? (toPortName(plan.interfaceAlias) ?? plan.interfaceAlias)
      : ports[plan.interfaceIndex! - LOOPBACK_IFINDEX - 1]?.name;
    if (iface === undefined || !ports.some(p => p.name === iface)) return NO_MATCHING_INTERFACE;
    if (plan.linkLayerAddress === null) {
      return "Cannot process command because of one or more missing mandatory parameters: LinkLayerAddress.";
    }
    if (plan.address.family === 'IPv6') {
      (this.pc as unknown as {
        addStaticNeighbor6: (ip: IPv6Address, mac: MACAddress, iface: string) => void;
      }).addStaticNeighbor6(plan.address.value, plan.linkLayerAddress, iface);
      return '';
    }
    (this.pc as unknown as { addStaticARP: (ip: IPAddress, mac: MACAddress, iface: string) => void })
      .addStaticARP(plan.address.value, plan.linkLayerAddress, iface);
    return '';
  }

  removeNeighbors(rows: readonly NeighborInfo[]): number {
    const pc = this.pc as unknown as {
      deleteARP: (ip: IPAddress) => boolean;
      removeNeighbor6: (ip: IPv6Address) => boolean;
    };
    let removed = 0;
    for (const row of rows) {
      const ok = row.addressFamily === 'IPv6'
        ? pc.removeNeighbor6(new IPv6Address(row.ipAddress))
        : pc.deleteARP(new IPAddress(row.ipAddress));
      if (ok) removed++;
    }
    return removed;
  }

  setNeighborLinkLayer(rows: readonly NeighborInfo[], linkLayerAddress: MACAddress): number {
    const pc = this.pc as unknown as {
      addStaticARP: (ip: IPAddress, mac: MACAddress, iface: string) => void;
      addStaticNeighbor6: (ip: IPv6Address, mac: MACAddress, iface: string) => void;
    };
    let changed = 0;
    for (const row of rows) {
      const iface = toPortName(row.ifAlias) ?? row.ifAlias;
      if (row.addressFamily === 'IPv6') {
        pc.addStaticNeighbor6(new IPv6Address(row.ipAddress), linkLayerAddress, iface);
      } else {
        pc.addStaticARP(new IPAddress(row.ipAddress), linkLayerAddress, iface);
      }
      changed++;
    }
    return changed;
  }

  clearNeighbors(ifAlias?: string): void {
    const pc = this.pc as unknown as {
      arpTable: Map<string, { iface: string }>;
      deleteARP: (ip: IPAddress) => boolean;
      clearNeighbors6: (iface?: string) => void;
    };
    if (!ifAlias) {
      pc.arpTable.clear();
      pc.clearNeighbors6();
      return;
    }
    const portName = toPortName(ifAlias) ?? ifAlias;
    for (const [ip, entry] of [...pc.arpTable]) {
      if (entry.iface.toLowerCase() === portName.toLowerCase()) {
        pc.deleteARP(new IPAddress(ip));
      }
    }
    pc.clearNeighbors6(portName);
  }

  getTcpConnections() {
    const table = (this.pc as unknown as { getSocketTable?: () => { getAll: () => Array<{ protocol: string; localAddress: string; localPort: number; remoteAddress: string; remotePort: number; state: string; pid: number }> } }).getSocketTable?.();
    if (!table) return [];
    return table.getAll()
      .filter(s => s.protocol.toLowerCase() === 'tcp')
      .map(s => ({
        localAddress:  s.localAddress,
        localPort:     s.localPort,
        remoteAddress: s.remoteAddress === '*' ? (s.localAddress.includes(':') ? '::' : '0.0.0.0') : s.remoteAddress,
        remotePort:    s.remoteAddress === '*' ? 0 : s.remotePort,
        state:         s.state === 'LISTEN' ? 'Listen' : s.state,
        pid:           s.pid ?? 0,
      }));
  }

  getUdpEndpoints() {
    const table = (this.pc as unknown as { getSocketTable?: () => { getAll: () => Array<{ protocol: string; localAddress: string; localPort: number; pid: number; processName: string }> } }).getSocketTable?.();
    if (!table) return [];
    return table.getAll()
      .filter(s => s.protocol.toLowerCase() === 'udp')
      .map(s => ({
        localAddress: s.localAddress,
        localPort:    s.localPort,
        pid:          s.pid ?? 0,
        processName:  s.processName,
      }));
  }

  // ─ Firewall ─────────────────────────────────────────────────────────────

  getFirewallRules(): NetFirewallRuleEntry[] {
    return [...this.state.firewallRules.values()];
  }
  addFirewallRule(rule: NetFirewallRuleEntry): string {
    const key = firewallRuleKey(rule.name);
    if (this.state.firewallRules.has(key)) {
      return `Cannot create a file when that file already exists. Rule '${rule.name}' already exists.`;
    }
    this.state.firewallRules.set(key, { ...rule });
    this.pc.announceFirewallRuleChange('added', rule);
    return '';
  }
  updateFirewallRule(name: string, patch: Partial<NetFirewallRuleEntry>): void {
    const key = firewallRuleKey(name);
    const rule = this.state.firewallRules.get(key);
    if (!rule) return;
    const changed = (Object.keys(patch) as Array<keyof NetFirewallRuleEntry>).some((field) => patch[field] !== rule[field]);
    Object.assign(rule, patch);
    if (changed) this.pc.announceFirewallRuleChange('modified', rule);
    if (patch.name !== undefined && firewallRuleKey(patch.name) !== key) {
      this.state.firewallRules.delete(key);
      this.state.firewallRules.set(firewallRuleKey(patch.name), rule);
    }
  }
  removeFirewallRule(name: string): void {
    const key = firewallRuleKey(name);
    const rule = this.state.firewallRules.get(key);
    this.state.firewallRules.delete(key);
    if (rule) this.pc.announceFirewallRuleChange('deleted', rule);
  }

  // ─ Adapter actions ──────────────────────────────────────────────────────

  getAdapterRss(portName: string) { return this.pc.netAdapterRss.get(portName); }
  setAdapterRss(portName: string, patch: import('@/network/devices/windows/netAdapterRss').NetAdapterRssPatch): void {
    this.pc.netAdapterRss.set(portName, patch);
  }
  setAdapterStatus(name: string, status: 'Up' | 'Down'): void {
    const entry = this.getAdapter(name);
    if (!entry) return;
    this.pc.getPort(entry.portName)?.setAdminDown(status !== 'Up');
  }
  renameAdapter(name: string, newName: string): void {
    const entry = this.getAdapter(name);
    if (!entry) return;
    this.pc.setAdapterAlias(entry.portName, newName);
  }
  setAdapterMac(portName: string, mac: MACAddress): void {
    this.pc.getPort(portName)?.setMAC(mac);
  }

  // ─ Network connection profile ──────────────────────────────────────────

  getNetworkProfile(ifIndex: number): string {
    return this.state.networkProfiles.get(ifIndex) ?? this.pc.defaultNetworkCategory();
  }
  getFirewallProfiles(): NetFirewallProfileRow[] {
    return [...this.pc.firewallProfiles.values()];
  }
  updateFirewallProfile(name: FirewallProfileName, patch: Partial<NetFirewallProfileRow>): void {
    const row = this.pc.firewallProfiles.get(name);
    if (!row) return;
    this.pc.announceFirewallProfileChange(row, patch);
    Object.assign(row, patch);
  }
  setNetworkProfile(ifIndex: number, category: string): void {
    this.state.networkProfiles.set(ifIndex, category);
  }

  // ─ WLAN / proxy / native cmd execution — still legacy-only ─────────────

  getWlanSSID(): string         { return ''; }
  getWlanProfiles(): string[]   { return []; }
  getWinhttpProxy(): string     { return ''; }
  setWinhttpProxy(): void       { throw notImpl('setWinhttpProxy'); }
  async executeCmdCommand(): Promise<string> { throw notImpl('executeCmdCommand'); }
  programStem(name: string): string | null { return this.pc.programStemOf(name); }
  nativeExitCode(output: string): number { return this.pc.lastNativeExitCode(output); }
  runSyncNativeCommand(cmd: string, args: string[]): string | null {
    const m = this.pc as unknown as { runSyncNativeCommand?: (c: string, a: string[]) => string | null };
    return m.runSyncNativeCommand ? m.runSyncNativeCommand(cmd, args) : null;
  }
}

/** CIDR prefix length → 4-octet subnet mask. */
function prefixToMaskOctets(prefix: number): number[] {
  const bits = Math.max(0, Math.min(32, prefix));
  const m = bits === 0 ? 0 : 0xFFFFFFFF << (32 - bits);
  return [(m >>> 24) & 0xFF, (m >>> 16) & 0xFF, (m >>> 8) & 0xFF, m & 0xFF];
}

function notImpl(name: string): Error {
  // The cmdlet layer recognises "not implemented" and falls through to the
  // legacy PowerShellExecutor; keep the message in sync with isFallbackError.
  return new Error(commandNotFoundMessage(name));
}

// 255.255.255.0 → 24.
function maskToPrefixLength(mask: string): number {
  let bits = 0;
  for (const part of mask.split('.')) {
    bits += ((parseInt(part, 10) | 0) >>> 0).toString(2).split('').filter(b => b === '1').length;
  }
  return bits;
}

class WindowsVpnAdapter implements IVpnProvider {
  constructor(private readonly pc: WindowsPC) {}

  phonebook() { return this.pc.vpnPhonebook; }

  currentUser(): string { return this.pc.getCurrentUser(); }
}

// ── Scheduled tasks ───────────────────────────────────────────────────────
//
// The seeded built-ins live on the device (`WindowsPC.scheduledTasks`),
// which is what both `schtasks` and the cmdlets read; this file used to
// keep a second, identical seed list of its own for a `shared` override
// nobody ever passed. Removed — one table, on the machine.

class WindowsScheduledTaskAdapter implements IScheduledTaskProvider {
  /**
   * Reads/writes go through the device's shared `scheduledTasks` map so
   * cmd `schtasks` and PS `*-ScheduledTask` cmdlets observe identical state.
   */
  constructor(private readonly pc: WindowsPC) {}

  private store(): Map<string, ScheduledTaskInfo> {
    return (this.pc as unknown as { scheduledTasks: Map<string, ScheduledTaskInfo> }).scheduledTasks;
  }

  listTasks(nameFilter?: string): ScheduledTaskInfo[] {
    const all = Array.from(this.store().values());
    if (!nameFilter) return all;
    // `-TaskName` désigne un nom, pas un fragment. Le filtre comparait en
    // sous-chaîne : `-TaskName T` rendait alors toute tâche dont le nom
    // contient un « t », c'est-à-dire presque toutes. Le vrai fait une
    // correspondance exacte, insensible à la casse, et n'accepte que `*`
    // et `?` comme jokers.
    const pattern = new RegExp(
      '^' + nameFilter.replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*').replace(/\?/g, '.') + '$',
      'i',
    );
    return all.filter((t) => pattern.test(t.taskName));
  }
  registerTask(task: ScheduledTaskInfo): ScheduledTaskInfo {
    // L'identité qui enregistre est celle de la session, pas un paramètre :
    // le cmdlet ne la connaît pas, la machine si. Sans elle `schtasks
    // /query /v` rendait « Author: N/A » sur une tâche pourtant nommée.
    task.author ??= `${this.pc.getHostname()}\\${this.pc.getCurrentUser()}`;
    task.runAsUser ??= this.pc.getCurrentUser();
    this.store().set(task.taskName.toLowerCase(), task);
    this.pc.announceTaskRegistered(task);
    return task;
  }
  taskLogonRefusal(account: string | undefined, logon: TaskLogon): string | null {
    return taskLogonRefusal(this.pc.taskAccounts, account ?? this.pc.getCurrentUser(), logon);
  }
  unregisterTask(name: string): string {
    const task = this.store().get(name.toLowerCase());
    if (!task) return `Cannot find scheduled task '${name}'.`;
    this.store().delete(name.toLowerCase());
    this.pc.announceTaskDeleted(task);
    return '';
  }
  updateTask(name: string, patch: Partial<ScheduledTaskInfo>): string {
    const task = this.store().get(name.toLowerCase());
    if (!task) return `Cannot find scheduled task '${name}'.`;
    const wasDisabled = task.state === 'Disabled';
    Object.assign(task, patch);
    const isDisabled = task.state === 'Disabled';
    if (wasDisabled !== isDisabled) this.pc.announceTaskStateChange(task, !isDisabled);
    if (Object.keys(patch).some((key) => key !== 'state')) this.pc.announceTaskUpdated(task);
    return '';
  }
  runTask(name: string): string {
    const task = this.store().get(name.toLowerCase());
    if (!task) return `Cannot find scheduled task '${name}'.`;
    // Le même chemin que `schtasks /run` : un démarrage manuel, qui vaut
    // même pour une tâche désactivée.
    (this.pc as unknown as { runScheduledTaskNow(t: ScheduledTaskInfo): void }).runScheduledTaskNow(task);
    return '';
  }
  stopTask(name: string): boolean {
    const task = this.store().get(name.toLowerCase());
    return task !== undefined && this.pc.endScheduledTask(task as unknown as Parameters<WindowsPC['endScheduledTask']>[0]);
  }
  now(): Date {
    return this.pc.simulatedDate();
  }
  setNow(epochMs: number): boolean {
    return this.pc.changeSystemTime(epochMs);
  }
}

// ── Disks / volumes (read-only seeded data) ───────────────────────────────

const MODULE_PATH_VARIABLE = 'PSMODULEPATH';

class WindowsEnvironmentAdapter implements IEnvironmentProvider {
  private sessionModulePath: string | null = null;

  constructor(private readonly pc: WindowsPC) {}

  osVersion(): string {
    return this.pc.getIdentity().kernel.version;
  }

  private inherited(): Map<string, string> {
    return (this.pc as unknown as { getEnvVars?: () => Map<string, string> }).getEnvVars?.()
        ?? new Map<string, string>();
  }

  private wellKnown(): Map<string, string> {
    const variables = new Map(this.inherited());
    variables.set(MODULE_PATH_VARIABLE, this.modulePath(variables));
    return variables;
  }

  private modulePath(variables: Map<string, string>): string {
    this.sessionModulePath ??= powerShellModulePath(variables.get(MODULE_PATH_VARIABLE) ?? '', {
      documents: `${variables.get('USERPROFILE') ?? 'C:\\Users\\User'}\\Documents`,
      programFiles: variables.get('PROGRAMFILES') ?? 'C:\\Program Files',
      psHome: POWERSHELL_HOME,
    });
    return this.sessionModulePath;
  }

  list(): Array<{ Name: string; Value: string }> {
    return Array.from(this.wellKnown().entries(), ([Name, Value]) => ({ Name, Value }));
  }

  get(name: string): string | undefined {
    return this.wellKnown().get(name.toUpperCase());
  }

  set(name: string, value: string): void {
    if (name.toUpperCase() === MODULE_PATH_VARIABLE) {
      this.sessionModulePath = value;
      return;
    }
    (this.pc as unknown as { setEnvVar?: (n: string, v: string) => void }).setEnvVar?.(name, value);
  }

  remove(name: string): void {
    (this.pc as unknown as { removeEnvVar?: (n: string) => void }).removeEnvVar?.(name);
  }
}

/**
 * `Get-CimInstance` et `wmic` sont DEUX FACADES du meme WMI. Elles
 * tirent donc de la meme declaration de classes, sans quoi
 * `wmic logicaldisk` pouvait servir une classe que
 * `Get-CimInstance Win32_LogicalDisk` declarait invalide — ce qui etait
 * le cas mesure.
 */
class WindowsWmiAdapter implements IWmiProvider {
  constructor(private readonly pc: WindowsPC) {}
  instances(className: string): Array<Record<string, string>> | null {
    const klass = findWmiClass(className);
    return klass ? klass.rows(this.pc.wmiHost()) : null;
  }
}

/** Windows aligne sa premiere partition sur 1 Mio. */
const FIRST_PARTITION_OFFSET = 1_048_576;

/**
 * Un disque PHYSIQUE n'est pas un volume. Cet adaptateur lisait la liste
 * des lettres de lecteur et en fabriquait un disque par lettre, si bien
 * qu'un `mkdir E:\` faisait apparaitre un troisieme disque dur, et que
 * le numero de serie « du disque » etait celui du VOLUME. Les disques,
 * leurs partitions et leurs tailles viennent de l'inventaire materiel ;
 * seule la place LIBRE vient du systeme de fichiers, qui la consomme.
 */
class WindowsDiskAdapter implements IDiskProvider {
  constructor(private readonly pc: WindowsPC) {}

  private disks() {
    return this.pc.getHardware().storage;
  }

  listDisks(): DiskInfo[] {
    return this.disks().map((disk, index) => {
      const boot = disk.partitions.some((p) => p.mountPoint.toUpperCase().startsWith('C'));
      return {
        number: index,
        friendlyName: disk.model,
        size: disk.sizeBytes,
        partitionStyle: 'MBR',
        operationalStatus: 'Online',
        uniqueId: `{00000000-0000-0000-0000-${String(index + 1).padStart(12, '0')}}`,
        serialNumber: disk.serial,
        isBoot: boot,
        isSystem: boot,
      };
    });
  }

  listPartitions(): PartitionInfo[] {
    const out: PartitionInfo[] = [];
    this.disks().forEach((disk, diskNumber) => {
      let offset = FIRST_PARTITION_OFFSET;
      disk.partitions.forEach((part, index) => {
        out.push({
          diskNumber,
          partitionNumber: index + 1,
          driveLetter: part.mountPoint.charAt(0).toUpperCase(),
          offset,
          size: part.sizeBytes,
          type: 'IFS',
        });
        offset += part.sizeBytes;
      });
    });
    return out;
  }

  listVolumes(): VolumeInfo[] {
    const fs = this.pc.getFileSystem();
    return fs.localDriveLetters().map(letter => {
      if (this.pc.bitLocker.isLocked(letter)) {
        return {
          driveLetter: letter, fileSystemLabel: '', fileSystem: 'Unknown', sizeRemaining: 0, size: 0,
          driveType: 'Fixed', healthStatus: 'Healthy', operationalStatus: 'Unknown',
        };
      }
      return {
        driveLetter: letter,
        fileSystemLabel: fs.getVolumeLabel(letter) || 'Local Disk',
        fileSystem: 'NTFS',
        sizeRemaining: fs.getFreeDiskSpace(letter),
        size: fs.getDriveCapacity(letter),
        driveType: 'Fixed',
        healthStatus: 'Healthy',
        operationalStatus: 'OK',
      };
    });
  }
}

// ── Computer adapter (Add-Computer / domain join, PRD §5 P6) ─────────────
//
// Available on every Windows host (client or server) — unlike `ad`, this
// isn't gated by a role: any machine can join a domain someone else hosts.

interface JoinableDevice {
  resolveHostnameSync(name: string): { toString(): string } | null;
  joinDomainNow(
    domainName: string, dcAddress: string, credentialUser: string, credentialPassword: string,
    opts?: { ouPath?: string; newName?: string },
  ): AdOpResult;
  getDomainMembership(): DomainMembershipInfo | null;
  markServiceAccountInstalled(sam: string): void;
  hasServiceAccountInstalled(sam: string): boolean;
}

class WindowsComputerAdapter implements IComputerProvider {
  constructor(private readonly pc: WindowsPC) {}

  private device(): JoinableDevice { return this.pc as unknown as JoinableDevice; }

  join(domainName: string, credential: { username: string; password: string }, server?: string, opts?: { ouPath?: string; newName?: string }): AdOpResult {
    const dcAddress = server ?? this.pc.domainControllerToJoin(domainName);
    if (!dcAddress) {
      return { ok: false, message: `Computer '${this.pc.getHostname()}' failed to join domain '${domainName}': The specified domain either does not exist or could not be contacted.` };
    }
    return this.device().joinDomainNow(domainName, dcAddress, credential.username, credential.password, opts);
  }

  domainRole(): number { return this.pc.domainRole(); }

  domainDnsName(): string | null { return this.getDomainInfo()?.dnsName ?? this.pc.getDirectoryStore()?.dnsName ?? null; }

  getDomainInfo(): DomainMembershipInfo | null {
    return this.device().getDomainMembership();
  }

  discoverDomainController(): { hostName: string } | null {
    const membership = this.pc.servedDomainMembership();
    if (!membership) return null;
    const hostname = discoverDc(this.pc.getTcpStack(), membership.dcAddress, membership.dnsName)?.hostname ?? null;
    return hostname ? { hostName: `${hostname}.${membership.dnsName}` } : null;
  }

  testSecureChannel(): boolean {
    return this.pc.testSecureChannel();
  }

  installServiceAccount(identity: string): AdOpResult {
    const membership = this.pc.servedDomainMembership();
    if (!membership) return { ok: false, message: 'Install-ADServiceAccount : The server is not joined to a domain.' };
    const conn = dialLdap(this.pc.getTcpStack(), membership.dcAddress);
    if (!conn.ok || !conn.client) return { ok: false, message: 'Install-ADServiceAccount : Unable to contact a domain controller.' };
    const bind = conn.client.bind(`${this.pc.getHostname()}$`, membership.machineSecret);
    if (!bind.ok) { conn.client.unbind(); return { ok: false, message: 'Install-ADServiceAccount : Access is denied.' }; }
    const sam = identity.endsWith('$') ? identity : `${identity}$`;
    const result = conn.client.search(rootDnOf(membership.dnsName), 'sub',
      { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam },
      ['msDS-GroupMSAMembership', 'msDS-HostServiceAccount']);
    conn.client.unbind();
    const entry = result.entries[0];
    if (!entry) return { ok: false, message: `Install-ADServiceAccount : Cannot find an object with identity: '${identity}'.` };
    const principals = entry.attributes.find(a => a.type.toLowerCase() === 'msds-groupmsamembership')?.values ?? [];
    const hostServiceAccount = entry.attributes.find(a => a.type.toLowerCase() === 'msds-hostserviceaccount')?.values[0];
    const myHostname = this.pc.getHostname().toLowerCase();
    const authorized = principals.some(p => p.replace(/\$$/, '').toLowerCase() === myHostname)
      || (hostServiceAccount !== undefined && hostServiceAccount.toLowerCase().startsWith(`cn=${myHostname},`));
    if (!authorized) return { ok: false, message: 'Install-ADServiceAccount : Access is denied.' };
    this.device().markServiceAccountInstalled(sam);
    return { ok: true, message: '' };
  }

  testServiceAccount(identity: string): boolean {
    const sam = identity.endsWith('$') ? identity : `${identity}$`;
    return this.device().hasServiceAccountInstalled(sam);
  }

  remove(credential: { username: string; password: string }): AdOpResult {
    return this.pc.removeFromDomain(credential.username, credential.password);
  }

  rename(newName: string, credential?: { username: string; password: string }): AdOpResult {
    return this.pc.renameComputer(newName, credential);
  }
}

// ── Group Policy adapter (PRD-Windows-Server.md §5 P10) ──────────────────
// GPO authoring requires the GroupPolicy module, which (like ActiveDirectory)
// is only available on a domain controller in this simulator's scope — gated
// on `getDirectoryStore()` rather than a RoleManager feature.

class WindowsGpoAdapter implements IGpoProvider {
  private delayCycle = 0;

  constructor(private readonly pc: WindowsPC) {}

  applyPolicy(scope: 'both' | 'computer' | 'user'): { ok: boolean; message: string } {
    return this.pc.gpupdateForce(scope);
  }

  waitMinutes(minutes: number): void {
    if (minutes > 0) this.pc.advanceTime(minutes * 60_000);
  }

  refreshDelayMinutes(maxMinutes: number): number {
    if (maxMinutes <= 0) return 0;
    let hash = 0x811c9dc5;
    for (const ch of `${this.pc.getHostname()}#${this.delayCycle++}`) hash = Math.imul(hash ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    return hash % (maxMinutes + 1);
  }

  private requireDc(cmdletName: string): DirectoryStore {
    const store = this.pc.getDirectoryStore();
    if (!store) throw new Error(commandNotFoundMessage(cmdletName));
    return store;
  }

  newGpo(name: string, description?: string): AdOpResult {
    return this.requireDc('New-GPO').newGpo(name, description);
  }

  setGpoFlags(name: string, flags: number): AdOpResult {
    return this.requireDc('Get-GPO').setGpoFlags(name, flags);
  }

  setGpoWmiFilter(name: string, filterName: string): AdOpResult {
    return this.requireDc('Get-GPO').setGpoWmiFilter(name, filterName);
  }

  gpoPermissions(name: string): GpoPermissionInfo[] | null {
    return this.requireDc('Get-GPPermission').gpoPermissions(name);
  }

  setGpoPermission(name: string, trustee: { name: string; type: string }, level: GpoPermissionLevel, replace: boolean): AdOpResult {
    return this.requireDc('Set-GPPermission').setGpoPermission(name, trustee, level, replace);
  }

  removeGpo(name: string, keepLinks?: boolean): AdOpResult {
    return this.requireDc('Remove-GPO').removeGpo(name, keepLinks);
  }

  renameGpo(name: string, newName: string): AdOpResult {
    return this.requireDc('Rename-GPO').renameGpo(name, newName);
  }

  removeGpLink(gpoName: string, targetDn: string): AdOpResult {
    return this.requireDc('Remove-GPLink').removeGpLink(gpoName, targetDn);
  }

  getGpRegistryValues(gpoName: string, key: string, valueName: string): GpRegistryValueInfo[] | null {
    return this.requireDc('Get-GPRegistryValue').getGpRegistryValues(gpoName, key, valueName);
  }

  removeGpRegistryValue(gpoName: string, key: string, valueName: string): AdOpResult {
    return this.requireDc('Remove-GPRegistryValue').removeGpRegistryValue(gpoName, key, valueName);
  }

  getGpo(name: string): GpoInfo | null {
    const store = this.requireDc('Get-GPO');
    const gpo = store.getGpo(name);
    return gpo ? gpoInfoOf(gpo, store) : null;
  }

  listGpos(): GpoInfo[] {
    const store = this.requireDc('Get-GPO');
    return store.listGpos().map(gpo => gpoInfoOf(gpo, store));
  }

  newGPLink(gpoName: string, targetDn: string, opts?: GpLinkOptions): AdOpResult {
    return this.requireDc('New-GPLink').newGPLink(gpoName, targetDn, opts);
  }

  setGpLink(gpoName: string, targetDn: string, opts: GpLinkOptions): AdOpResult {
    return this.requireDc('Set-GPLink').setGpLink(gpoName, targetDn, opts);
  }

  setGpRegistryValue(gpoName: string, key: string, valueName: string, type: string, value: string): AdOpResult {
    return this.requireDc('Set-GPRegistryValue').setGpRegistryValue(gpoName, { key, valueName, type, value });
  }

  getDomainDn(): string {
    return this.requireDc('New-GPLink').getDomainDn();
  }

  getDomainName(): string {
    return this.requireDc('New-GPO').dnsName;
  }

  setGpInheritance(targetDn: string, blocked: boolean): AdOpResult {
    return this.requireDc('Set-GPInheritance').setGpInheritance(targetDn, blocked);
  }

  getGpInheritance(targetDn: string): GpInheritanceInfo | null {
    return this.requireDc('Get-GPInheritance').getGpInheritance(targetDn);
  }
}

// ── IIS adapter (PRD-Windows-Server.md §5 P11) ────────────────────────────

class WindowsIisAdapter implements IIisProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('Web-Server')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getIisRole();
    if (!role) throw new Error(`${cmdletName} : The Web Server (IIS) service is not available on this computer.`);
    return role;
  }

  newWebsite(name: string, physicalPath: string, port: number, applicationPool?: string, binding?: IisBinding): IisOpResult {
    return this.requireRole('New-Website').newWebsite(name, physicalPath, port, applicationPool, binding);
  }
  removeWebsite(name: string): IisOpResult { return this.requireRole('Remove-Website').removeWebsite(name); }
  getWebsite(name: string): WebsiteInfo | null { return this.requireRole('Get-Website').getWebsite(name); }
  listWebsites(): WebsiteInfo[] { return this.requireRole('Get-Website').listWebsites(); }
  startWebsite(name: string): IisOpResult { return this.requireRole('Start-Website').startSite(name); }
  stopWebsite(name: string): IisOpResult { return this.requireRole('Stop-Website').stopSite(name); }
  newBinding(siteName: string, binding: IisBinding): IisOpResult { return this.requireRole('New-WebBinding').newBinding(siteName, binding); }
  removeBinding(siteName: string, binding: IisBinding): void { this.requireRole('Remove-WebBinding').removeBinding(siteName, binding); }
  assignCertificate(siteName: string, binding: IisBinding, thumbprint: string): IisOpResult {
    return this.requireRole('Get-WebBinding').assignCertificate(siteName, binding, thumbprint);
  }

  newAppPool(name: string, opts?: NewAppPoolOptions): IisOpResult { return this.requireRole('New-WebAppPool').newAppPool(name, opts); }
  removeAppPool(name: string): IisOpResult { return this.requireRole('Remove-WebAppPool').removeAppPool(name); }
  startAppPool(name: string): IisOpResult { return this.requireRole('Start-WebAppPool').startAppPool(name); }
  stopAppPool(name: string): IisOpResult { return this.requireRole('Stop-WebAppPool').stopAppPool(name); }
  recycleAppPool(name: string): IisOpResult { return this.requireRole('Restart-WebAppPool').recycleAppPool(name); }
  getAppPool(name: string): AppPoolInfo | null { return this.requireRole('Get-IISAppPool').getAppPool(name); }
  listAppPools(): AppPoolInfo[] { return this.requireRole('Get-IISAppPool').listAppPools(); }
  listGlobalModules(): WebModuleInfo[] { return this.requireRole('Get-WebGlobalModule').listGlobalModules(); }
  setAuthentication(siteName: string, path: string, scheme: 'anonymous' | 'basic', enabled: boolean): IisOpResult {
    return this.requireRole('Set-WebConfigurationProperty').setAuthentication(siteName, path, scheme, enabled);
  }
  getAuthentication(siteName: string, path: string, scheme: 'anonymous' | 'basic'): boolean | null {
    return this.requireRole('Get-WebConfigurationProperty').getAuthentication(siteName, path, scheme);
  }
}

// ── Exchange Server adapter (docs/PRD-Exchange.md §2.1 P1) ─────────────────

class WindowsExchangeAdapter implements IExchangeProvider {
  constructor(private readonly pc: WindowsPC) {}

  /** `Install-ExchangeServer` never needs an org to already exist — every other Exchange cmdlet does, and fails as "not recognized" (mimics the Exchange Management Shell module never having been loaded), matching docs/PRD-Exchange.md §1.3/§8. */
  private requireOrg(cmdletName: string): void {
    if (this.pc.getExchangeOrganizationName() === null) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  installExchangeServer(organizationName: string, roles: readonly string[]): ExchangeOpResult {
    return this.pc.installExchangeServer(organizationName, roles);
  }

  getExchangeServer(hostname?: string): ExchangeServerInfo | null {
    this.requireOrg('Get-ExchangeServer');
    const record = this.pc.getExchangeServer(hostname);
    const orgName = this.pc.getExchangeOrganizationName();
    if (!record || !orgName) return null;
    return { hostname: record.hostname, roles: [...record.roles], organizationName: orgName, installedAt: record.installedAt };
  }

  listExchangeServers(): ExchangeServerInfo[] {
    this.requireOrg('Get-ExchangeServer');
    const orgName = this.pc.getExchangeOrganizationName();
    if (!orgName) return [];
    return this.pc.listExchangeServers().map((record) => ({
      hostname: record.hostname, roles: [...record.roles], organizationName: orgName, installedAt: record.installedAt,
    }));
  }

  private mailboxToInfo(mailbox: MailboxRecord): MailboxInfo {
    return {
      identity: mailbox.adIdentity, primarySmtpAddress: mailbox.primarySmtpAddress,
      proxyAddresses: [...mailbox.proxyAddresses], quotaBytes: mailbox.quotaBytes,
    };
  }

  enableMailbox(identity: string): MailboxOpResult {
    this.requireOrg('Enable-Mailbox');
    return this.pc.enableMailbox(identity);
  }

  newMailbox(name: string, password: string): MailboxOpResult {
    this.requireOrg('New-Mailbox');
    return this.pc.newMailbox(name, password);
  }

  getMailbox(identity: string): MailboxInfo | null {
    this.requireOrg('Get-Mailbox');
    const mailbox = this.pc.getMailboxStore()?.get(identity) ?? null;
    return mailbox ? this.mailboxToInfo(mailbox) : null;
  }

  listMailboxes(): MailboxInfo[] {
    this.requireOrg('Get-Mailbox');
    return (this.pc.getMailboxStore()?.list() ?? []).map((m) => this.mailboxToInfo(m));
  }

  setMailboxQuota(identity: string, quotaBytes: number | null): MailboxOpResult {
    this.requireOrg('Set-Mailbox');
    const store = this.pc.getMailboxStore();
    if (!store) return { ok: false, message: 'Set-Mailbox : Exchange Server has not been installed on this computer.' };
    return store.setQuota(identity, quotaBytes);
  }

  getMailboxStatistics(identity: string): MailboxStatisticsInfo | null {
    this.requireOrg('Get-MailboxStatistics');
    const store = this.pc.getMailboxStore();
    const mailbox = store?.get(identity) ?? null;
    if (!store || !mailbox) return null;
    const folderItemCounts = Object.fromEntries(
      MAIL_FOLDER_NAMES.map((f) => [f, mailbox.folders[f].length]),
    ) as Record<MailFolderName, number>;
    return {
      identity: mailbox.adIdentity, totalItemSize: store.totalSizeBytes(mailbox),
      itemCount: store.totalItemCount(mailbox), folderItemCounts,
    };
  }

  disableMailbox(identity: string): MailboxOpResult {
    this.requireOrg('Disable-Mailbox');
    return this.pc.disableMailbox(identity);
  }

  removeMailbox(identity: string): MailboxOpResult {
    this.requireOrg('Remove-Mailbox');
    return this.pc.removeMailbox(identity);
  }

  newDistributionGroup(identity: string, type: 'Distribution' | 'Security'): ExchangeOpResult {
    this.requireOrg('New-DistributionGroup');
    return this.pc.newDistributionGroup(identity, type === 'Security' ? 'SecurityMailEnabled' : 'Distribution');
  }

  setDistributionGroupPrimarySmtpAddress(identity: string, address: string): ExchangeOpResult {
    this.requireOrg('Set-DistributionGroup');
    return this.pc.setDistributionGroupPrimarySmtpAddress(identity, address);
  }

  getDistributionGroup(identity: string): DistributionGroupInfo | null {
    this.requireOrg('Get-DistributionGroup');
    const group = this.pc.getDistributionGroupStore()?.get(identity) ?? null;
    return group ? { identity: group.adGroupSam, type: group.type, primarySmtpAddress: group.primarySmtpAddress } : null;
  }

  listDistributionGroups(): DistributionGroupInfo[] {
    this.requireOrg('Get-DistributionGroup');
    return (this.pc.getDistributionGroupStore()?.list() ?? []).map((g) => ({
      identity: g.adGroupSam, type: g.type, primarySmtpAddress: g.primarySmtpAddress,
    }));
  }

  addDistributionGroupMember(identity: string, member: string): ExchangeOpResult {
    this.requireOrg('Add-DistributionGroupMember');
    return this.pc.addDistributionGroupMember(identity, member);
  }

  getDistributionGroupMembers(identity: string): readonly string[] | null {
    this.requireOrg('Get-DistributionGroupMember');
    return this.pc.getDistributionGroupMembers(identity);
  }

  getGlobalAddressList(): GalEntryInfo[] {
    this.requireOrg('Get-GlobalAddressList');
    return this.pc.getGlobalAddressList().map((e) => ({
      displayName: e.displayName, samAccountName: e.samAccountName, primarySmtpAddress: e.primarySmtpAddress, kind: e.kind,
    }));
  }

  newReceiveConnector(def: ReceiveConnectorInfo): ExchangeOpResult {
    this.requireOrg('New-ReceiveConnector');
    return this.pc.newReceiveConnector(def);
  }

  removeReceiveConnector(name: string): ExchangeOpResult {
    this.requireOrg('Remove-ReceiveConnector');
    return this.pc.removeReceiveConnector(name);
  }

  getReceiveConnector(name: string): ReceiveConnectorInfo | null {
    this.requireOrg('Get-ReceiveConnector');
    return this.pc.getReceiveConnector(name);
  }

  listReceiveConnectors(): ReceiveConnectorInfo[] {
    this.requireOrg('Get-ReceiveConnector');
    return this.pc.listReceiveConnectors();
  }

  newSendConnector(def: SendConnectorInfo): ExchangeOpResult {
    this.requireOrg('New-SendConnector');
    return this.pc.newSendConnector(def);
  }

  getSendConnector(name: string): SendConnectorInfo | null {
    this.requireOrg('Get-SendConnector');
    return this.pc.getSendConnector(name);
  }

  listSendConnectors(): SendConnectorInfo[] {
    this.requireOrg('Get-SendConnector');
    return this.pc.listSendConnectors();
  }

  newTransportRule(rule: TransportRuleInfo): ExchangeOpResult {
    this.requireOrg('New-TransportRule');
    return this.pc.newTransportRule(rule);
  }

  getTransportRule(name: string): TransportRuleInfo | null {
    this.requireOrg('Get-TransportRule');
    return this.pc.getTransportRule(name);
  }

  listTransportRules(): TransportRuleInfo[] {
    this.requireOrg('Get-TransportRule');
    return this.pc.listTransportRules();
  }

  getTransportService(): TransportServiceInfo {
    this.requireOrg('Get-TransportService');
    const s = this.pc.getMessageTrackingLog()!.settings;
    return {
      name: this.pc.getHostname(), messageTrackingLogEnabled: s.enabled, messageTrackingLogPath: s.path,
      messageTrackingLogMaxFileSizeBytes: s.maxFileSizeBytes, messageTrackingLogMaxDirectorySizeBytes: s.maxDirectorySizeBytes,
      messageTrackingLogMaxAgeMs: s.maxAgeMs, messageTrackingLogSubjectLoggingEnabled: s.subjectLoggingEnabled,
    };
  }

  setTransportService(change: TransportServiceChange): ExchangeOpResult {
    this.requireOrg('Set-TransportService');
    const s = this.pc.getMessageTrackingLog()!.settings;
    if (change.messageTrackingLogEnabled !== undefined) s.enabled = change.messageTrackingLogEnabled;
    if (change.messageTrackingLogPath !== undefined) s.path = change.messageTrackingLogPath;
    if (change.messageTrackingLogMaxFileSizeBytes !== undefined) s.maxFileSizeBytes = change.messageTrackingLogMaxFileSizeBytes;
    if (change.messageTrackingLogMaxDirectorySizeBytes !== undefined) s.maxDirectorySizeBytes = change.messageTrackingLogMaxDirectorySizeBytes;
    if (change.messageTrackingLogMaxAgeMs !== undefined) s.maxAgeMs = change.messageTrackingLogMaxAgeMs;
    if (change.messageTrackingLogSubjectLoggingEnabled !== undefined) s.subjectLoggingEnabled = change.messageTrackingLogSubjectLoggingEnabled;
    return { ok: true, message: '' };
  }

  getMessageTrackingLog(filter: MessageTrackingFilterInfo): MessageTrackingEntryInfo[] {
    this.requireOrg('Get-MessageTrackingLog');
    return this.pc.queryMessageTracking(filter);
  }

  listQueues(): QueueInfo[] {
    this.requireOrg('Get-Queue');
    const queue = this.pc.getDeliveryQueue();
    if (!queue) return [];
    const counts = new Map<string, number>();
    for (const entry of queue.peekAll()) {
      const domain = domainOf(entry.recipient).toLowerCase();
      counts.set(domain, (counts.get(domain) ?? 0) + 1);
    }
    return [...counts.entries()].map(([domain, messageCount]) => ({
      identity: domain, nextHopDomain: domain, messageCount,
      status: queue.isSuspended(domain) ? 'Suspended' : 'Active',
    }));
  }

  retryQueue(identity: string): ExchangeOpResult {
    this.requireOrg('Retry-Queue');
    const queue = this.pc.getDeliveryQueue();
    if (!queue) return { ok: false, message: 'Retry-Queue : Exchange Server has not been installed on this computer.' };
    void queue.retryNow(identity);
    return { ok: true, message: '' };
  }

  suspendQueue(identity: string): ExchangeOpResult {
    this.requireOrg('Suspend-Queue');
    const queue = this.pc.getDeliveryQueue();
    if (!queue) return { ok: false, message: 'Suspend-Queue : Exchange Server has not been installed on this computer.' };
    queue.suspend(identity);
    return { ok: true, message: '' };
  }

  resumeQueue(identity: string): ExchangeOpResult {
    this.requireOrg('Resume-Queue');
    const queue = this.pc.getDeliveryQueue();
    if (!queue) return { ok: false, message: 'Resume-Queue : Exchange Server has not been installed on this computer.' };
    queue.resume(identity);
    return { ok: true, message: '' };
  }

  addMailboxPermission(identity: string, user: string): ExchangeOpResult {
    this.requireOrg('Add-MailboxPermission');
    return this.pc.addMailboxPermission(identity, user);
  }

  addRecipientPermission(identity: string, trustee: string): ExchangeOpResult {
    this.requireOrg('Add-RecipientPermission');
    return this.pc.addRecipientPermission(identity, trustee);
  }

  getMailboxPermissionTrustees(identity: string): string[] {
    this.requireOrg('Get-MailboxPermission');
    return this.pc.getMailboxPermissions(identity, 'FullAccess');
  }

  getRecipientPermissionTrustees(identity: string): string[] {
    this.requireOrg('Get-RecipientPermission');
    return this.pc.getMailboxPermissions(identity, 'SendAs');
  }

  newJournalRule(journalEmailAddress: string): ExchangeOpResult {
    this.requireOrg('New-JournalRule');
    return this.pc.newJournalRule(journalEmailAddress);
  }

  getJournalRule(): TransportRuleInfo | null {
    this.requireOrg('Get-JournalRule');
    return this.pc.getJournalRule();
  }

  newDatabaseAvailabilityGroup(name: string): ExchangeOpResult {
    this.requireOrg('New-DatabaseAvailabilityGroup');
    return this.pc.newDatabaseAvailabilityGroup(name);
  }

  addDatabaseAvailabilityGroupServer(dagName: string, server: string): ExchangeOpResult {
    this.requireOrg('Add-DatabaseAvailabilityGroupServer');
    return this.pc.addDatabaseAvailabilityGroupServer(dagName, server);
  }

  addMailboxDatabaseCopy(dagName: string, database: string, server: string): ExchangeOpResult {
    this.requireOrg('Add-MailboxDatabaseCopy');
    return this.pc.addMailboxDatabaseCopy(dagName, database, server);
  }

  updateMailboxDatabaseCopy(dagName: string, database: string, server: string): ExchangeOpResult {
    this.requireOrg('Update-MailboxDatabaseCopy');
    return this.pc.updateMailboxDatabaseCopy(dagName, database, server);
  }

  getMailboxDatabaseCopyStatus(dagName: string, database?: string): MailboxDatabaseCopyInfo[] {
    this.requireOrg('Get-MailboxDatabaseCopyStatus');
    return this.pc.getMailboxDatabaseCopyStatus(dagName, database);
  }

  testServiceHealth(): ServiceHealthCheckInfo[] {
    this.requireOrg('Test-ServiceHealth');
    return this.pc.testServiceHealth();
  }

  testMailflow(fromIdentity: string, toIdentity: string): MailflowTestResultInfo {
    this.requireOrg('Test-Mailflow');
    return this.pc.testMailflow(fromIdentity, toIdentity);
  }
}

// ── DFS Namespaces + DFSR adapter (PRD-Windows-Server-Advanced.md §5 P16) ──

class WindowsDfsAdapter implements IDfsProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireNamespaceRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('FS-DFS-Namespace')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getDfsNamespaceRole();
    if (!role) throw new Error(`${cmdletName} : DFS Namespaces is not available on this computer.`);
    return role;
  }

  private requireDfsrRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('FS-DFS-Replication')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getDfsrRole();
    if (!role) throw new Error(`${cmdletName} : DFS Replication is not available on this computer.`);
    return role;
  }

  newDfsnRoot(namespacePath: string, options?: { type?: 'Standalone' | 'DomainV1' | 'DomainV2'; description?: string; target?: DfsTargetInfo }): DfsOpResult {
    return this.requireNamespaceRole('New-DfsnRoot').newRoot(namespacePath, options);
  }
  getDfsnRoot(namespacePath: string) { return this.requireNamespaceRole('Get-DfsnRoot').getRoot(namespacePath); }
  newDfsnFolder(namespacePath: string, folderName: string, target: DfsTargetInfo, description?: string): DfsOpResult {
    return this.requireNamespaceRole('New-DfsnFolder').newFolder(namespacePath, folderName, [target], description);
  }
  addDfsnFolderTarget(namespacePath: string, folderName: string, target: DfsTargetInfo): DfsOpResult {
    return this.requireNamespaceRole('New-DfsnFolderTarget').addFolderTarget(namespacePath, folderName, target);
  }
  setDfsnFolderTargetPriority(namespacePath: string, folderName: string, serverAddress: string, priorityClass: DfsReferralPriorityClassInfo): DfsOpResult {
    return this.requireNamespaceRole('Set-DfsnFolderTarget').setFolderTargetPriority(namespacePath, folderName, serverAddress, priorityClass);
  }
  getDfsnFolder(namespacePath: string, folderName: string): DfsFolderInfo | null {
    return this.requireNamespaceRole('Get-DfsnFolder').getFolder(namespacePath, folderName);
  }
  listDfsnFolders(namespacePath: string): DfsFolderInfo[] {
    return this.requireNamespaceRole('Get-DfsnFolder').listFolders(namespacePath);
  }

  newDfsReplicationGroup(groupName: string, contentPath: string): DfsOpResult {
    return this.requireDfsrRole('New-DfsReplicationGroup').newGroup(groupName, contentPath);
  }
  syncDfsReplicationGroup(groupName: string, partnerAddress: string): DfsrSyncResultInfo {
    return this.requireDfsrRole('Sync-DfsReplicationGroup').sync(groupName, partnerAddress);
  }
  registerDfsrAdminGroup(groupName: string, description: string): DfsOpResult {
    return this.requireDfsrRole('New-DfsReplicationGroup').registerAdminGroup(groupName, description);
  }
  getDfsrAdminGroup(groupName: string) {
    return this.requireDfsrRole('Get-DfsReplicationGroup').getAdminGroup(groupName);
  }
  addDfsrMembers(groupName: string, computerNames: string[]): DfsOpResult {
    return this.requireDfsrRole('Add-DfsrMember').addMembers(groupName, computerNames);
  }
  listDfsrMembers(groupName: string): string[] {
    return this.requireDfsrRole('Get-DfsrMember').listMembers(groupName);
  }
  newDfsReplicatedFolderAdmin(groupName: string, folderName: string): DfsOpResult {
    return this.requireDfsrRole('New-DfsReplicatedFolder').newReplicatedFolder(groupName, folderName);
  }
  addDfsrConnection(groupName: string, source: string, destination: string): DfsOpResult {
    return this.requireDfsrRole('Add-DfsrConnection').addConnection(groupName, source, destination);
  }
  setDfsrMembership(groupName: string, folderName: string, computerName: string, contentPath: string, primaryMember: boolean): DfsOpResult {
    return this.requireDfsrRole('Set-DfsrMembership').setMembership(groupName, folderName, computerName, contentPath, primaryMember);
  }
  listDfsrMemberships(groupName: string, folderName: string) {
    return this.requireDfsrRole('Get-DfsrMembership').listMemberships(groupName, folderName);
  }
}

// ── AD CS adapter (PRD-Windows-Server-Advanced.md §5 P13) ────────────────

class WindowsAdcsAdapter implements IAdcsProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('AD-Certificate')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getAdcsRole();
    if (!role) throw new Error(`${cmdletName} : Active Directory Certificate Services is not available on this computer.`);
    return role;
  }

  installCA(installation: CaInstallationInfo): CaInstallationResultInfo {
    const role = this.requireRole('Install-AdcsCertificationAuthority');
    if (installation.caType.startsWith('Enterprise') && !this.pc.belongsToDomain()) {
      return { ok: false, message: 'Install-AdcsCertificationAuthority : An enterprise certification authority requires a computer that belongs to an AD DS domain.' };
    }
    return installation.caType.endsWith('SubordinateCa') ? role.requestSubordinate(installation) : role.installCA(installation);
  }

  hostName(): string {
    const { hostName, domainName } = this.pc.ipGlobalProperties();
    return domainName === '' ? hostName : `${hostName}.${domainName}`;
  }

  listTemplates(): CaTemplateInfo[] {
    return this.requireRole('Get-CATemplate').listTemplates();
  }

  addTemplate(name: string): AdcsOpResult {
    return this.requireRole('Add-CATemplate').addTemplate(name);
  }

  getCertificate(templateName: string, dnsName: string, requestedEku?: string): CertificateRequestResultInfo {
    const res = this.requireRole('Get-Certificate').submitRequest(`CN=${dnsName}`, templateName, { requestedEku });
    if (!res.ok) return { ok: false, message: res.message };
    const c = res.certificate!;
    // PRD §5 P14 — feed the personal store so `New-WebBinding -CertificateHash`
    // can reference an AD CS-issued cert exactly like a self-signed one.
    this.pc.getCertStore().add(c, res.privateKey!);
    return {
      ok: true, message: res.message,
      certificate: { serialNumber: c.serialNumber, subject: c.subject, issuer: c.issuer, notBefore: c.notBefore, notAfter: c.notAfter },
    };
  }
}

// ── Personal certificate store adapter (PRD-Windows-Server-Advanced.md §5 P14) ──
// Unconditional (no RoleManager gate): the PKI client module ships on every
// Windows SKU, not just servers with a role installed.

const PKI_LOCATIONS: readonly string[] = ['LocalMachine', 'CurrentUser'];
const PKI_STORES: readonly string[] = ['CA', 'Disallowed', 'My', 'Root'];

function storedCertificateInfo(c: X509Certificate, hasPrivateKey: boolean): StoredCertificateInfo {
  return {
    hasPrivateKey,
    thumbprint: certificateThumbprint(c), serialNumber: c.serialNumber, subject: c.subject, issuer: c.issuer,
    notBefore: c.notBefore, notAfter: c.notAfter, enhancedKeyUsage: c.extensions?.extKeyUsage ?? [],
  };
}

class WindowsPkiAdapter implements IPkiProvider {
  constructor(private readonly pc: WindowsPC) {}

  newSelfSignedCertificate(dnsNames: readonly string[], extKeyUsage: readonly string[] = ['serverAuth']): StoredCertificateInfo {
    const now = this.pc.simulatedDate().getTime();
    const { cert, privateKey } = generateSelfSignedCertificate(`CN=${dnsNames[0]}`, { now, extKeyUsage, subjectAltName: dnsNames.map(name => `DNS:${name}`) });
    const thumbprint = this.pc.getCertStore().add(cert, privateKey);
    return { ...storedCertificateInfo(cert, true), thumbprint };
  }

  listCertificates(): StoredCertificateInfo[] {
    return this.pc.getCertStore().list().map(cert => storedCertificateInfo(cert, true));
  }

  certificateStores(location: string): readonly string[] | null {
    return PKI_LOCATIONS.some((known) => known.toLowerCase() === location.toLowerCase()) ? PKI_STORES : null;
  }

  certificatesIn(location: string, store: string): readonly StoredCertificateInfo[] | null {
    const stores = this.certificateStores(location);
    const name = stores?.find((known) => known.toLowerCase() === store.toLowerCase());
    if (name === undefined) return null;
    if (location.toLowerCase() !== 'localmachine') return [];
    const certificates = name === 'My' ? this.pc.getCertStore().list()
      : name === 'Root' ? this.pc.getTrustedCertificateAuthorities()
        : name === 'Disallowed' ? this.pc.getCertStore().listDisallowed() : this.pc.getCertStore().listIntermediates();
    return certificates.map(cert => storedCertificateInfo(cert, name === 'My'));
  }

  removeCertificate(location: string, store: string, thumbprint: string): boolean {
    if (location.toLowerCase() !== 'localmachine') return false;
    const wanted = thumbprint.toUpperCase();
    if (store.toLowerCase() === 'my') return this.pc.getCertStore().remove(wanted);
    if (store.toLowerCase() === 'ca') return this.pc.getCertStore().removeIntermediate(wanted);
    if (store.toLowerCase() === 'disallowed') return this.pc.getCertStore().allowAgain(wanted);
    if (store.toLowerCase() !== 'root') return false;
    const found = this.pc.getTrustedCertificateAuthorities().find((c) => certificateThumbprint(c) === wanted);
    return found !== undefined && this.pc.removeTrustedCertificateAuthority(found);
  }

  exportCertificate(thumbprint: string): string | null {
    const wanted = thumbprint.toUpperCase();
    const found = [...this.pc.getCertStore().list(), ...this.pc.getTrustedCertificateAuthorities()].find((c) => certificateThumbprint(c) === wanted);
    return found === undefined ? null : certToPem(found);
  }

  readCertificate(text: string): StoredCertificateInfo | null {
    const cert = fileTextToCert(text);
    return cert === null ? null : storedCertificateInfo(cert, false);
  }

  trustRootCertificate(text: string): StoredCertificateInfo | null {
    const cert = fileTextToCert(text);
    if (cert === null) return null;
    this.pc.trustOnce(cert);
    return storedCertificateInfo(cert, false);
  }

  disallowCertificate(text: string): StoredCertificateInfo | null {
    const cert = fileTextToCert(text);
    if (cert === null) return null;
    this.pc.getCertStore().disallow(cert);
    return storedCertificateInfo(cert, false);
  }

  addIntermediateCertificate(text: string): StoredCertificateInfo | null {
    const cert = fileTextToCert(text);
    if (cert === null) return null;
    this.pc.getCertStore().addIntermediate(cert);
    return storedCertificateInfo(cert, false);
  }

  exportPfx(thumbprint: string, password: string, withChain: boolean): PfxExportResult {
    const entry = this.pc.getCertStore().get(thumbprint);
    if (entry === null) return { refused: 'no-key' };
    if (entry.exportable === false) return { refused: 'not-exportable' };
    const root = this.pc.getTrustedCertificateAuthorities();
    const above = withChain ? this.pc.getCertStore().chainOf(entry.cert) : [];
    const top = above.at(-1) ?? entry.cert;
    const anchor = withChain ? root.find((candidate) => candidate.subject === top.issuer && candidate !== entry.cert) : undefined;
    const contents = { certificates: [entry.cert, ...above, ...(anchor === undefined ? [] : [anchor])], key: entry.privateKey };
    return { content: bytesToFileText(encodePkcs12(contents, password, systemRandom)) };
  }

  importPfx(content: string, password: string, exportable: boolean): PfxImportResult {
    const read = decodePkcs12(fileTextToBytes(content), password);
    if ('error' in read) return { refused: read.error };
    const { certificates, key } = read.contents;
    const own = key === undefined ? undefined : certificates.find((certificate) => privateKeyPairsWith(certificate.publicKey, key));
    if (own !== undefined && key !== undefined) this.pc.getCertStore().add(own, key, exportable);
    for (const certificate of certificates.filter((candidate) => candidate !== own)) {
      if (!isSelfSigned(certificate)) this.pc.getCertStore().addIntermediate(certificate);
    }
    return { certificates: (own === undefined ? certificates : [own]).map((certificate) => storedCertificateInfo(certificate, certificate === own)) };
  }
}

// ── RDP adapter (PRD-Windows-Server-Advanced.md §5 P17) ───────────────────
// Unconditional (no RoleManager gate): Remote Desktop ships on every
// Windows SKU, matching WinRM's own unconditional wiring.

class WindowsRdpAdapter implements IRdpProvider {
  constructor(private readonly pc: WindowsPC) {}

  enable(): RdpOpResult { this.pc.rdp.enable(); return { ok: true, message: '' }; }
  disable(): RdpOpResult { this.pc.rdp.disable(); return { ok: true, message: '' }; }

  listSessions(): RdpSessionInfo[] { return this.pc.rdp.sessions.list(); }

  logoff(sessionId: number): RdpOpResult {
    if (!this.pc.logoffRdpSession(sessionId)) return { ok: false, message: `logoff : No session exists for ID ${sessionId}.` };
    return { ok: true, message: '' };
  }
}

// ── Failover Clustering / WSFC adapter (Server Manager — WindowsServer only, gated on Failover-Clustering) ──

class WindowsClusterAdapter implements IClusterProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string): void {
    if (!this.pc.getRoleManager()?.isInstalled('Failover-Clustering')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
  }

  /** Most cluster cmdlets additionally need `New-Cluster` to have actually run on this node. */
  private requireCluster(cmdletName: string) {
    this.requireRole(cmdletName);
    const cluster = this.pc.getClusterRole();
    if (!cluster) throw new Error(`${cmdletName} : No cluster was found on this server. Access to a remote cluster may be blocked by the firewall.`);
    return cluster;
  }

  newCluster(clusterName: string, selfNodeName: string, peers: ClusterPeerInfo[]): ClusterOpResult {
    this.requireRole('New-Cluster');
    const server = this.pc as WindowsServer;
    if (typeof server.newCluster !== 'function') {
      return { ok: false, message: 'New-Cluster : This computer cannot host a failover cluster.' };
    }
    return server.newCluster(clusterName, selfNodeName, peers);
  }

  getClusterNodes(): ClusterNodeInfo[] { return this.requireCluster('Get-ClusterNode').listNodes(); }
  hasClusterQuorum(): boolean { return this.requireCluster('Get-Cluster').hasQuorum(); }

  addClusterFileServerRole(name: string, preferredOwners: string[]): ClusterOpResult {
    return this.requireCluster('Add-ClusterFileServerRole').groups.addFileServerRole(name, preferredOwners);
  }

  getClusterGroups(): ClusterGroupInfo[] { return this.requireCluster('Get-ClusterGroup').groups.listGroups(); }

  moveClusterGroup(name: string, targetNode: string): ClusterOpResult {
    return this.requireCluster('Move-ClusterGroup').groups.moveGroup(name, targetNode);
  }
}

// ── WSUS adapter (Server Manager — WindowsServer only, gated on UpdateServices) ──

class WindowsWsusAdapter implements IWsusProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('UpdateServices')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getWsusRole();
    if (!role) throw new Error(`${cmdletName} : Windows Server Update Services is not available on this computer.`);
    return role;
  }

  listProducts() { return this.requireRole('Get-WsusProduct').listProducts(); }
  selectProduct(title: string, enabled: boolean) { this.requireRole('Set-WsusProduct').selectProduct(title, enabled); }
  synchronise() { this.requireRole('Get-WsusServer').synchroniseCatalog(); }
  listCatalog() { return this.requireRole('Get-WsusUpdate').listCatalog(); }
  listComputers() { return this.requireRole('Get-WsusComputer').listComputers(); }
  listGroups() { return this.requireRole('Get-WsusServer').listGroups(); }
  createGroup(name: string) { return this.requireRole('Get-WsusServer').createGroup(name); }
  approveUpdate(kbId: string, targetGroup: string, action: 'Install' | 'Uninstall' | 'NotApproved') {
    return this.requireRole('Approve-WsusUpdate').approve(kbId, targetGroup, action);
  }
  declineUpdate(kbId: string) { return this.requireRole('Deny-WsusUpdate').decline(kbId); }
  port() {
    this.requireRole('Get-WsusServer');
    return WSUS_PORT;
  }
}

class WindowsUpdateClientAdapter implements IWindowsUpdateProvider {
  constructor(private readonly pc: WindowsPC) {}

  pointAtServer(server: string, targetGroup?: string): void { configureIntranetServer(this.pc.registry, server, targetGroup); }
  search(criteria: string) { return this.pc.updateAgent.search(criteria); }
  download(kbId: string) { return this.pc.updateAgent.download(kbId); }
  install(kbId: string) { return this.pc.updateAgent.install(kbId); }
  isDownloaded(kbId: string) { return this.pc.updateAgent.isDownloaded(kbId); }
  rebootRequired() { return this.pc.updateAgent.rebootRequired; }
}

// ── Print and Document Services adapter (Server Manager — WindowsServer only, gated on Print-Services) ──

class WindowsPrintAdapter implements IPrintProvider {
  constructor(private readonly pc: WindowsPC) {}

  private requireRole(cmdletName: string) {
    if (!this.pc.getRoleManager()?.isInstalled('Print-Services')) {
      throw new Error(commandNotFoundMessage(cmdletName));
    }
    const role = this.pc.getPrintServerRole();
    if (!role) throw new Error(`${cmdletName} : Print and Document Services is not available on this computer.`);
    return role;
  }

  listPrinters(): PrinterInfo[] | 'spooler-stopped' {
    if (this.pc.getServiceManager().getService('Spooler')?.state !== 'Running') return 'spooler-stopped';
    const role = this.pc.getPrintServerRole();
    const shared = (role?.sharedPrinters() ?? []).map((shareName) => ({
      name: shareName, driverName: '', portName: '', shareName, jobCount: role?.listJobs(shareName).length ?? 0,
    }));
    return [...shared, ...INBOX_PRINTERS.map((printer) => ({ ...printer, jobCount: 0 }))];
  }

  addPrinter(shareName: string): PrintOpResult { return this.requireRole('Add-Printer').addPrinter(shareName); }

  getPrintJobs(shareName: string): PrintJobInfo[] {
    return this.requireRole('Get-PrintJob').listJobs(shareName).map((j) => ({
      id: j.id, document: j.document, owner: j.owner, submittedAt: j.submittedAt.getTime(), size: j.size, status: j.status,
    }));
  }

  removePrintJob(shareName: string, jobId: number): PrintOpResult {
    return this.requireRole('Remove-PrintJob').removeJob(shareName, jobId);
  }
}

// ── Licensing adapter (unconditional — every SKU) ─────────────────────────

class WindowsLicensingAdapter implements ILicensingProvider {
  constructor(private readonly pc: WindowsPC) {}

  getProductName(): string {
    return this.pc.getDeviceType() === 'windows-server'
      ? WINDOWS_SERVER_PRODUCT_IDENTITY.productName
      : WINDOWS_CLIENT_PRODUCT_IDENTITY.productName;
  }

  getState(): LicenseStateInfo { return this.pc.licensing.getState(); }
  getProductKey(): string | null { return this.pc.licensing.getProductKey(); }
}

// ── Remoting adapter (Invoke-Command -ComputerName / Test-WSMan) ──────────
//
// Resolves the target through the same simulated-topology lookup the SSH
// clients use (`findHostByAddress`), then — when the target is genuinely a
// WindowsPC — hands back a handle onto ITS OWN memoized PSInterpreter, so a
// script block dispatched there truly runs against that device's services /
// processes / registry / event log, not the caller's.

class WindowsCapabilityAdapter implements ICapabilityProvider {
  constructor(private readonly pc: WindowsPC) {}

  private isServerEdition(): boolean { return this.pc.getWindowsEdition() === 'server'; }

  list(): CapabilityInfo[] {
    const host = this.pc.openSshHost();
    return [
      ...OPENSSH_CAPABILITIES.map(capability => ({ capability, installed: openSshInstalled(host, capability) })),
      ...RSAT_CAPABILITIES.map(capability => ({ capability, installed: this.isServerEdition() || this.pc.rsatCapabilities.has(capability.name) })),
    ].map(({ capability, installed }) => ({
      name: capability.name, displayName: capability.displayName, description: capability.description,
      state: installed ? 'Installed' : 'NotPresent',
    }));
  }

  private elevationRefusal(): { ok: false; message: string } | null {
    return this.pc.getUserManager().isCurrentUserAdmin() ? null : { ok: false, message: WIN32_MESSAGES.get(740)! };
  }

  add(name: string): { ok: boolean; message: string } {
    const refusal = this.elevationRefusal();
    if (refusal !== null) return refusal;
    const openSsh = openSshCapabilityNamed(name);
    if (openSsh !== undefined) {
      installOpenSsh(this.pc.openSshHost(), openSsh);
      return { ok: true, message: '' };
    }
    const capability = RSAT_CAPABILITIES.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (!capability) return { ok: false, message: `The capability "${name}" is not available: only OpenSSH and the RSAT tools built in this simulator can be added.` };
    if (this.isServerEdition() || this.pc.rsatCapabilities.has(capability.name)) return { ok: true, message: '' };
    this.pc.rsatCapabilities.add(capability.name);
    capability.register(this.pc.cmdletOverlay);
    return { ok: true, message: '' };
  }

  remove(name: string): { ok: boolean; message: string } {
    const refusal = this.elevationRefusal();
    if (refusal !== null) return refusal;
    const openSsh = openSshCapabilityNamed(name);
    if (openSsh !== undefined) {
      removeOpenSsh(this.pc.openSshHost(), openSsh);
      return { ok: true, message: '' };
    }
    const capability = RSAT_CAPABILITIES.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (!capability) return { ok: false, message: `The capability "${name}" is not available.` };
    if (this.isServerEdition()) return { ok: false, message: 'The tools of a Windows Server are part of the edition and cannot be removed here; uninstall the role management feature instead.' };
    if (!this.pc.rsatCapabilities.delete(capability.name)) return { ok: true, message: '' };
    const scratch = new CmdletRegistry();
    capability.register(scratch);
    for (const cmdlet of scratch.cmdlets()) this.pc.cmdletOverlay.unregister(cmdlet);
    return { ok: true, message: '' };
  }
}

class WindowsRemotingAdapter implements IRemotingProvider {
  constructor(private readonly pc: WindowsPC) {}

  private readonly held: PSSessionEntry[] = [];
  private lastSessionId = 0;

  openRunspace(request: RemoteConnectionRequest): RemoteRunspace | { readonly error: string } {
    return this.pc.journaled(() => ({ value: this.dial(request) })) ?? { error: 'Access is denied.' };
  }

  private dial(request: RemoteConnectionRequest): RemoteRunspace | { readonly error: string } {
    const opening = this.pc.openWinRmRunspace(request);
    if (opening.ok === false) return { error: opening.error };
    const { runspace } = opening;
    const { computerName } = request;
    return {
      instanceId: newGuid(),
      computerName,
      isOpen: () => runspace.isOpen,
      invoke: (script) => {
        const reply = this.pc.journaled(() => runspace.invoke(encodeInvocation(script)));
        if (reply === null) return { error: NON_INTERACTIVE_HOST };
        return reply.ok === true ? decodeItems(reply) : { error: String(reply.message ?? 'Access is denied.') };
      },
      enter: (keepOpen) => this.pc.noteEnteredSession({
        computerName, user: request.credential?.username ?? this.pc.getUserManager().currentUser, runspace, keepOpen,
      }),
      close: () => runspace.close(),
    };
  }

  createSession(runspace: RemoteRunspace, name?: string): PSSessionEntry {
    const known = this.held.find(entry => entry.runspace === runspace);
    if (known !== undefined) return known;
    const id = ++this.lastSessionId;
    const entry: PSSessionEntry = { id, name: name ?? `Runspace${id}`, runspace };
    this.held.push(entry);
    return entry;
  }

  sessions(): readonly PSSessionEntry[] { return this.held; }

  removeSession(instanceId: string): void {
    const index = this.held.findIndex(entry => entry.runspace.instanceId === instanceId);
    if (index >= 0) this.held.splice(index, 1)[0].runspace.close();
  }

  promptForCredential(request: CredentialRequest): { username: string; password: string } | null {
    return this.pc.promptForCredential(request);
  }

  winRmConfiguration(): { root: WinRmContainer; serviceRunning: boolean; administrator: boolean } {
    const { winrm } = this.pc;
    const { children } = winRmConfigTree(winrm);
    return {
      root: {
        name: 'localhost',
        children: [...children.map(node => (node.name === 'Winrs' ? { ...node, name: 'Shell' } : node)), winRmListenerContainer(winrm, this.pc.winRmAddresses())],
      },
      serviceRunning: winrm.serviceRunning,
      administrator: this.pc.getUserManager().isCurrentUserAdmin(),
    };
  }

  askToContinue(request: ContinueRequest): boolean | null { return this.pc.askToContinue(request); }

  addListener(transport: WinRmTransport, settings: WinRmListenerSettings): string | null { return this.pc.winrm.addListener(transport, settings); }

  removeListener(transport: WinRmTransport): void { this.pc.winrm.removeListener(transport); }

  startWinRmService(): void { this.pc.winrm.startService(); }

  runCommand(computerName: string, line: string, credential?: { username: string; password: string }): { ok: boolean; output?: string; error?: string } {
    return this.pc.runRemoteCommand(computerName, line, credential);
  }

  refreshPolicy(computerName: string, scope: 'both' | 'computer' | 'user', delayMinutes: number): { ok: boolean; output?: string; error?: string } {
    return this.pc.runRemoteRequest(computerName, { op: 'gpupdate', scope, delayMinutes });
  }

  localComputerName(): string { return this.pc.getHostname(); }

  identifyComputer(name: string, useSsl = false, port?: number): { code: string; message: string } | null {
    const target = this.pc.resolveHostnameSync(name)?.toString();
    if (target === undefined) return { code: '2150859193', message: WINRM_NAME_NOT_RESOLVED };
    const stack = this.pc.getTcpStack();
    if (useSsl) {
      const outcome = probeTlsPeer(stack, target, port ?? WINRM_HTTPS_PORT, {
        servername: name, trustAnchors: this.pc.certificateAnchors(),
      });
      return outcome.ok && outcome.verified ? null : { code: '2150859046', message: WINRM_UNREACHABLE };
    }
    const attempt = stack.open(target, port ?? WINRM_HTTP_PORT);
    attempt.socket?.close();
    if (attempt.outcome === 'open') return null;
    return attempt.outcome === 'refused' ? { code: '2150858770', message: WINRM_CANNOT_CONNECT } : { code: '2150859046', message: WINRM_UNREACHABLE };
  }

  enablePSRemoting(): void { this.pc.enableRemoteManagement(); }
  isLocalRemotingEnabled(): boolean { return this.pc.winrm.enabled; }
  isLocalCredSSPEnabled(): boolean { return this.pc.winrm.credSSP; }
}

// ── Public factory ─────────────────────────────────────────────────────────

/**
 * Build a PSProviders bag backed by a real WindowsPC device.
 *
 * A machine has ONE registry, ONE event log and ONE set of network
 * tables, and every door into it — the `reg`/`netsh` commands of `cmd`,
 * the cmdlets of PowerShell, the legacy PowerShellExecutor — must reach
 * that same store, or the same box answers two different things about
 * itself depending on which shell you asked. So the default for every
 * piece of shared state is the device's own field, never a fresh
 * detached object: a caller that passes no `shared` bag gets a
 * PowerShell wired to the real machine, not to a private copy of it.
 * (The defaults used to be detached, and both production call sites
 * spelled the six fields out by hand to avoid them — which worked right
 * up until a third caller forgot.)
 *
 * The `shared` argument therefore exists only to let a caller substitute
 * a store deliberately. Production callers can, and should, omit it.
 */

export function createWindowsPSProviders(
  pc: WindowsPC,
  shared?: {
    registry?:       PSRegistryProvider;
    eventLog?:       PSEventLogProvider;
    network?:        NetworkStateRefs;
  },
): PSProviders {
  const reg = shared?.registry ?? pc.registry;
  const log = shared?.eventLog ?? pc.eventLog;
  const net = shared?.network ?? {
    extraIPs:             pc.extraIPs,
    extraRoutes:          pc.extraRoutes,
    firewallRules: pc.firewallRules,
    networkProfiles:      pc.networkProfiles,
  };
  return {
    filesystem:     new WindowsFileSystemAdapter(pc),
    services:       new WindowsServiceAdapter(pc),
    processes:      new WindowsProcessAdapter(pc),
    jobs:           new JobProvider({
      now: () => (pc as unknown as { simulatedNow: () => number }).simulatedNow(),
      advance: (ms) => (pc as unknown as { advanceTime: (ms: number) => void }).advanceTime(ms),
    }),
    users:          new WindowsUserAdapter(pc),
    registry:       new WindowsRegistryAdapter(reg, (path, right) => pc.mayAccessRegistry(path, right), (security, group) => pc.registryKeySddlOf(security, group)),
    eventLog:       new WindowsEventLogAdapter(log),
    directoryAudit: pc.directoryAudit(),
    pipelineAudit:  pc.pipelineAudit(),
    transcript:     pc.transcriptPort(),
    network:        new WindowsNetworkAdapter(pc, net),
    vpn:            new WindowsVpnAdapter(pc),
    // Le fuseau vit sur l'identite de la machine, la meme que
    // `timedatectl` lit cote Linux (`PRD-NTP-Tutoriel.md` §5).
    identity: {
      get timezone(): string { return pc.getTimezoneStore().timezone; },
      setTimezone: (name: string) => { pc.getTimezoneStore().setTimezone(name); },
      mayChangeTimezone: () => pc.mayChangeTimezone(),
    },
    scheduledTasks: new WindowsScheduledTaskAdapter(pc),
    disks:          new WindowsDiskAdapter(pc),
    wmi:            new WindowsWmiAdapter(pc),
    environment:    new WindowsEnvironmentAdapter(pc),
    remoting:       new WindowsRemotingAdapter(pc),
    roles:          pc.getRoleManager() ? new WindowsRoleAdapter(pc) : null,
    // Any Windows machine maps a network drive; only SERVING a share needs
    // the File Server role, and the adapter checks that itself on the two
    // operations that require it.
    smb:            new WindowsSmbAdapter(pc),
    ad:             new WindowsAdAdapter(pc),
    computer:       new WindowsComputerAdapter(pc),
    dns:            pc.getRoleManager() ? new WindowsDnsServerAdapter(pc) : null,
    dnsClient:      new WindowsDnsClientAdapter(pc),
    dhcp:           pc.getRoleManager() ? new WindowsDhcpServerAdapter(pc) : null,
    nps:            pc.getRoleManager() ? new WindowsNpsAdapter(pc) : null,
    gpo:            new WindowsGpoAdapter(pc),
    laps:           new WindowsLapsAdapter(pc),
    bitlocker:      bitLockerProviderOf(pc),
    iis:            pc.getRoleManager() ? new WindowsIisAdapter(pc) : null,
    exchange:       pc.getRoleManager() ? new WindowsExchangeAdapter(pc) : null,
    adcs:           pc.getRoleManager() ? new WindowsAdcsAdapter(pc) : null,
    pki:            new WindowsPkiAdapter(pc),
    dfs:            pc.getRoleManager() ? new WindowsDfsAdapter(pc) : null,
    rdp:            new WindowsRdpAdapter(pc),
    cluster:        pc.getRoleManager() ? new WindowsClusterAdapter(pc) : null,
    wsus:           pc.getRoleManager() ? new WindowsWsusAdapter(pc) : null,
    defender:       { engine: pc.defender, isAdmin: () => pc.getUserManager().isCurrentUserAdmin(), machineId: () => pc.machineUuid() },
    windowsUpdate:  new WindowsUpdateClientAdapter(pc),
    power:          { request: (kind) => pc.power.requestFromCim(kind) },
    print:          new WindowsPrintAdapter(pc),
    licensing:      new WindowsLicensingAdapter(pc),
    capabilities:   new WindowsCapabilityAdapter(pc),
  };
}
