/**
 * PSProviders — Dependency-injection bag for system resource providers.
 *
 * Each interface defines the minimal surface a category of Windows cmdlets needs.
 * The PSRuntime receives a PSProviders instance at construction time; core cmdlets
 * (Write-Host, ForEach-Object, etc.) do not use providers at all.
 *
 * Concrete implementations:
 *   - WindowsPSProviders (src/powershell/providers/WindowsPSProviders.ts)
 *     → wraps the real WindowsPC managers (filesystem, registry, services…)
 *   - NullProviders (src/powershell/providers/NullProviders.ts)
 *     → all nulls, used by the standalone PSInterpreter (no Windows device)
 */

import type { TaskLogon } from '@/network/devices/windows/ScheduledTaskLogon';
import type { WebsiteInfo } from '@/network/devices/windows/server/iis/WindowsIisRole';
import type { IisBinding } from '@/network/devices/windows/server/iis/IisBindings';
import type { RegistryKeyInfo, RegistryValueType } from '@/network/devices/windows/PSRegistryProvider';
import type { RegistryAce, RegistrySecurity } from '@/network/devices/windows/RegistryAccess';
import type { AceInheritFlag } from '@/network/devices/windows/WindowsFileSystem';
import type { BitLockerVolumes } from '@/network/devices/windows/bitlocker/BitLockerVolumes';
import type { LapsGrant, LapsOutcome, LapsPasswordView, LapsTarget } from '@/network/devices/windows/laps/LapsDirectory';
import type { DefenderEngine } from '@/network/devices/windows/defender/DefenderEngine';

import type { JobOrigin } from './JobTable';
import type { RemoteScript, RemoteStreamItem } from '@/powershell/runtime/PSRuntime';
import type { ContinueRequest } from '@/powershell/credential/ChoicePrompt';
import type { WinRmListenerSettings, WinRmTransport } from '@/network/devices/windows/WindowsWinRmConfig';
import type { CredentialRequest } from '@/powershell/credential/CredentialRequest';
import type { WinRmContainer } from '@/network/devices/windows/WinRmConfigTree';
import type { DnsLookupFailure } from '@/network/devices/windows/dnsLookupFailure';
import type { DhcpFailoverChanges, DhcpFailoverRequest, DhcpFailoverView } from '@/network/devices/windows/server/dhcp/WindowsDhcpServerRole';
import type {
  DhcpV6OpResult, DhcpV6ScopeInfo, DhcpV6ScopeRequest, DhcpV6LeaseInfo, DhcpV6ReservationInfo, DhcpV6ExclusionInfo,
} from '@/network/devices/windows/server/dhcp/WindowsDhcpv6';
import type { GpInheritanceInfo, GpoPermissionInfo, GroupWriteOptions, OrgUnitWriteOptions, UserStateChanges, UserWriteOptions } from '@/network/devices/windows/server/ad/DirectoryStore';

import type { AccountLockoutState } from '@/network/devices/windows/server/ad/adUser';
import type { GpoPermissionLevel } from '@/network/devices/windows/server/ad/gpoSecurity';
import type { AddsForestOptions } from '@/network/devices/windows/server/ad/adFunctionalLevels';
import type { DirectoryTarget } from './adRemoteDirectory';
import type { NetRouteIdentity, NetRouteUpdate } from '@/network/devices/windows/netRoute';
import type { NetFirewallRuleEntry } from '@/network/devices/windows/netFirewallRule';
import type {
  FirewallProfileName, NetFirewallProfileRow,
} from '@/network/devices/windows/netFirewallProfile';
import type { NetAdapterEntry } from '@/network/devices/windows/netAdapter';
import type { NetNeighborPlan, NetNeighborRow } from '@/network/devices/windows/netNeighbor';
import type { NetPrefixPolicyRow } from '@/network/devices/windows/netPrefixPolicy';
import type { DnsAnswerRow, DnsCacheRow } from '@/network/devices/windows/dnsClientCache';
import type { ReplayAwait } from '@/powershell/nativeAsync';
import type {
  DnsClientGlobalSettings, DohServerAddress, NrptGlobalSettings, NrptRule, NrptRuleDraft,
} from '@/network/devices/windows/dnsClientSettings';

// ─── Entry types re-exported for cmdlet use ────────────────────────────────

export interface DirEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  mtime: Date;
  ctime?: Date;
  attributes?: Set<string>;
  owner?: string;
}

export interface RegistryValue {
  name: string;
  value: string | number;
  type: 'String' | 'DWord' | 'QWord' | 'ExpandString' | 'MultiString' | 'Binary';
}

export interface ServiceInfo {
  name: string;
  displayName: string;
  description: string;
  state: string;
  startType: string;
  serviceType: string;
  binaryPath: string;
  account: string;
  /** Services this one depends on (ServicesDependedOn). */
  dependencies: string[];
  /** Services that depend on this one (DependentServices) — reverse lookup. */
  dependents: string[];
  canPauseAndContinue: boolean;
  canShutdown: boolean;
  canStop: boolean;
  /** PID of the hosting process, or 0 when not running. */
  processId: number;
}

export interface ProcessInfo {
  pid: number;
  startedAtMs?: number;
  name: string;
  ppid: number;
  owner: string;
  handles: number;
  npmK: number;
  pmK: number;
  wsK: number;
  cpuSec: number;
  threads: number;
  cpuPercent: number;
  status: string;
  sessionId: number;
  critical: boolean;
  path?: string;
}

export interface UserInfo {
  name: string;
  fullName: string;
  description: string;
  sid: string;
  enabled: boolean;
  passwordRequired: boolean;
  lastLogon: Date | null;
  passwordLastSet?: Date | null;
  accountExpires?: Date | null;
  userMayChangePassword?: boolean;
  passwordExpires?: Date | null;
  passwordChangeableDate?: Date | null;
}

export interface GroupMemberInfo {
  readonly objectClass: 'User' | 'Group';
  readonly name: string;
  readonly principalSource: 'Local' | 'ActiveDirectory' | 'Unknown';
  readonly sid: string;
}

export interface LocalUserChanges {
  enabled?: boolean;
  fullName?: string;
  description?: string;
  password?: string;
  accountExpires?: Date | null;
  userMayChangePassword?: boolean;
  passwordNeverExpires?: boolean;
}

export interface GroupInfo {
  name: string;
  description: string;
  sid: string;
  members: string[];
}

export interface EventLogEntryInfo {
  index: number;
  timeGenerated: Date;
  entryType: string;
  source: string;
  eventId: number;
  category: string;
  message: string;
  data?: Record<string, string>;
  userSid?: string;
}

export type { NetAdapterEntry };

export interface SocketConnection {
  readonly ok: true;
  readonly localAddress: string;
  send(bytes: Uint8Array): boolean;
  close(): void;
}

export interface IPAddressInfo {
  ipAddress: string;
  prefixLength: number;
  ifAlias: string;
  ifIndex: number;
  prefixOrigin: string;
  suffixOrigin: string;
  addressFamily: string;
  gateway?: string;
  /** Residual DHCP lease lifetimes (seconds); undefined for non-leased addresses. */
  validLifetimeSeconds?: number;
  preferredLifetimeSeconds?: number;
  skipAsSource?: boolean;
  type?: 'Unicast' | 'Anycast';
  policyStore?: 'ActiveStore' | 'PersistentStore';
}

export interface RouteInfo {
  destinationPrefix: string;
  ifAlias: string;
  ifIndex?: number;
  nextHop: string;
  routeMetric: number;
  addressFamily?: string;
  publish?: 'No' | 'Age' | 'Yes';
  protocol?: string;
  policyStore?: 'ActiveStore' | 'PersistentStore';
  validLifetimeSeconds?: number;
  preferredLifetimeSeconds?: number;
}

// ─── PowerShell Remoting (Invoke-Command -ComputerName / Test-WSMan) ───────

export interface RemoteConnectionRequest {
  readonly computerName: string;
  readonly credential?: { username: string; password: string };
  readonly useSsl?: boolean;
  readonly port?: number;
  readonly skipCaCheck?: boolean;
  readonly skipCnCheck?: boolean;
  readonly throughRpc?: boolean;
}

export interface RemoteRunspace {
  readonly instanceId: string;
  readonly computerName: string;
  isOpen(): boolean;
  invoke(request: RemoteScript): RemoteStreamItem[] | { readonly error: string };
  enter(keepOpen: boolean): void;
  close(): void;
}

export interface PSSessionEntry {
  readonly id: number;
  readonly name: string;
  readonly runspace: RemoteRunspace;
}

export interface WindowsFeatureInfo {
  name: string;
  displayName: string;
  installState: 'Installed' | 'InstallPending' | 'Available';
  featureType: 'Role' | 'Role Service' | 'Feature';
  psModule?: string;
}

export interface IRoleProvider {
  listFeatures(): WindowsFeatureInfo[];
  getFeature(name: string): WindowsFeatureInfo | null;
  isInstalled(name: string): boolean;
  installFeature(name: string, opts?: { includeManagementTools?: boolean; whatIf?: boolean }):
    { ok: boolean; message: string; changed: readonly WindowsFeatureInfo[]; restartNeeded?: boolean };
  uninstallFeature(name: string): { ok: boolean; message: string; changed: readonly WindowsFeatureInfo[]; restartNeeded?: boolean };
}

export interface SmbShareInfo {
  name: string;
  path: string;
  description: string;
  special: boolean;
  encryptData: boolean;
}

export interface SmbConnectionInfo {
  server: string;
  share: string;
  userName: string;
  credential: string;
  dialect: string;
  encrypted: boolean;
  signed: boolean;
  numOpens: number;
}

export interface SmbSessionInfo {
  id: number;
  clientComputerName: string;
  clientIp: string;
  user: string;
  shares: string[];
  numOpens: number;
  dialect: string;
  encrypted: boolean;
  secondsExists: number;
}

export interface ISmbProvider {
  listShares(): SmbShareInfo[];
  getShare(name: string): SmbShareInfo | null;
  newShare(name: string, path: string, opts?: { description?: string; fullAccess?: string[]; changeAccess?: string[]; readAccess?: string[]; encryptData?: boolean }):
    { ok: boolean; message: string };
  setShareEncryption?(name: string, encryptData: boolean): { ok: boolean; message: string };
  closeSession?(id: number): boolean;
  listConnections?(): SmbConnectionInfo[];
  removeShare(name: string): { ok: boolean; message: string };
  listShareAccess?(name: string): Array<{ account: string; access: 'Full' | 'Change' | 'Read' }> | null;
  grantShareAccess?(name: string, account: string, access: 'Full' | 'Change' | 'Read'): { ok: boolean; message: string };
  revokeShareAccess?(name: string, account: string): { ok: boolean; message: string };
  listSessions(): SmbSessionInfo[];
  /** Mapped network drives — the very table `net use` shows, per `New-PSDrive -Persist`. */
  listMappings?(): Array<{ local: string; remote: string; status: string; user: string }>;
  mapDrive?(local: string, remote: string, credential?: { username: string; password: string }, requirements?: { sign?: boolean; encrypt?: boolean }): { ok: boolean; error?: string };
  unmapDrive?(target: string): boolean;
  serverConfiguration?(): Array<[string, boolean | number | string]>;
  setServerConfiguration?(name: string, value: boolean | number | string): { ok: boolean; message: string };
  clientConfiguration?(): Array<[string, boolean | number | string]>;
  setClientConfiguration?(name: string, value: boolean | number | string): { ok: boolean; message: string };
}

// ── AD DS (Active Directory Domain Services) ────────────────────────────────

export interface AdUserInfo {
  guid: string; commonName: string; memberOfDns: string[];
  sam: string; upn: string; dn: string; sid: string; enabled: boolean; memberOf: string[]; fullName: string;
  department: string; title: string; emailAddress: string; passwordLastSet: Date | null; passwordNeverExpires: boolean;
  servicePrincipalNames: string[];
  properties: Record<string, string>;
  flags: Record<string, boolean>;
  accountExpirationDate: Date | null;
  cannotChangePassword: boolean;
  changePasswordAtLogon: boolean;
  lastLogonDate: Date | null;
  /** Roaming profile (`ProfilePath`), redirected home folder (`HomeDirectory`/`HomeDrive`) — real LDAP `profilePath`/`homeDirectory`/`homeDrive` attributes, PRD AD roaming-profiles gap. */
  profilePath: string; homeDirectory: string; homeDrive: string;
}

/** A raw AD object of any class — `Get-ADObject`/`Set-ADObject`/`Restore-ADObject` (PRD AD Recycle Bin). See `AdGenericObject` in `AdTypes.ts` for the rationale of exposing raw attributes rather than a fixed shape. */
export interface AdGenericObjectInfo {
  dn: string; name: string; objectClass: string; isDeleted: boolean;
  lastKnownParent?: string; whenChanged?: string; attributes: Record<string, string[]>;
}
export interface AdSecurityHeader { readonly owner: string; readonly isProtected: boolean }

export interface AdMemberLink { dn: string; ttlSeconds?: number }

export interface AddGroupMemberOptions {
  permissiveModify?: boolean;
  ttlSeconds?: number;
  partition?: string;
}

export interface AdOptionalFeatureInfo { name: string; enabledScopes: string[] }

export interface AdAccessRuleInfo {
  identitySam: string;
  rights: string;
  accessControlType: 'Allow' | 'Deny';
  objectType: string;
  inheritanceType: string;
  inheritedObjectType: string;
}
export interface AdGroupInfo {
  sam: string; dn: string; name: string; sid: string;
  scope: 'DomainLocal' | 'Global' | 'Universal'; category: 'Security' | 'Distribution';
  properties: Record<string, string>; members: string[];
}
export interface AdComputerInfo {
  sid?: string; guid?: string; creatorSid?: string;
  lastLogonDate?: Date | null;
  name: string; dn: string; enabled: boolean; servicePrincipalNames: string[];
  sam?: string;
  /** The site this DC is (explicitly or IP-derived) assigned to — undefined for a plain (non-DC) computer object. */
  site?: string | null;
  /** This DC's resolved IPv4 address — undefined for a plain (non-DC) computer object. */
  ipv4Address?: string | null;
}
export interface AdOrgUnitInfo {
  name: string; dn: string; gpLinks: string[];
  properties: Record<string, string>;
  protectedFromAccidentalDeletion: boolean;
}
export interface AdOpResult { ok: boolean; message: string }
export interface AdSubnetInfo { cidr: string; dn: string; site: string; description: string }
export type AdSiteLinkTransport = 'IP' | 'SMTP';
export interface AdSiteLinkInfo {
  name: string; dn: string; sitesIncluded: string[]; cost: number;
  replicationFrequencyInMinutes: number; interSiteTransportProtocol: AdSiteLinkTransport; description: string;
}
export interface AdUpToDatenessVectorRowInfo { server: string; usnFilter: number; lastReplicationSuccess: string }

export interface IAdProvider {
  withDirectory<T>(cmdletName: string, target: DirectoryTarget, work: () => T): T;
  readonly servedRemotely: boolean;
  /** `Install-ADDSForest` — promotes this server to a new forest's first DC. Fails if already promoted. */
  installForest(domainName: string, netbiosName: string | undefined, safeModeAdminPassword: string, opts?: AddsForestOptions): AdOpResult;
  /** Whether this server has already been promoted (`Install-ADDSForest` succeeded). */
  isForestInstalled(): boolean;
  /** `Install-ADDSDomainController` (PRD-Windows-Server-Advanced.md §5 P5) — promotes this server as an additional DC of a domain that already exists at `sourceDcAddress`, via a real initial replication sync. */
  installDomainController(
    domainName: string, netbiosName: string | undefined, sourceDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts?: { installDns?: boolean; siteName?: string; globalCatalog?: boolean },
  ): AdOpResult;
  /** `Get-ADDomainController` — every domain controller this DC currently knows about (itself, plus any replicated in). */
  listDomainControllers(): AdDomainControllerInfo[];
  answeringDomainController(): string;
  replicationLinksOf(targets: readonly string[], scope: AdReplicationScope, direction: 'inbound' | 'outbound'): AdReplicationReport[];
  /** `Remove-ADDomainController` — AD metadata cleanup for a DC that will never come back online (the `ntdsutil metadata cleanup` equivalent). */
  removeDomainController(name: string): AdOpResult;

  newUser(sam: string, opts: { password: string; fullName?: string; path?: string; enabled?: boolean; department?: string; title?: string; emailAddress?: string; passwordNeverExpires?: boolean } & UserWriteOptions): AdOpResult;
  getUser(identity: string): AdUserInfo | null;
  listUsers(): AdUserInfo[];
  setUser(identity: string, opts: { enabled?: boolean; fullName?: string; password?: string; department?: string; title?: string; addSpns?: string[]; removeSpns?: string[]; profilePath?: string; homeDirectory?: string; homeDrive?: string; samAccountName?: string } & UserStateChanges): AdOpResult;
  /** `Unlock-ADAccount -Identity <user>` — clears the lockout and the bad-password counter. */
  unlockAccount(identity: string): AdOpResult;
  setAccountExpiration(cmdletName: string, identity: string, accountExpires: string): AdOpResult;
  /** `Set-ADAccountControl -Identity <user> [-Enabled ...]` — flips userAccountControl bits (parameter names as in `ACCOUNT_CONTROL_FLAGS`), keeping every other bit. */
  setAccountControl(identity: string, change: { flags: Record<string, boolean>; cannotChangePassword?: boolean }): AdOpResult;
  removeUser(identity: string): AdOpResult;
  /** Every user/computer object carrying at least one SPN — for cross-object duplicate-SPN detection (`Get-ADObject -Filter {ServicePrincipalName -like "*"}`). */
  listObjectsWithSpns(): Array<{ name: string; servicePrincipalNames: string[] }>;
  /** `Search-ADAccount -LockedOut`. */
  listLockedOutUsers(): Array<{ sam: string; name: string; badPwdCount: number }>;
  lockoutState(identity: string): AccountLockoutState;

  newGroup(sam: string, scope: AdGroupInfo['scope'], path?: string, category?: AdGroupInfo['category'], opts?: GroupWriteOptions): AdOpResult;
  setGroup(identity: string, attributes: Record<string, string>): AdOpResult;
  getGroup(identity: string): AdGroupInfo | null;
  listGroups(): AdGroupInfo[];
  addGroupMember(groupIdentity: string, members: string[], opts?: AddGroupMemberOptions): AdOpResult;
  groupMemberLinks(groupIdentity: string): AdMemberLink[];
  removeGroupMember(groupIdentity: string, members: string[], opts?: AddGroupMemberOptions): AdOpResult;
  /** `Get-ADGroupMember` — direct members only (users, computers, nested groups, or a cross-domain `foreignSecurityPrincipal` — the AGDLP model relies on nesting Global groups inside Domain Local ones), each with enough shape to tell members apart by kind. */
  getGroupMembers(groupIdentity: string): Array<{ sam: string; dn: string; guid: string; sid: string; objectClass: 'user' | 'computer' | 'group' | 'foreignSecurityPrincipal' }>;
  removeGroup(identity: string): AdOpResult;

  // ── AD Recycle Bin (PRD-Windows-Server-Advanced.md — optional features) ──
  /** `(Get-ADRootDSE).configurationNamingContext`. */
  getConfigurationNamingContext(): string;
  /** `Get-ADOptionalFeature -Filter {Name -eq "Recycle Bin Feature"}` — null for any name other than the one optional feature this simulator models. */
  getOptionalFeature(name: string): AdOptionalFeatureInfo | null;
  /** `Enable-ADOptionalFeature -Identity "Recycle Bin Feature" -Scope ForestOrConfigurationSet`. */
  enableOptionalFeature(name: string, scopeDn: string): AdOpResult;
  /** `Get-ADObject -Identity <dn> [-IncludeDeletedObjects]` — any object class, raw attributes. */
  getGenericObject(dn: string, includeDeleted: boolean): AdGenericObjectInfo | null;
  /** `Get-ADObject -Filter {...} [-SearchBase <dn>] [-IncludeDeletedObjects]`. */
  listGenericObjects(opts: { includeDeleted: boolean; searchBaseDn?: string }): AdGenericObjectInfo[];
  newGenericObject(name: string, objectClass: string, containerDn: string, attributes: Record<string, string>): AdOpResult;
  /** `Set-ADObject -Identity <dn> -Replace @{attr = value}`. */
  setGenericObject(dn: string, replace: Record<string, string>): AdOpResult;
  restoreObject(identity: string, targetPathDn?: string, newName?: string): AdOpResult;
  removeObject(identity: string, opts: { recursive: boolean; includeDeleted: boolean }): AdOpResult;

  getComputer(identity: string): AdComputerInfo | null;
  listComputers(): AdComputerInfo[];
  /** `Set-ADComputer -Identity <name> -AllowedToDelegateTo <svc1,svc2,...>` (PRD-Windows-Server-Advanced.md §5 P10) — the `msDS-AllowedToDelegateTo` list S4U2Proxy checks. */
  setComputerAllowedToDelegateTo(identity: string, targetServiceNames: string[]): AdOpResult;
  setComputerSamAccountName(identity: string, newSam: string): AdOpResult;

  /** `Move-ADObject -Identity <dn|sam> -TargetPath <ou dn>` — LDAP ModifyDN with a new superior, keeping the object's RDN. */
  moveObject(identity: string, targetPath: string): AdOpResult;
  /** `Get-ADPrincipalGroupMembership -Identity <principal>` — the groups this principal is a direct member of (its primary group included). null when the principal is not found. */
  getPrincipalGroups(identity: string): AdGroupInfo[] | null;

  newOrganizationalUnit(name: string, path?: string, opts?: OrgUnitWriteOptions): AdOpResult;
  setOrganizationalUnit(identity: string, attributes: Record<string, string>, protectedFlag?: boolean): AdOpResult;
  removeOrganizationalUnit(identity: string, recursive?: boolean): AdOpResult;
  getOrganizationalUnit(identity: string): AdOrgUnitInfo | null;
  listOrganizationalUnits(): AdOrgUnitInfo[];

  /** `New-ADReplicationSite -Name <name> [-Description <text>]` (PRD-Windows-Server-Advanced.md §5 P6). */
  newReplicationSite(name: string, description?: string): AdOpResult;
  /** `Set-ADReplicationSite -Identity <old> -Name <new>`. */
  renameReplicationSite(identity: string, newName: string): AdOpResult;
  /** `Get-ADReplicationSite` (no `-Identity`: every site this DC knows about). */
  listReplicationSites(): AdSiteInfo[];
  /** `New-ADReplicationSubnet -Name <cidr> -Site <site> [-Description <text>]`. */
  newReplicationSubnet(cidr: string, siteName: string, description?: string): AdOpResult;
  /** `Get-ADReplicationSubnet -Filter *`. */
  listReplicationSubnets(): AdSubnetInfo[];

  /** `New-ADReplicationSiteLink -Name <name> -SitesIncluded <sites> [-Cost <n>] [-ReplicationFrequencyInMinutes <n>] [-InterSiteTransportProtocol IP|SMTP] [-Description <text>]` — bookkeeping only, no scheduling/cost enforcement (PRD-Repadmin.md §0.2, same "no KCC" boundary as `/kcc`/`/istg`). */
  newReplicationSiteLink(
    name: string, sitesIncluded: string[],
    opts?: { cost?: number; replicationFrequencyInMinutes?: number; transport?: AdSiteLinkTransport; description?: string },
  ): AdOpResult;
  /** `Get-ADReplicationSiteLink -Filter *`. */
  listReplicationSiteLinks(): AdSiteLinkInfo[];
  /** `Get-ADReplicationSiteLink -Identity <name>`. */
  getReplicationSiteLink(name: string): AdSiteLinkInfo | null;
  /** `Set-ADReplicationSiteLink -Identity <name> [-Cost <n>] [-ReplicationFrequencyInMinutes <n>] [-SitesIncluded <sites>] [-Description <text>]`. */
  setReplicationSiteLink(
    name: string, patch: { cost?: number; replicationFrequencyInMinutes?: number; sitesIncluded?: string[]; description?: string },
  ): AdOpResult;

  /** `Move-ADDirectoryServer -Identity <dc> -Site <site>` — explicit admin override of a DC's site membership. */
  moveDirectoryServer(identity: string, siteName: string): AdOpResult;
  /** `Get-ADReplicationUpToDatenessVectorTable -Target <dc>` — this DC's own view of how caught-up it is with each partner it has ever successfully pulled from. */
  listUpToDatenessVector(): AdUpToDatenessVectorRowInfo[];

  /** `New-ADAttribute` (PRD-Windows-Server-Advanced.md §5 P7, RFC 4512 §4). */
  newAttribute(schema: AdAttributeSchemaInfo): AdOpResult;
  /** `New-ADObjectClass`. */
  newObjectClass(schema: AdObjectClassSchemaInfo): AdOpResult;

  /** `New-ADDomain -NewDomainName ... -ParentDomainName ...` (PRD-Windows-Server-Advanced.md §5 P8) — a new child domain of the forest reached via `parentDcAddress`. */
  newDomain(
    newDomainDnsName: string, netbiosName: string | undefined, parentDomainName: string, parentDcAddress: string,
    credentialUser: string, credentialPassword: string, safeModeAdminPassword: string,
    opts?: { installDns?: boolean },
  ): AdOpResult;
  /** `Get-ADForest` — null if this server isn't a DC. */
  getForest(): AdForestInfo;
  /** `Get-ADDomain` — null if this server isn't a DC. */
  getDomain(): AdDomainInfo;
  /** `Move-ADDirectoryServerOperationMasterRole -Identity <dc> -OperationMasterRole <roles> [-Force]`. */
  moveOperationMasterRole(targetHostname: string, roles: string[], force: boolean, target: DirectoryTarget): AdOpResult;

  /** `New-ADTrust`/`netdom trust` (PRD-Windows-Server-Advanced.md §5 P9) — a simple trust with the domain reached at `remoteDcAddress`. */
  newTrust(
    remoteRealm: string, remoteDcAddress: string, direction: AdTrustInfo['direction'], transitive: boolean,
    credentialUser: string, credentialPassword: string,
  ): AdOpResult;
  /** `Get-ADTrust -Identity <remoteRealm>` — null if no such trust exists (or this server isn't a DC). */
  getTrust(remoteRealm: string): AdTrustInfo | null;
  /** `Get-ADTrust` with no `-Identity`: every trust this DC knows about. */
  listTrusts(): AdTrustInfo[];

  /** `Get-ADReplicationConnection -Filter *` — this DC's connection objects to its replication partners (auto-generated only; no manual/KCC-computed topology modeled). */
  listReplicationConnections(): AdReplicationConnectionInfo[];
  /** `Get-ADReplicationFailure -Scope Forest` — every replication partner this DC currently has a persistent failure with (empty in a healthy lab). */

  getAcl(dn: string): AdAccessRuleInfo[] | null;
  describeSecurity(dn: string): AdSecurityHeader | null;
  setAcl(dn: string, rules: AdAccessRuleInfo[], owner?: string): AdOpResult;

  /** `Get-ADDefaultDomainPasswordPolicy`. */
  getDefaultDomainPasswordPolicy(): AdPasswordPolicyInfo;
  /** `Set-ADDefaultDomainPasswordPolicy` — only the given fields change. */
  setDefaultDomainPasswordPolicy(patch: Partial<AdPasswordPolicyInfo>): AdOpResult;
  /** `New-ADFineGrainedPasswordPolicy`. */
  newFineGrainedPasswordPolicy(name: string, precedence: number, settings: Partial<AdPasswordPolicyInfo>, description?: string): AdOpResult;
  /** `Get-ADFineGrainedPasswordPolicy -Identity <name>`. */
  getFineGrainedPasswordPolicy(name: string): AdFineGrainedPasswordPolicyInfo | null;
  /** `Get-ADFineGrainedPasswordPolicy -Filter *`: every PSO in the domain. */
  listFineGrainedPasswordPolicies(): AdFineGrainedPasswordPolicyInfo[];
  /** `Add-ADFineGrainedPasswordPolicySubject` — subjects may be user or group SAM names. */
  addFineGrainedPasswordPolicySubject(name: string, subjects: string[]): AdOpResult;
  /** `Get-ADFineGrainedPasswordPolicySubject -Identity <name>`. */
  listFineGrainedPasswordPolicySubjects(name: string): string[];
  /** `Get-ADUserResultantPasswordPolicy` — null when no PSO applies (Default Domain Policy governs implicitly). */
  getResultantPasswordPolicy(userIdentity: string): AdFineGrainedPasswordPolicyInfo | null;

  // ── Managed Service Accounts (gMSA/sMSA) ────────────────────────────────
  /** `Add-KdsRootKey` — the real prerequisite `New-ADServiceAccount` (for a gMSA) refuses without. */
  addKdsRootKey(): AdKdsRootKeyInfo;
  /** `Get-KdsRootKey` — null before `Add-KdsRootKey` has ever run. */
  getKdsRootKey(): AdKdsRootKeyInfo | null;
  /** `New-ADServiceAccount` — a gMSA (`principalsAllowed` set) or an sMSA (`restrictToSingleComputer`). */
  newServiceAccount(name: string, opts: {
    dnsHostName: string; description?: string; path?: string;
    principalsAllowed?: string[]; managedPasswordIntervalDays?: number; restrictToSingleComputer?: boolean;
  }): AdOpResult;
  getServiceAccount(identity: string): AdServiceAccountInfo | null;
  /** `Set-ADServiceAccount -ServicePrincipalNames @{ Add = @(...) }`. */
  addServiceAccountSpns(identity: string, addSpns: string[]): AdOpResult;
  /** `Add-ADComputerServiceAccount -Identity <computer> -ServiceAccount <sMSA>`. */
  addComputerServiceAccount(computerIdentity: string, serviceAccountIdentity: string): AdOpResult;
}

export interface AdKdsRootKeyInfo { keyId: string; effectiveTime: string }
export interface AdServiceAccountInfo {
  sam: string; dn: string; dnsHostName: string; description: string; isGroupManaged: boolean;
  principalsAllowed: string[]; managedPasswordIntervalDays: number; hostComputerDn: string;
  servicePrincipalNames: string[]; passwordLastSet: Date | null;
}

export interface AdPasswordPolicyInfo {
  minPasswordLength: number;
  passwordHistoryCount: number;
  maxPasswordAgeDays: number;
  minPasswordAgeDays: number;
  lockoutThreshold: number;
  lockoutDurationMinutes: number;
  lockoutObservationWindowMinutes: number;
  complexityEnabled: boolean;
  reversibleEncryptionEnabled: boolean;
}

export interface AdFineGrainedPasswordPolicyInfo extends AdPasswordPolicyInfo {
  name: string;
  precedence: number;
  description: string;
}

export interface AdReplicationConnectionInfo {
  name: string;
  autoGenerated: boolean;
  replicateFromDirectoryServer: string;
  interSiteTransportProtocol: string;
}

export type AdReplicationScope = 'server' | 'site' | 'domain' | 'forest';

export interface AdReplicationLinkInfo {
  readonly server: string;
  readonly partitions: readonly string[];
  readonly partner: string;
  readonly partnerAddress: string;
  readonly partnerGuid: string | null;
  readonly partnerInvocationId: string | null;
  readonly lastAttemptMs: number;
  readonly lastResult: number;
  readonly lastSuccessMs: number | null;
  readonly firstFailureMs: number | null;
  readonly consecutiveFailures: number;
  readonly lastChangeUsn: number;
}

export interface AdReplicationReport {
  readonly target: string;
  readonly links: readonly AdReplicationLinkInfo[] | null;
}

export interface AdDomainControllerInfo extends AdComputerInfo {
  readonly domain: string;
  readonly forest: string;
  readonly hostName: string;
  readonly defaultPartition: string;
  readonly invocationId: string | null;
  readonly isGlobalCatalog: boolean;
  readonly ntdsSettingsObjectDn: string;
  readonly serverObjectDn: string;
  readonly serverObjectGuid: string | null;
  readonly operatingSystem: string | null;
  readonly operatingSystemVersion: string | null;
  readonly operationMasterRoles: readonly string[];
  readonly partitions: readonly string[];
}

export interface AdForestInfo {
  functionalLevel: string;
  domains: { dnsName: string; netbiosName: string; parentDnsName?: string }[];
  schemaMaster: string;
  domainNamingMaster: string;
}

export interface AdDomainInfo {
  dnsRoot: string;
  netBiosName: string;
  domainMode: string;
  infrastructureMaster: string;
  pdcEmulator: string;
  ridMaster: string;
}

export interface AdTrustInfo {
  remoteRealm: string;
  direction: 'Inbound' | 'Outbound' | 'Bidirectional';
  transitive: boolean;
}

export interface AdSiteInfo { name: string; dn: string }
export interface AdAttributeSchemaInfo { ldapDisplayName: string; attributeSyntax: string; isSingleValued: boolean }
export interface AdObjectClassSchemaInfo {
  ldapDisplayName: string; objectClassCategory: 'structural' | 'auxiliary' | 'abstract';
  mustContain: string[]; mayContain: string[]; subClassOf?: string;
}

export interface DomainMembershipInfo { dnsName: string; netbiosName: string; dcAddress: string; machineSecret: string }

export interface IComputerProvider {
  /**
   * `Add-Computer -DomainName` — real LDAP `AddRequest` join dialogue
   * against the DC (PRD-Windows-Server.md §5 P6), not a direct method
   * call into the DC's directory. `server` is an explicit DC hostname/IP
   * fallback — there is no DNS SRV `_ldap._tcp.dc._msdcs` discovery yet
   * (depends on the DNS Server role, P7); when omitted, the domain name
   * itself is resolved as a hostname.
   */
  join(domainName: string, credential: { username: string; password: string }, server?: string, opts?: { ouPath?: string; newName?: string }): AdOpResult;
  /** This machine's domain-join state, or null while in a workgroup. */
  getDomainInfo(): DomainMembershipInfo | null;
  domainRole(): number;
  domainDnsName(): string | null;
  /** `Get-ADDomainController -Discover` from a domain-joined machine that isn't itself a DC — a real CLDAP-style dial to the known DC address to learn its actual computer name (`DcHostnameDiscovery`), same mechanism `Add-Computer` already uses during join. `null` while in a workgroup, or if the DC can't be reached. */
  discoverDomainController(): { hostName: string } | null;
  /** `Test-ComputerSecureChannel` — a real LDAP bind to the DC as this machine's own computer account (`<name>$` / the cached machine secret), the same "does the DC still agree with my machine password" check NetLogon's secure channel verifies. `false` while in a workgroup or if the DC can't be reached. */
  testSecureChannel(): boolean;
  /** `Install-ADServiceAccount -Identity <gMSA|sMSA>` — a real LDAP search against the DC to verify this machine is authorized (`principalsAllowed` for a gMSA, or the sMSA's exclusive linked host) before caching the account locally as "installed", the same authorization gate real Windows enforces before letting a service run as the account. */
  installServiceAccount(identity: string): AdOpResult;
  /** `Test-ADServiceAccount -Identity <gMSA|sMSA>` — true only if `Install-ADServiceAccount` already succeeded on this machine. */
  testServiceAccount(identity: string): boolean;
  /**
   * `Remove-Computer`/`netdom remove` (docs/PRD-Netdom.md §2.1 P4) —
   * deletes this machine's computer account on the DC via a real LDAP
   * `DelRequest` and returns the machine to a workgroup. Real AD
   * deletes the object outright rather than disabling it.
   */
  remove(credential: { username: string; password: string }): AdOpResult;
  /**
   * `Rename-Computer`/`netdom renamecomputer` (docs/PRD-Netdom.md §2.1
   * P5) — renames this machine locally and, if domain-joined, its AD
   * computer object too (real LDAP `ModifyDNRequest`+`ModifyRequest`).
   * `credential` is required when domain-joined, optional in a workgroup.
   */
  rename(newName: string, credential?: { username: string; password: string }): AdOpResult;
}

// ── Group Policy (PRD-Windows-Server.md §5 P10) ─────────────────────────────

export interface GpoInfo {
  id: string; name: string; description: string; links: string[];
  createdAt: string; modifiedAt: string; versions: { user: number; computer: number };
  domainName: string; netbiosName: string; flags: number; wmiFilter: string;
}

export interface GpLinkOptions { linkEnabled?: boolean; enforced?: boolean; order?: number }

export interface GpRegistryValueInfo { key: string; valueName: string; type: string; value: string }

export interface IBitLockerProvider {
  readonly computerName: string;
  available(): boolean;
  elevated(): boolean;
  volumes(): BitLockerVolumes;
}

export interface ILapsProvider {
  processPolicy(forceRotation: boolean): string;
  missingSchemaAttributes(): LapsOutcome<string[]>;
  addSchemaAttribute(name: string): void;
  grant(kind: LapsGrant, identity: string, principals: readonly string[], cmdlet: string): LapsOutcome<LapsTarget>;
  extendedRightHolders(identity: string): LapsOutcome<{ dn: string; holders: string[] }>;
  expire(identity: string, when: Date): LapsOutcome<string>;
  readPassword(identity: string, opts: { includeHistory: boolean; credential?: { username: string; password: string } }): LapsOutcome<LapsPasswordView[]>;
}

export interface IGpoProvider {
  applyPolicy(scope: 'both' | 'computer' | 'user'): { ok: boolean; message: string };
  waitMinutes(minutes: number): void;
  refreshDelayMinutes(maxMinutes: number): number;
  newGpo(name: string, description?: string): AdOpResult;
  setGpoFlags(name: string, flags: number): AdOpResult;
  setGpoWmiFilter(name: string, filterName: string): AdOpResult;
  gpoPermissions(name: string): GpoPermissionInfo[] | null;
  setGpoPermission(name: string, trustee: { name: string; type: string }, level: GpoPermissionLevel, replace: boolean): AdOpResult;
  /** `Remove-GPO` — the GPO and every link to it in the domain. */
  removeGpo(name: string, keepLinks?: boolean): AdOpResult;
  /** `Rename-GPO -Name <old> -TargetName <new>`. */
  renameGpo(name: string, newName: string): AdOpResult;
  /** `Remove-GPLink -Name <gpo> -Target <container>`. */
  removeGpLink(gpoName: string, targetDn: string): AdOpResult;
  /** `Get-GPRegistryValue` — null when the GPO does not exist; every value under `key` when `valueName` is empty. */
  getGpRegistryValues(gpoName: string, key: string, valueName: string): GpRegistryValueInfo[] | null;
  /** `Remove-GPRegistryValue` — one value, or every value under `key` when `valueName` is empty. */
  removeGpRegistryValue(gpoName: string, key: string, valueName: string): AdOpResult;
  getGpo(name: string): GpoInfo | null;
  listGpos(): GpoInfo[];
  /** `New-GPLink -Target` accepts a distinguished name (domain root or an OU's DN, e.g. from `Get-ADOrganizationalUnit`). */
  newGPLink(gpoName: string, targetDn: string, opts?: GpLinkOptions): AdOpResult;
  /** `Set-GPLink` — updates `-LinkEnabled`/`-Enforced`/`-Order` on an existing link. */
  setGpLink(gpoName: string, targetDn: string, opts: GpLinkOptions): AdOpResult;
  /** `Set-GPRegistryValue` — records/updates a registry-based policy setting on a GPO. */
  setGpRegistryValue(gpoName: string, key: string, valueName: string, type: string, value: string): AdOpResult;
  getDomainDn(): string;
  getDomainName(): string;
  setGpInheritance(targetDn: string, blocked: boolean): AdOpResult;
  getGpInheritance(targetDn: string): GpInheritanceInfo | null;
}

// ── Web Server / IIS role (PRD-Windows-Server.md §5 P11) ────────────────────

export interface IisOpResult { ok: boolean; message: string }
export type { WebsiteInfo };

export type AppPoolIdentityType = 'ApplicationPoolIdentity' | 'NetworkService' | 'LocalService' | 'LocalSystem';
export interface AppPoolInfo {
  name: string; state: 'Started' | 'Stopped'; managedRuntimeVersion: string; identityType: AppPoolIdentityType;
  periodicRestartMinutes: number; workerProcessCount: number; recycleCount: number;
}
export interface NewAppPoolOptions {
  managedRuntimeVersion?: string; identityType?: AppPoolIdentityType;
  periodicRestartMinutes?: number; workerProcessCount?: number;
}
export interface WebModuleInfo { name: string; type: string }

export interface IIisProvider {
  newWebsite(name: string, physicalPath: string, port: number, applicationPool?: string, binding?: IisBinding): IisOpResult;
  removeWebsite(name: string): IisOpResult;
  getWebsite(name: string): WebsiteInfo | null;
  listWebsites(): WebsiteInfo[];
  startWebsite(name: string): IisOpResult;
  stopWebsite(name: string): IisOpResult;
  newBinding(siteName: string, binding: IisBinding): IisOpResult;
  removeBinding(siteName: string, binding: IisBinding): void;
  assignCertificate(siteName: string, binding: IisBinding, thumbprint: string): IisOpResult;

  /** `New-WebAppPool`/`Get-IISAppPool` (PRD-Windows-Server-Advanced.md §5 P15) — process/isolation metadata only, no real .NET execution. */
  newAppPool(name: string, opts?: NewAppPoolOptions): IisOpResult;
  removeAppPool(name: string): IisOpResult;
  startAppPool(name: string): IisOpResult;
  stopAppPool(name: string): IisOpResult;
  recycleAppPool(name: string): IisOpResult;
  getAppPool(name: string): AppPoolInfo | null;
  listAppPools(): AppPoolInfo[];
  /** `Get-WebGlobalModule` — the static module registry already relevant to this role's own pipeline. */
  listGlobalModules(): WebModuleInfo[];
  setAuthentication(siteName: string, path: string, scheme: 'anonymous' | 'basic', enabled: boolean): IisOpResult;
  getAuthentication(siteName: string, path: string, scheme: 'anonymous' | 'basic'): boolean | null;
}

// ── Exchange Server (docs/PRD-Exchange.md §2.1 P1) ──────────────────────────

export interface ExchangeOpResult { ok: boolean; message: string }
export interface ExchangeServerInfo {
  readonly hostname: string;
  readonly roles: readonly string[];
  readonly organizationName: string;
  readonly installedAt: number;
}

export type MailFolderName = 'Inbox' | 'Sent Items' | 'Drafts' | 'Deleted Items' | 'Junk Email';
export interface MailboxOpResult { ok: boolean; message: string }
export interface MailboxInfo {
  readonly identity: string;
  readonly primarySmtpAddress: string;
  readonly proxyAddresses: readonly string[];
  readonly quotaBytes: number | null;
}
export interface MailboxStatisticsInfo {
  readonly identity: string;
  readonly totalItemSize: number;
  readonly itemCount: number;
  readonly folderItemCounts: Readonly<Record<MailFolderName, number>>;
}

export interface IExchangeProvider {
  installExchangeServer(organizationName: string, roles: readonly string[]): ExchangeOpResult;
  getExchangeServer(hostname?: string): ExchangeServerInfo | null;
  listExchangeServers(): ExchangeServerInfo[];

  enableMailbox(identity: string): MailboxOpResult;
  newMailbox(name: string, password: string): MailboxOpResult;
  getMailbox(identity: string): MailboxInfo | null;
  listMailboxes(): MailboxInfo[];
  setMailboxQuota(identity: string, quotaBytes: number | null): MailboxOpResult;
  getMailboxStatistics(identity: string): MailboxStatisticsInfo | null;
  disableMailbox(identity: string): MailboxOpResult;
  removeMailbox(identity: string): MailboxOpResult;

  newDistributionGroup(identity: string, type: 'Distribution' | 'Security'): ExchangeOpResult;
  setDistributionGroupPrimarySmtpAddress(identity: string, address: string): ExchangeOpResult;
  getDistributionGroup(identity: string): DistributionGroupInfo | null;
  listDistributionGroups(): DistributionGroupInfo[];
  addDistributionGroupMember(identity: string, member: string): ExchangeOpResult;
  getDistributionGroupMembers(identity: string): readonly string[] | null;

  getGlobalAddressList(): GalEntryInfo[];

  newReceiveConnector(def: ReceiveConnectorInfo): ExchangeOpResult;
  removeReceiveConnector(name: string): ExchangeOpResult;
  getReceiveConnector(name: string): ReceiveConnectorInfo | null;
  listReceiveConnectors(): ReceiveConnectorInfo[];
  newSendConnector(def: SendConnectorInfo): ExchangeOpResult;
  getSendConnector(name: string): SendConnectorInfo | null;
  listSendConnectors(): SendConnectorInfo[];

  newTransportRule(rule: TransportRuleInfo): ExchangeOpResult;
  getTransportRule(name: string): TransportRuleInfo | null;
  listTransportRules(): TransportRuleInfo[];

  getTransportService(): TransportServiceInfo;
  setTransportService(change: TransportServiceChange): ExchangeOpResult;
  getMessageTrackingLog(filter: MessageTrackingFilterInfo): MessageTrackingEntryInfo[];

  listQueues(): QueueInfo[];
  retryQueue(identity: string): ExchangeOpResult;
  suspendQueue(identity: string): ExchangeOpResult;
  resumeQueue(identity: string): ExchangeOpResult;

  addMailboxPermission(identity: string, user: string): ExchangeOpResult;
  addRecipientPermission(identity: string, trustee: string): ExchangeOpResult;
  getMailboxPermissionTrustees(identity: string): string[];
  getRecipientPermissionTrustees(identity: string): string[];

  newJournalRule(journalEmailAddress: string): ExchangeOpResult;
  getJournalRule(): TransportRuleInfo | null;

  newDatabaseAvailabilityGroup(name: string): ExchangeOpResult;
  addDatabaseAvailabilityGroupServer(dagName: string, server: string): ExchangeOpResult;
  addMailboxDatabaseCopy(dagName: string, database: string, server: string): ExchangeOpResult;
  updateMailboxDatabaseCopy(dagName: string, database: string, server: string): ExchangeOpResult;
  getMailboxDatabaseCopyStatus(dagName: string, database?: string): MailboxDatabaseCopyInfo[];

  testServiceHealth(): ServiceHealthCheckInfo[];
  testMailflow(fromIdentity: string, toIdentity: string): MailflowTestResultInfo;
}

export interface ServiceHealthCheckInfo {
  readonly serviceName: string;
  readonly status: 'Running' | 'Stopped';
  readonly expected: boolean;
}
export interface MailflowTestResultInfo {
  readonly success: boolean;
  readonly fromMailbox: string;
  readonly toMailbox: string;
  readonly latencyMs: number;
  readonly failureReason?: string;
}

export type DatabaseCopyStatus = 'Mounted' | 'Healthy' | 'FailedAndSuspended' | 'Resynchronizing';
export interface MailboxDatabaseCopyInfo {
  readonly database: string;
  readonly server: string;
  readonly status: DatabaseCopyStatus;
  readonly copyQueueLength: number;
  readonly lastSyncedAt: number;
}

export interface QueueInfo {
  readonly identity: string;
  readonly nextHopDomain: string;
  readonly messageCount: number;
  readonly status: 'Active' | 'Suspended';
}

export type TransportRuleConditionInfo = {
  readonly field: 'From' | 'To' | 'SubjectContains' | 'HasAttachment';
  readonly value?: string;
};
export type TransportRuleActionInfo =
  | { readonly kind: 'Reject'; readonly message: string }
  | { readonly kind: 'AppendDisclaimer'; readonly text: string }
  | { readonly kind: 'RedirectTo'; readonly address: string }
  | { readonly kind: 'BlindCopyTo'; readonly address: string };
export interface TransportRuleInfo {
  readonly name: string;
  readonly priority: number;
  readonly conditions: readonly TransportRuleConditionInfo[];
  readonly actions: readonly TransportRuleActionInfo[];
  readonly enabled: boolean;
}

export interface TransportServiceInfo {
  readonly name: string;
  readonly messageTrackingLogEnabled: boolean;
  readonly messageTrackingLogPath: string | null;
  readonly messageTrackingLogMaxFileSizeBytes: number;
  readonly messageTrackingLogMaxDirectorySizeBytes: number;
  readonly messageTrackingLogMaxAgeMs: number;
  readonly messageTrackingLogSubjectLoggingEnabled: boolean;
}
export interface TransportServiceChange {
  messageTrackingLogEnabled?: boolean;
  messageTrackingLogPath?: string | null;
  messageTrackingLogMaxFileSizeBytes?: number;
  messageTrackingLogMaxDirectorySizeBytes?: number;
  messageTrackingLogMaxAgeMs?: number;
  messageTrackingLogSubjectLoggingEnabled?: boolean;
}
export interface MessageTrackingFilterInfo {
  readonly start?: number;
  readonly end?: number;
  readonly eventId?: string;
  readonly internalMessageId?: string;
  readonly messageId?: string;
  readonly messageSubject?: string;
  readonly recipients?: readonly string[];
  readonly reference?: string;
  readonly sender?: string;
  readonly networkMessageId?: string;
  readonly source?: string;
  readonly transportTrafficType?: string;
}
export interface MessageTrackingEntryInfo {
  readonly timestamp: number;
  readonly clientIp: string;
  readonly clientHostname: string;
  readonly serverIp: string;
  readonly serverHostname: string;
  readonly sourceContext: string;
  readonly connectorId: string;
  readonly source: string;
  readonly eventId: string;
  readonly internalMessageId: string;
  readonly messageId: string;
  readonly networkMessageId: string;
  readonly recipients: readonly string[];
  readonly recipientStatus: readonly string[];
  readonly totalBytes: number;
  readonly relatedRecipientAddress: string;
  readonly reference: string;
  readonly messageSubject: string;
  readonly sender: string;
  readonly returnPath: string;
  readonly messageInfo: string;
  readonly directionality: string;
  readonly originalClientIp: string;
  readonly originalServerIp: string;
  readonly customData: string;
  readonly transportTrafficType: string;
}

export interface ReceiveConnectorInfo {
  readonly name: string;
  readonly bindings: readonly string[];
  readonly remoteIpRanges: readonly string[];
  readonly authMechanisms: readonly ('TLS' | 'BasicAuth' | 'ExchangeServer')[];
}

export interface SendConnectorInfo {
  readonly name: string;
  readonly addressSpaces: readonly string[];
  readonly smartHosts: readonly string[];
  readonly costMetric: number;
}

export interface GalEntryInfo {
  readonly displayName: string;
  readonly samAccountName: string;
  readonly primarySmtpAddress: string;
  readonly kind: 'Mailbox' | 'DistributionGroup' | 'SecurityMailEnabled';
}

export interface DistributionGroupInfo {
  readonly identity: string;
  readonly type: 'Distribution' | 'SecurityMailEnabled';
  readonly primarySmtpAddress: string;
}

// ── AD CS (Certificate Services) role (PRD-Windows-Server-Advanced.md §5 P13) ──

export interface AdcsOpResult { ok: boolean; message: string }
export interface CaTemplateInfo { name: string; displayName: string; eku: readonly string[]; validityDays: number }
export interface IssuedCertInfo {
  serialNumber: string; subject: string; issuer: string; notBefore: number; notAfter: number;
}
export interface StoredCertificateInfo extends IssuedCertInfo {
  readonly thumbprint: string;
  readonly hasPrivateKey: boolean;
  readonly enhancedKeyUsage?: readonly string[];
}
export interface CertificateRequestResultInfo extends AdcsOpResult {
  certificate?: IssuedCertInfo;
}

export interface CaInstallationInfo {
  readonly caCommonName: string;
  readonly nameSuffix: string;
  readonly caType: 'EnterpriseRootCa' | 'EnterpriseSubordinateCa' | 'StandaloneRootCa' | 'StandaloneSubordinateCa';
  readonly algorithm: 'rsa' | 'ecdsa';
  readonly keyLength: number;
}

export interface CaInstallationResultInfo extends AdcsOpResult { readonly request?: string }

export interface IAdcsProvider {
  installCA(installation: CaInstallationInfo): CaInstallationResultInfo;
  hostName(): string;
  /** `Get-CATemplate` — every certificate template this CA can issue against. */
  listTemplates(): CaTemplateInfo[];
  /** `Add-CATemplate -TemplateName <name>` — publishes a known template to this CA. */
  addTemplate(name: string): AdcsOpResult;
  /** `Get-Certificate -Template <name> -DnsName <subject>` — submits and retrieves a new certificate (this simulator's `certreq -submit` never leaves a request "Pending", so enrollment is synchronous). */
  getCertificate(templateName: string, subject: string, requestedEku?: string): CertificateRequestResultInfo;
}

// ── Personal certificate store (PRD-Windows-Server-Advanced.md §5 P14) ─────

export type PfxExportResult = { readonly content: string } | { readonly refused: 'no-key' | 'not-exportable' };
export type PfxImportResult = { readonly certificates: readonly StoredCertificateInfo[] } | { readonly refused: 'bad-password' | 'malformed' };

export interface IPkiProvider {
  disallowCertificate(text: string): StoredCertificateInfo | null;
  addIntermediateCertificate(text: string): StoredCertificateInfo | null;
  exportPfx(thumbprint: string, password: string, withChain: boolean): PfxExportResult;
  importPfx(content: string, password: string, exportable: boolean): PfxImportResult;
  newSelfSignedCertificate(dnsNames: readonly string[], extKeyUsage?: readonly string[]): StoredCertificateInfo;
  /** `Get-ChildItem Cert:\LocalMachine\My` — every certificate this device holds a private key for. */
  listCertificates(): StoredCertificateInfo[];
  /** `Import-Certificate -CertStoreLocation Cert:\LocalMachine\Root` — adds a trusted root authority from certificate text; null when the text holds no certificate. */
  trustRootCertificate(pem: string): StoredCertificateInfo | null;
  exportCertificate(thumbprint: string): string | null;
  readCertificate(text: string): StoredCertificateInfo | null;
  /** `Get-ChildItem Cert:\<location>` — the store names of a location, null for an unknown location. */
  certificateStores(location: string): readonly string[] | null;
  /** `Get-ChildItem Cert:\<location>\<store>` — the certificates of one store, null for an unknown store. */
  certificatesIn(location: string, store: string): readonly StoredCertificateInfo[] | null;
  /** `Remove-Item Cert:\<location>\<store>\<thumbprint>`. */
  removeCertificate(location: string, store: string, thumbprint: string): boolean;
}

// ── DFS Namespaces + DFSR (PRD-Windows-Server-Advanced.md §5 P16) ──────────

export interface DfsOpResult { ok: boolean; message: string }
export type DfsReferralPriorityClassInfo =
  | 'GlobalHigh' | 'SiteCostNormal' | 'GlobalLow' | 'SiteCostHigh' | 'SiteCostLow';
export interface DfsTargetInfo { serverAddress: string; shareName: string; referralPriorityClass: DfsReferralPriorityClassInfo }
export type DfsNamespaceTypeInfo = 'Standalone' | 'DomainV1' | 'DomainV2';
export interface DfsRootInfo { namespacePath: string; type: DfsNamespaceTypeInfo; description: string; targets: readonly DfsTargetInfo[] }
export interface DfsFolderInfo { namespacePath: string; folderName: string; description: string; targets: readonly DfsTargetInfo[] }
export interface DfsrSyncResultInfo { ok: boolean; error?: string; applied: number }
export interface DfsrGroupInfoView { readonly name: string; readonly description: string }
export interface DfsrMembershipInfoView {
  readonly computerName: string; readonly folderName: string;
  readonly contentPath: string; readonly primaryMember: boolean;
}

export interface IDfsProvider {
  /** `New-DfsnRoot -Path <namespacePath> [-Type Standalone|DomainV1|DomainV2] [-TargetPath <\\server\share>] [-Description <text>]`. */
  newDfsnRoot(namespacePath: string, options?: { type?: DfsNamespaceTypeInfo; description?: string; target?: DfsTargetInfo }): DfsOpResult;
  /** `Get-DfsnRoot -Path <namespacePath>`. */
  getDfsnRoot(namespacePath: string): DfsRootInfo | null;
  /** `New-DfsnFolder -Path <namespacePath\folderName> -TargetPath <\\server\share> [-Description <text>]`. */
  newDfsnFolder(namespacePath: string, folderName: string, target: DfsTargetInfo, description?: string): DfsOpResult;
  /** `New-DfsnFolderTarget` — adds another target to an existing folder. */
  addDfsnFolderTarget(namespacePath: string, folderName: string, target: DfsTargetInfo): DfsOpResult;
  /** `Set-DfsnFolderTarget -ReferralPriorityClass <class>`. */
  setDfsnFolderTargetPriority(namespacePath: string, folderName: string, serverAddress: string, priorityClass: DfsReferralPriorityClassInfo): DfsOpResult;
  /** `Get-DfsnFolder` — the folder's current targets (this simulator's referral resolution). */
  getDfsnFolder(namespacePath: string, folderName: string): DfsFolderInfo | null;
  /** `Get-DfsnFolder -Path <namespacePath>\*` — every folder under a namespace. */
  listDfsnFolders(namespacePath: string): DfsFolderInfo[];

  /** `New-DfsReplicationGroup -GroupName <name> -ContentPath <localPath>` — this server's own membership. */
  newDfsReplicationGroup(groupName: string, contentPath: string): DfsOpResult;
  /** `Sync-DfsReplicationGroup -GroupName <name> -PartnerServer <address>` — one manually-triggered DFSR pull cycle. */
  syncDfsReplicationGroup(groupName: string, partnerAddress: string): DfsrSyncResultInfo;
  /** `New-DfsReplicationGroup -GroupName <name> [-Description <text>]` — real signature (admin topology, no ContentPath). */
  registerDfsrAdminGroup(groupName: string, description: string): DfsOpResult;
  /** `Get-DfsReplicationGroup -GroupName <name>`. */
  getDfsrAdminGroup(groupName: string): DfsrGroupInfoView | null;
  /** `Add-DfsrMember -GroupName <name> -ComputerName <name[]>`. */
  addDfsrMembers(groupName: string, computerNames: string[]): DfsOpResult;
  /** `Get-DfsrMember -GroupName <name>`. */
  listDfsrMembers(groupName: string): string[];
  /** `New-DfsReplicatedFolder -GroupName <name> -FolderName <name>`. */
  newDfsReplicatedFolderAdmin(groupName: string, folderName: string): DfsOpResult;
  /** `Add-DfsrConnection -GroupName <name> -SourceComputerName <a> -DestinationComputerName <b>`. */
  addDfsrConnection(groupName: string, source: string, destination: string): DfsOpResult;
  /** `Set-DfsrMembership -GroupName <name> -FolderName <name> -ComputerName <name> -ContentPath <path> -PrimaryMember <bool>`. */
  setDfsrMembership(groupName: string, folderName: string, computerName: string, contentPath: string, primaryMember: boolean): DfsOpResult;
  /** `Get-DfsrMembership -GroupName <name> -FolderName <name>`. */
  listDfsrMemberships(groupName: string, folderName: string): DfsrMembershipInfoView[];
}

// ── RDP (PRD-Windows-Server-Advanced.md §5 P17) ─────────────────────────────

export interface RdpOpResult { ok: boolean; message: string }
export interface RdpSessionInfo {
  sessionId: number; userName: string | null; state: 'Connected' | 'Active' | 'Disconnected'; clientAddress: string;
}

export interface IRdpProvider {
  /** `Enable-RemoteDesktop`/`Disable-RemoteDesktop`. */
  enable(): RdpOpResult;
  disable(): RdpOpResult;
  /** `Get-RDUserSession`. */
  listSessions(): RdpSessionInfo[];
  /** `logoff`/`rwinsta` (PowerShell surface). */
  logoff(sessionId: number): RdpOpResult;
}

// ── Failover Clustering / WSFC (PRD-Windows-Server-Advanced.md §5 P18) ──────

export interface ClusterOpResult { ok: boolean; message: string }
export type ClusterNodeStateInfo = 'Up' | 'Down';
export interface ClusterNodeInfo { name: string; state: ClusterNodeStateInfo; lastHeartbeatAt: number }
export interface ClusterPeerInfo { name: string; ip: string }
export type ClusterResourceTypeInfo = 'FileServer';
export interface ClusterGroupInfo { name: string; ownerNode: string; resourceType: ClusterResourceTypeInfo }

export interface IClusterProvider {
  /** `New-Cluster -Name <clusterName> -Node <selfNodeName>,<peer1>,...` — run identically on every member server. */
  newCluster(clusterName: string, selfNodeName: string, peers: ClusterPeerInfo[]): ClusterOpResult;
  /** `Get-ClusterNode` — this node's own view of every member's liveness (via real UDP heartbeat). */
  getClusterNodes(): ClusterNodeInfo[];
  /** `Get-Cluster` quorum check — simple majority of live nodes, no witness disk/share. */
  hasClusterQuorum(): boolean;
  /** `Add-ClusterFileServerRole -Name <name> -Node <preferredOwner1,...>`. */
  addClusterFileServerRole(name: string, preferredOwners: string[]): ClusterOpResult;
  /** `Get-ClusterGroup`. */
  getClusterGroups(): ClusterGroupInfo[];
  /** `Move-ClusterGroup -Name <name> -Node <target>`. */
  moveClusterGroup(name: string, targetNode: string): ClusterOpResult;
}

// ── WSUS (PRD-Windows-Server-Advanced.md §5 P19) ────────────────────────────

export interface WsusOpResult { ok: boolean; message: string }

export interface WsusUpdateInfo {
  readonly id: string;
  readonly kbId: string;
  readonly title: string;
  readonly classification: string;
  readonly approved: 'NotApproved' | 'Install' | 'Uninstall' | 'Declined';
  readonly installedOrNotApplicablePercentage: number | null;
  readonly computersNeeding: number;
}

export interface WsusComputerInfo {
  readonly computer: string;
  readonly address: string;
  readonly operatingSystem: string;
  readonly group: string;
  readonly lastStatusMs: number;
}

export interface WsusProductInfo { readonly title: string; readonly id: string; readonly enabled: boolean }

export interface IWsusProvider {
  listProducts(): WsusProductInfo[];
  selectProduct(title: string, enabled: boolean): void;
  synchronise(): void;
  listCatalog(): WsusUpdateInfo[];
  listComputers(): WsusComputerInfo[];
  listGroups(): string[];
  createGroup(name: string): WsusOpResult;
  approveUpdate(kbId: string, targetGroup: string, action: 'Install' | 'Uninstall' | 'NotApproved'): WsusOpResult;
  declineUpdate(kbId: string): WsusOpResult;
  port(): number;
}

export interface OfferedUpdateInfo {
  readonly kbId: string;
  readonly title: string;
  readonly updateId: string;
  readonly categoryId: string;
  readonly classification: string;
  readonly releasedOn: string;
  readonly installed: boolean;
  readonly downloaded: boolean;
  readonly rebootRequired: boolean;
}

export interface UpdateOperationInfo { readonly succeeded: boolean; readonly hresult: string | null }

export interface IWindowsUpdateProvider {
  pointAtServer(server: string, targetGroup?: string): void;
  search(criteria: string): OfferedUpdateInfo[];
  download(kbId: string): UpdateOperationInfo;
  install(kbId: string): UpdateOperationInfo;
  isDownloaded(kbId: string): boolean;
  rebootRequired(): boolean;
}

export interface IPowerProvider {
  request(kind: 'restart' | 'power off'): string | null;
}

// ── Print and Document Services (PRD-Windows-Server-Advanced.md §5 P20) ────

export interface PrintOpResult { ok: boolean; message: string }
export type PrintJobStatusInfo = 'Spooling' | 'Printing' | 'Completed' | 'Error';
export interface PrintJobInfo {
  id: number; document: string; owner: string; submittedAt: number; size: number; status: PrintJobStatusInfo;
}

export interface PrinterInfo {
  name: string; driverName: string; portName: string; shareName: string; jobCount: number;
}

export interface IPrintProvider {
  listPrinters(): PrinterInfo[] | 'spooler-stopped';
  /** `Add-Printer -ShareName <name>` — exposes a new shared queue, reachable by remote hosts via LPD (RFC 1179, TCP/515). */
  addPrinter(shareName: string): PrintOpResult;
  /** `Get-PrintJob -PrinterName <shareName>`. */
  getPrintJobs(shareName: string): PrintJobInfo[];
  /** `Remove-PrintJob -PrinterName <shareName> -ID <jobId>`. */
  removePrintJob(shareName: string, jobId: number): PrintOpResult;
}

// ── Activation/licensing (PRD-Windows-Server-Advanced.md §5 P21) ───────────
// Unconditional (no RoleManager gate): every Windows SKU has a licensing
// state; mutated via `slmgr /ipk`/`/ato` (cmd.exe, not PowerShell), read
// back here for `Get-CimInstance SoftwareLicensingProduct`.

export type LicenseStateInfo = 'Unlicensed' | 'Licensed' | 'OutOfBoxGrace' | 'Notification';

export interface ILicensingProvider {
  getProductName(): string;
  getState(): LicenseStateInfo;
  getProductKey(): string | null;
}

// ── DNS Server role (PRD-Windows-Server.md §5 P7) ───────────────────────────

import type { DnsCacheSettings, DnsEdnsSettings, DnsGlobalNames, GlobalQueryBlock } from '@/network/devices/windows/server/dns/DnsServerParameters';
import type { DnsServerSettingEntry, DnsServerSettingValue } from '@/network/devices/windows/server/dns/DnsServerSettings';
import type { DnsDiagnosticsChanges, DnsDiagnosticsEntry } from '@/network/devices/windows/server/dns/DnsServerDiagnostics';
import type { ServerStatisticsSnapshot } from '@/network/devices/windows/server/dns/DnsServerStatistics';
import type { ClientSubnetAction, ClientSubnetView } from '@/network/devices/windows/server/dns/DnsClientSubnets';
import type { ResponseRateLimitingChanges, ResponseRateLimitingSettings } from '@/network/devices/windows/server/dns/DnsResponseRateLimiting';
import type { NewPolicy, PolicyChanges, PolicyView } from '@/network/devices/windows/server/dns/DnsPolicies';
import type { DnsPolicyListResult, DnsZoneScopeListResult } from '@/network/devices/windows/server/dns/WindowsDnsServerRole';
import type { RecursionScopeChanges, RecursionScopeView } from '@/network/devices/windows/server/dns/DnsRecursionScopes';
import type {
  DnsOpResult, DnsZoneInfo, DnsRecordInfo, DnsRecordSpec, DnsForwarderInfo, DnsDynamicUpdateMode,
  DnsPrimaryZoneOptions, DnsPrimaryZoneChanges, DnsTransferPolicy, DnsRootHintInfo, DnsNotifyPolicy, DnsRecordOptions, DnsZoneAgingInfo, DnsScavengingInfo,
  DnsZoneStatisticsResult,
} from '@/network/devices/windows/server/dns/WindowsDnsServerRole';
export type {
  DnsOpResult, DnsZoneInfo, DnsRecordInfo, DnsRecordSpec, DnsForwarderInfo, DnsDynamicUpdateMode,
  DnsPrimaryZoneOptions, DnsPrimaryZoneChanges, DnsTransferPolicy, DnsRootHintInfo, DnsNotifyPolicy, DnsRecordOptions, DnsZoneAgingInfo, DnsScavengingInfo,
  DnsZoneStatisticsResult,
} from '@/network/devices/windows/server/dns/WindowsDnsServerRole';

export interface DnsCacheEntryInfo { name: string; type: string; ttl: number; data: string }
export type { DnsCacheSettings, DnsEdnsSettings, DnsGlobalNames, GlobalQueryBlock } from '@/network/devices/windows/server/dns/DnsServerParameters';
export type { DnsServerSettingEntry, DnsServerSettingValue } from '@/network/devices/windows/server/dns/DnsServerSettings';
export type { DnsDiagnosticsChanges, DnsDiagnosticsEntry, DnsDiagnosticsValue } from '@/network/devices/windows/server/dns/DnsServerDiagnostics';
export type { ServerStatisticsSnapshot, ZoneStatisticsSnapshot, StatisticsTimes } from '@/network/devices/windows/server/dns/DnsServerStatistics';
export type { ClientSubnetAction, ClientSubnetView } from '@/network/devices/windows/server/dns/DnsClientSubnets';
export type { ResponseRateLimitingChanges, ResponseRateLimitingMode, ResponseRateLimitingSettings } from '@/network/devices/windows/server/dns/DnsResponseRateLimiting';
export type { NewPolicy, PolicyAction, PolicyChanges, PolicyContentEntry, PolicyCriteriaText, PolicyCriterionType, PolicyKind, PolicyView } from '@/network/devices/windows/server/dns/DnsPolicies';
export type { PolicyCondition } from '@/network/devices/windows/server/dns/DnsPolicyCriteria';
export type { DnsPolicyListResult } from '@/network/devices/windows/server/dns/WindowsDnsServerRole';
export type { RecursionScopeChanges, RecursionScopeView } from '@/network/devices/windows/server/dns/DnsRecursionScopes';
export type { ZoneScopeView } from '@/network/devices/windows/server/dns/DnsZoneScopes';
export type { DnsZoneScopeListResult } from '@/network/devices/windows/server/dns/WindowsDnsServerRole';

export interface IDnsServerProvider {
  addPrimaryZone(name: string, options?: DnsPrimaryZoneOptions): DnsOpResult;
  serverName(): string;
  addSecondaryZone(name: string, masters: string[], zoneFile?: string, loadExisting?: boolean): DnsOpResult;
  addConditionalForwarderZone(name: string, masters: string[], timeoutSeconds?: number, useRecursion?: boolean, zoneFile?: string): DnsOpResult;
  renameZoneFile(name: string, zoneFile: string): DnsOpResult;
  setPrimaryZone(name: string, changes: DnsPrimaryZoneChanges): DnsOpResult;
  setSecondaryZone(name: string, changes: { masters?: string[]; secureSecondaries?: DnsTransferPolicy; secondaryServers?: string[]; notify?: DnsNotifyPolicy; notifyServers?: string[] }): DnsOpResult;
  setConditionalForwarderMasters(name: string, masters: string[] | undefined, timeoutSeconds?: number, useRecursion?: boolean): DnsOpResult;
  startZoneTransfer(name: string): DnsOpResult;
  removeZone(name: string): DnsOpResult;
  getZone(name: string): DnsZoneInfo | null;
  listZones(): DnsZoneInfo[];

  addRecord(zone: string, name: string, spec: DnsRecordSpec, ttl?: number, createPtr?: boolean, options?: DnsRecordOptions): DnsOpResult;
  addARecord(zone: string, name: string, ipv4: string, ttl?: number): DnsOpResult;
  addAaaaRecord(zone: string, name: string, ipv6: string, ttl?: number): DnsOpResult;
  addCnameRecord(zone: string, name: string, hostNameAlias: string, ttl?: number): DnsOpResult;
  addMxRecord(zone: string, name: string, preference: number, mailExchange: string, ttl?: number): DnsOpResult;
  addPtrRecord(zone: string, name: string, ptrDomainName: string, ttl?: number): DnsOpResult;
  addSrvRecord(zone: string, name: string, target: { priority: number; weight: number; port: number; target: string }, ttl?: number): DnsOpResult;
  removeRecord(zone: string, name: string, type: string, data?: Record<string, string | number>, scope?: string): DnsOpResult;
  replaceRecord(zone: string, name: string, previous: DnsRecordSpec, next: DnsRecordSpec, ttl?: number, scope?: string): DnsOpResult;
  getRecords(zone: string, name?: string, type?: string, scope?: string): DnsRecordInfo[] | null;
  getZoneScopes(zone: string): DnsZoneScopeListResult;
  addZoneScope(zone: string, name: string, loadExisting: boolean): DnsOpResult;
  removeZoneScope(zone: string, name: string): DnsOpResult;
  setZonePaused(name: string, paused: boolean): DnsOpResult;
  syncZones(name: string | null): DnsOpResult;
  ageRecords(zone: string, node: string | null, recurse: boolean): DnsOpResult;
  exportZone(name: string, fileName: string): DnsOpResult;
  restorePrimaryZone(name: string): DnsOpResult;
  restoreSecondaryZone(name: string): DnsOpResult;

  setForwarders(addresses: string[]): DnsOpResult;
  addForwarders(addresses: string[]): DnsOpResult;
  removeForwarders(addresses: string[]): DnsOpResult;
  setForwarderTimeout(seconds: number): DnsOpResult;
  setEnableReordering(enabled: boolean): DnsOpResult;
  setZoneAging(name: string, changes: { aging?: boolean; noRefreshSeconds?: number; refreshSeconds?: number; scavengeServers?: string[] }): DnsOpResult;
  getZoneAging(name: string): DnsZoneAgingInfo | null;
  setScavenging(changes: { enabled?: boolean; intervalSeconds?: number; noRefreshSeconds?: number; refreshSeconds?: number; lastScavengeMs?: number; applyOnAllZones?: boolean }): DnsOpResult;
  getScavenging(): DnsScavengingInfo;
  startScavenging(): number;
  getForwarders(): string[];
  getForwarderInfo(): DnsForwarderInfo;
  setUseRootHint(enabled: boolean): DnsOpResult;
  getRootHints(): DnsRootHintInfo[];
  addRootHint(nameServer: string, address: string): DnsOpResult;
  removeRootHint(nameServer: string, address?: string): DnsOpResult;
  setRootHint(nameServer: string, addresses: string[]): DnsOpResult;
  importRootHints(): DnsOpResult;
  setRecursion(enabled: boolean): DnsOpResult;
  isRecursionEnabled(): boolean;
  cacheEntries(): DnsCacheEntryInfo[];
  clearCache(): void;
  getCacheSettings(): DnsCacheSettings;
  setCacheSettings(changes: Partial<DnsCacheSettings>): DnsOpResult;
  getEdnsSettings(): DnsEdnsSettings;
  setEdnsSettings(changes: Partial<DnsEdnsSettings>): DnsOpResult;
  getServerSettings(): DnsServerSettingEntry[];
  setServerSettings(changes: ReadonlyMap<string, DnsServerSettingValue>): DnsOpResult;
  getDiagnostics(): DnsDiagnosticsEntry[];
  setDiagnostics(changes: DnsDiagnosticsChanges): DnsOpResult;
  getStatistics(): ServerStatisticsSnapshot;
  clearStatistics(): void;
  getZoneStatistics(names: readonly string[], clear: boolean): DnsZoneStatisticsResult;
  clearZoneStatistics(names: readonly string[]): DnsOpResult;
  getClientSubnets(): ClientSubnetView[];
  addClientSubnet(name: string, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult;
  changeClientSubnet(name: string, action: ClientSubnetAction, ipv4: readonly string[], ipv6: readonly string[]): DnsOpResult;
  removeClientSubnet(name: string): DnsOpResult;
  getResponseRateLimiting(): ResponseRateLimitingSettings;
  setResponseRateLimiting(changes: ResponseRateLimitingChanges): DnsOpResult;
  getRateLimitingExceptionLists(): PolicyView[];
  addRateLimitingExceptionList(spec: NewPolicy): DnsOpResult;
  changeRateLimitingExceptionList(name: string, changes: PolicyChanges): DnsOpResult;
  removeRateLimitingExceptionList(name: string): DnsOpResult;
  getQueryResolutionPolicies(zone: string | null): DnsPolicyListResult;
  addQueryResolutionPolicy(zone: string | null, spec: NewPolicy): DnsOpResult;
  changeQueryResolutionPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult;
  removeQueryResolutionPolicy(zone: string | null, name: string): DnsOpResult;
  getZoneTransferPolicies(zone: string | null): DnsPolicyListResult;
  addZoneTransferPolicy(zone: string | null, spec: NewPolicy): DnsOpResult;
  changeZoneTransferPolicy(zone: string | null, name: string, changes: PolicyChanges): DnsOpResult;
  removeZoneTransferPolicy(zone: string | null, name: string): DnsOpResult;
  setPolicyEnabled(zone: string | null, name: string | null, enabled: boolean): DnsOpResult;
  getRecursionScopes(): RecursionScopeView[];
  addRecursionScope(name: string, forwarders: readonly string[], enableRecursion: boolean): DnsOpResult;
  changeRecursionScope(name: string, changes: RecursionScopeChanges): DnsOpResult;
  removeRecursionScope(name: string): DnsOpResult;
  getGlobalNames(): DnsGlobalNames;
  setGlobalNames(changes: Partial<DnsGlobalNames>): DnsOpResult;
  getGlobalQueryBlock(): GlobalQueryBlock;
  setGlobalQueryBlock(changes: { enabled?: boolean; list?: readonly string[] }): DnsOpResult;

  setZoneDynamicUpdate(zone: string, mode: DnsDynamicUpdateMode): DnsOpResult;
  addTsigKey(name: string, algorithm: string, secret: string): DnsOpResult;
  removeTsigKey(name: string): DnsOpResult;
  listTsigKeys(): { name: string; algorithm: string }[];
  addTrustAnchor(name: string, cryptoAlgorithm: string, base64: string): DnsOpResult;
  removeTrustAnchor(name: string): DnsOpResult;
  listTrustAnchors(): { name: string; keyTag: number; cryptoAlgorithm: string; digest: string }[];
}

// ── DHCP Server role (PRD-Windows-Server.md §5 P8) ──────────────────────────

export interface DhcpOpResult { ok: boolean; message: string }
export interface DhcpScopeInfo { scopeId: string; name: string; startRange: string; endRange: string; subnetMask: string; leaseDuration: number; state: 'Active' | 'Inactive' }
export interface DhcpReservationInfo { scopeName: string; ipAddress: string; clientId: string }
export interface DhcpExclusionInfo { start: string; end: string }
export interface DhcpOptionInfo { optionId: number; name: string; values: string[] }
export interface DhcpScopeStats { total: number; inUse: number; free: number; percentInUse: number }
export interface DhcpServerStats { scopes: number; totalAddresses: number; inUse: number; free: number }
export interface DhcpLeaseInfo { ipAddress: string; clientId: string; scopeId: string; scopeName: string; leaseExpiration: number; type: 'automatic' | 'manual' }

export interface IDhcpServerV6Provider {
  addScope(request: DhcpV6ScopeRequest): DhcpV6OpResult;
  getScope(prefix: string): DhcpV6ScopeInfo | null;
  listScopes(): DhcpV6ScopeInfo[];
  setScope(prefix: string, changes: Partial<DhcpV6ScopeRequest> & { newName?: string }): DhcpV6OpResult;
  removeScope(prefix: string): DhcpV6OpResult;
  addExclusionRange(prefix: string, start: string, end: string): DhcpV6OpResult;
  listExclusionRanges(prefix?: string): DhcpV6ExclusionInfo[];
  addReservation(prefix: string, address: string, clientDuid: string, iaid: number, name: string): DhcpV6OpResult;
  listReservations(prefix?: string): DhcpV6ReservationInfo[];
  removeReservation(prefix: string, address: string): DhcpV6OpResult;
  setOptionValue(prefix: string | undefined, optionId: number, values: string[]): DhcpV6OpResult;
  getOptionValues(prefix?: string): Array<{ optionId: number; name: string; value: string[]; prefix: string | null }>;
  getLeases(prefix?: string): DhcpV6LeaseInfo[];
  removeLease(address: string): DhcpV6OpResult;
}

export interface IDhcpServerProvider {
  v6(): IDhcpServerV6Provider;
  addScope(name: string, startRange: string, endRange: string, subnetMask: string, leaseDurationSeconds?: number): DhcpOpResult;
  getScope(name: string): DhcpScopeInfo | null;
  listScopes(): DhcpScopeInfo[];

  addExclusionRange(startRange: string, endRange: string): DhcpOpResult;
  addReservation(scopeName: string, ipAddress: string, clientId: string): DhcpOpResult;
  setOptionValue(scopeName: string | undefined, optionId: number, values: string[]): DhcpOpResult;
  getLeases(scopeName?: string): DhcpLeaseInfo[];

  setScope(name: string, changes: { newName?: string; leaseDuration?: number; state?: 'Active' | 'Inactive' }): DhcpOpResult;
  removeScope(name: string): DhcpOpResult;
  listExclusionRanges(): DhcpExclusionInfo[];
  removeExclusionRange(startRange: string, endRange: string): DhcpOpResult;
  listReservations(scopeName?: string): DhcpReservationInfo[];
  removeReservation(scopeName: string, ipAddress: string): DhcpOpResult;
  removeLease(ipAddress: string): DhcpOpResult;
  hasScope(scopeName: string): boolean;
  listOptionValues(scopeName?: string): DhcpOptionInfo[];
  removeOptionValue(scopeName: string | undefined, optionId: number): DhcpOpResult;
  scopeStatistics(scopeName: string): DhcpScopeStats | null;
  serverStatistics(): DhcpServerStats;

  authorizeInDC(dnsName?: string, ipAddress?: string): DhcpOpResult;
  registeredIdentity(): { dnsName: string | null; ipAddress: string | null };
  listBindings(): Array<{ interfaceAlias: string; ipAddress: string; subnetMask: string; bindingState: boolean }>;
  getDnsSettings(): { dynamicUpdates: string; deleteDnsRRonLeaseExpiry: boolean; updateDnsRRForOlderClients: boolean; nameProtection: boolean };
  setDnsSettings(changes: Record<string, unknown>): DhcpOpResult;
  isAuthorizedInDC(): boolean;
  isRegisteredInDC(): boolean;
  revokeInDC(): DhcpOpResult;
  getConflictDetectionAttempts(): number;
  setConflictDetectionAttempts(attempts: number): DhcpOpResult;
  serverAddress(): string;
  serverName(): string;

  addFailover(request: DhcpFailoverRequest): DhcpOpResult;
  getFailover(name: string): DhcpFailoverView | null;
  listFailovers(): DhcpFailoverView[];
  setFailover(name: string, changes: DhcpFailoverChanges): DhcpOpResult;
  removeFailover(name: string, force: boolean): DhcpOpResult;
  replicateFailover(name: string, scopeIds: readonly string[] | undefined, force: boolean): DhcpOpResult;
}

// ── NPS (RADIUS) role (PRD-Windows-Server.md §5 P9) ─────────────────────────

export interface NpsOpResult { ok: boolean; message: string }
export interface NasClientInfo { name: string; ipAddress: string; nasType?: string }
export interface NetworkPolicyInfo { name: string; group: string; vlanId?: number; sessionTimeoutSec?: number }

/** `New-NpsConnectionRequestPolicy` conditions (PRD-Windows-Server-Advanced.md §5 P22). */
export interface ConnectionRequestPolicyConditionsInfo {
  group?: string;
  nasType?: string;
  clientIpAddress?: string;
  daysAndTimes?: { days: readonly number[]; startHour: number; endHour: number };
}
export interface ConnectionRequestPolicyInfo { name: string; conditions: ConnectionRequestPolicyConditionsInfo }

export interface INpsProvider {
  addNasClient(name: string, ipAddress: string, sharedSecret: string, nasType?: string): NpsOpResult;
  removeNasClient(name: string): NpsOpResult;
  getNasClient(name: string): NasClientInfo | null;
  listNasClients(): NasClientInfo[];

  addNetworkPolicy(name: string, group: string, vlanId?: number, sessionTimeoutSec?: number): NpsOpResult;
  removeNetworkPolicy(name: string): NpsOpResult;
  listNetworkPolicies(): NetworkPolicyInfo[];

  /** `New-NpsConnectionRequestPolicy` — multi-condition policy, evaluated in priority order before network policies. */
  addConnectionRequestPolicy(name: string, conditions: ConnectionRequestPolicyConditionsInfo): NpsOpResult;
  removeConnectionRequestPolicy(name: string): NpsOpResult;
  listConnectionRequestPolicies(): ConnectionRequestPolicyInfo[];

  /** `Set-NpsAccountingConfiguration -SqlLogging` — redirects RADIUS accounting records into the simulated SQL table instead of a flat file. */
  setSqlAccounting(enabled: boolean): NpsOpResult;
  isSqlAccountingEnabled(): boolean;
  /** Runs a read query (e.g. `SELECT * FROM RADIUS_ACCOUNTING`) against the accounting table — each row as a plain object keyed by (uppercased) column name; null until SQL logging has been enabled. */
  queryAccounting(sql: string): Record<string, import('@/powershell/runtime/PSEnvironment').PSValue>[] | null;
}

export interface CapabilityInfo { name: string; displayName: string; description: string; state: 'Installed' | 'NotPresent' }

export interface ICapabilityProvider {
  list(): CapabilityInfo[];
  add(name: string): { ok: boolean; message: string };
  remove(name: string): { ok: boolean; message: string };
}

export interface IRemotingProvider {
  openRunspace(request: RemoteConnectionRequest): RemoteRunspace | { readonly error: string };
  createSession(runspace: RemoteRunspace, name?: string): PSSessionEntry;
  sessions(): readonly PSSessionEntry[];
  removeSession(instanceId: string): void;
  promptForCredential(request: CredentialRequest): { username: string; password: string } | null;
  winRmConfiguration(): { readonly root: WinRmContainer; readonly serviceRunning: boolean; readonly administrator: boolean };
  askToContinue(request: ContinueRequest): boolean | null;
  addListener(transport: WinRmTransport, settings: WinRmListenerSettings): string | null;
  removeListener(transport: WinRmTransport): void;
  startWinRmService(): void;
  /** Reachability and a listening WinRM service only — Test-WSMan's anonymous Identify, no authentication. */
  identifyComputer(name: string, useSsl?: boolean, port?: number): { readonly code: string; readonly message: string } | null;
  /** Run a PowerShell line on another computer over a real WinRM session (implicit Kerberos identity unless a credential is given) and return its raw text output. */
  runCommand(computerName: string, line: string, credential?: { username: string; password: string }): { ok: boolean; output?: string; error?: string };
  /** Ask another computer to refresh its Group Policy over a real WinRM session (implicit Kerberos identity). */
  refreshPolicy(computerName: string, scope: 'both' | 'computer' | 'user', delayMinutes: number): { ok: boolean; output?: string; error?: string };
  /** This computer's own name, to tell `-ComputerName` naming this machine from one naming another. */
  localComputerName(): string;
  /** `Enable-PSRemoting` on THIS (local) device. */
  enablePSRemoting(): void;
  /** This device's own WinRM enabled state (Test-WSMan with no -ComputerName). */
  isLocalRemotingEnabled(): boolean;
  /** This device's own CredSSP delegation state (Get-WSManCredSSP). */
  isLocalCredSSPEnabled(): boolean;
}

// ─── Provider interfaces ────────────────────────────────────────────────────

export interface AuditRule {
  principal: string;
  flags: Array<'success' | 'failure'>;
  permissions: string[];
  inherit?: readonly AceInheritFlag[];
  inherited?: boolean;
}

export interface FileAccessRule {
  readonly principal: string;
  readonly type: 'allow' | 'deny';
  readonly permissions: string[];
  readonly inherit: AceInheritFlag[];
  readonly inherited: boolean;
}

export interface FileSecurityDescription {
  readonly owner: string;
  readonly group: string;
  readonly isProtected: boolean;
  readonly access: readonly FileAccessRule[];
  readonly audit: readonly AuditRule[];
}

export interface IFileSystemProvider {
  /** Check if a path exists (file or directory). */
  exists(path: string): boolean;
  /** Read a file's full text content. Throws if not found. */
  readFile(path: string): string;
  /** Read the last n lines of a file. */
  tailFile(path: string, lines: number): string[];
  /** Write (overwrite) a file. Creates if needed. */
  writeFile(path: string, content: string): void;
  /** Append text to a file. Creates if needed. */
  appendFile(path: string, content: string): void;
  /** List directory entries. */
  listDir(path: string): DirEntry[];
  enumerateDir?(path: string): DirEntry[];
  readDenied?(path: string): boolean;
  /** Create a new empty file. */
  createFile(path: string): void;
  /** Create a directory (and parents if needed). */
  createDir(path: string): void;
  /** Delete a path. If recurse=false and path is non-empty dir, throw. */
  remove(path: string, recurse: boolean): void;
  /** Copy src to dest. */
  copy(src: string, dest: string): void;
  /** Move (rename) src to dest. */
  move(src: string, dest: string): void;
  /** Resolve to absolute path given current working directory. */
  normalizePath(path: string, cwd: string): string;
  /** Return current working directory. */
  getCwd(): string;
  /** Update current working directory. */
  setCwd(path: string): void;
  driveLocation?(letter: string): string;
  attachDriveAliases?(roots: () => ReadonlyMap<string, string>): void;
  /** Check if path is a directory. */
  isDirectory(path: string): boolean;
  /** The Windows attributes of an entry (archive, hidden, system, readonly), or null when the path does not exist. */
  attributesOf?(path: string): ReadonlySet<string> | null;
  /** Clears the named Windows attributes (readonly, hidden, system, archive) of an existing entry. */
  clearAttributes?(path: string, names: readonly string[]): void;
  /** Get ACL info for a path. */
  getAcl(path: string): {
    owner: string;
    protected?: boolean;
    acl: Array<{ principal: string; type: string; permissions: string[]; inherit?: readonly string[]; inherited?: boolean; generic?: boolean }>;
  } | null;
  /** Set the owner of a path. Returns true on success. */
  mayReadPermissions?(path: string): boolean;
  mayChangePermissions?(path: string): boolean;
  setOwner(path: string, owner: string): boolean;
  /** Add an ACE (Access Control Entry) to a path. Returns true on success. */
  addAce(path: string, ace: { principal: string; type: 'allow' | 'deny'; permissions: string[] }): boolean;
  /** Enable/disable inheritance (real NTFS `SetAccessRuleProtection`/`icacls /inheritance:r`). Returns true on success. */
  setAclProtected(path: string, isProtected: boolean, preserveInherited?: boolean): boolean;
  replaceAcl?(path: string, aces: Array<{ principal: string; type: 'allow' | 'deny'; permissions: string[]; inherit?: readonly string[] }>): boolean;
  /** SACL — la liste d'audit, distincte de la DACL (`Get-Acl -Audit`). */
  getAudit?(path: string): AuditRule[];
  setAudit?(path: string, rules: AuditRule[]): boolean;
  sddlOf?(security: FileSecurityDescription): string;
}

export interface IRegistryProvider {
  testPath(path: string): boolean;
  keyInfo(path: string): RegistryKeyInfo | null;
  childKeyInfos(path: string): RegistryKeyInfo[] | null;
  readRefusal(path: string): string | null;
  securityOf(path: string): RegistrySecurity | null;
  sddlOf?(security: RegistrySecurity, group: string): string;
  secure(path: string, security: { readonly isProtected: boolean; readonly rules: readonly RegistryAce[] }): string;
  newItem(path: string, force: boolean): string;
  removeItem(path: string, recurse: boolean): string;
  getItemProperty(path: string, name?: string): string;
  /**
   * Read registry values as a structured object: `{ propName: value, ... }`.
   * Returns `null` when the path does not exist. Used by Get-ItemProperty to
   * expose individual properties (`(Get-ItemProperty ...).PropName`) without
   * parsing the human-readable formatted string.
   */
  getItemPropertyValues?(path: string): Record<string, string | number> | null;
  setItemProperty(path: string, name: string, value: string | number, type?: RegistryValueType): string;
  removeItemProperty(path: string, name: string): string;
  getPSDrive(): string;
}

export interface ServiceCredential { readonly username: string; readonly password: string }

export interface IServiceProvider {
  listServices(nameFilter?: string): ServiceInfo[];
  getService(name: string): ServiceInfo | null;
  startService(name: string): number;
  stopService(name: string, force?: boolean): number;
  setService(name: string, opts: { credential?: ServiceCredential; startType?: string; description?: string; displayName?: string; status?: string }): string;
  suspendService(name: string): number;
  resumeService(name: string): number;
  newService(name: string, opts: { credential?: ServiceCredential; binaryPath: string; displayName?: string; startType?: string; description?: string; dependsOn?: string[] }): string;
  removeService(name: string): string;
  /**
   * The primitive `Register-WmiEvent … -Query "… WHERE TargetInstance ISA
   * 'Win32_Service' …"` polls on top of: fires `cb` every time the named
   * service's state changes. Returns a subscription id for unregistering.
   */
  registerInstanceWatcher(serviceName: string, cb: (evt: { previousState: string; newState: string; timestamp: Date }) => void): string;
  unregisterInstanceWatcher(id: string): void;
}

export interface IProcessProvider {
  listProcesses(nameFilter?: string): ProcessInfo[];
  getProcess(nameOrPid: string | number): ProcessInfo | null;
  killProcess(nameOrPid: string | number, force: boolean): string;
  /**
   * Spawn a new process. Used by `Start-Process` and cmd `start <prog>`
   * so the device's process table is shared between both shells.
   * Returns the new ProcessInfo (or `null` if the call was rejected).
   */
  startProcess?(imageName: string, opts?: { arguments?: string; user?: string }): ProcessInfo | null;
  requestElevation?(imageName: string): 'granted' | 'cancelled' | 'denied';
  startElevated?(imageName: string, opts: { arguments?: string }): ProcessInfo | null;
  /**
   * Verifies a local account's password — used by `Start-Process -Credential`
   * (PRD-Nslookup-Dig-Rndc-Runas.md §2.1.7/P14) before spawning the process
   * under that identity. The runas/PSCredential counterpart of
   * WindowsUserManager.checkPassword.
   */
  checkCredential?(userName: string, password: string): boolean;
}

export interface JobInfo {
  id: number;
  name: string;
  state: string;
  hasMoreData: boolean;
  output: unknown[];
  origin?: JobOrigin;
}

export interface IJobProvider {
  beginRecording(): void;
  recordSleep(ms: number): void;
  endRecording(): number;
  startJob(name: string | undefined, output: unknown[], durationMs: number, origin?: JobOrigin): JobInfo;
  listJobs(): JobInfo[];
  getJob(idOrName: string | number): JobInfo | null;
  receiveJob(idOrName: string | number): unknown[];
  waitJob(idOrName: string | number): JobInfo | null;
}


export interface NetRouteAttributes {
  publish?: 'No' | 'Age' | 'Yes';
  protocol?: string;
  policyStore?: 'ActiveStore' | 'PersistentStore';
  addressFamily?: string;
  ifIndex?: number;
  validLifetimeSeconds?: number;
  preferredLifetimeSeconds?: number;
}

export interface NetIPAddressUpdate {
  prefixLength?: number;
  skipAsSource?: boolean;
  validLifetimeSeconds?: number;
  preferredLifetimeSeconds?: number;
}

export interface NetIPAddressOptions {
  gateway?: string;
  skipAsSource?: boolean;
  type?: 'Unicast' | 'Anycast';
  policyStore?: 'ActiveStore' | 'PersistentStore';
  validLifetimeSeconds?: number;
  preferredLifetimeSeconds?: number;
}

export type NeighborInfo = NetNeighborRow;

export interface AdapterStatisticsInfo {
  name: string;
  receivedBytes: number;
  receivedUnicastPackets: number;
  receivedDiscardedPackets: number;
  receivedPacketErrors: number;
  sentBytes: number;
  sentUnicastPackets: number;
  outboundDiscardedPackets: number;
  outboundPacketErrors: number;
}

export interface NicTeamInfo {
  name: string;
  members: string[];
  teamNics: string[];
  teamingMode: string;
  loadBalancingAlgorithm: string;
  lacpTimer: string;
  status: string;
}

export interface NicTeamNicInfo {
  name: string;
  team: string;
  vlanId: number | null;
  primary: boolean;
  isDefault: boolean;
}

export interface NicTeamMemberInfo {
  name: string;
  interfaceDescription: string;
  team: string;
  administrativeMode: string;
  operationalStatus: string;
  transmitLinkSpeed: string;
  receiveLinkSpeed: string;
  failureReason: string;
}

export interface NewNicTeamRequest {
  name: string;
  teamMembers: string[];
  teamNicName?: string;
  teamingMode?: string;
  loadBalancingAlgorithm?: string;
  lacpTimer?: string;
}

export interface SetNicTeamRequest {
  teamingMode?: string;
  loadBalancingAlgorithm?: string;
  lacpTimer?: string;
}

export interface PingProbeOptions {
  readonly ttl?: number;
  readonly bufferSize?: number;
  readonly timeoutSeconds?: number;
  readonly delaySeconds?: number;
  readonly dontFragment?: boolean;
}

export type PingProbeStatus = 'Success' | 'TimedOut' | 'TtlExpired' | 'DestinationNetworkUnreachable' | 'DestinationHostUnreachable' | 'PacketTooBig';

export interface PingProbeAnswer {
  readonly success: boolean;
  readonly rttMs: number;
  readonly status: PingProbeStatus;
  readonly replyFrom: string | null;
}

export interface INetworkProvider {
  getNicTeams?(): NicTeamInfo[];
  newNicTeam?(request: NewNicTeamRequest): string;
  setNicTeam?(name: string, request: SetNicTeamRequest): string;
  removeNicTeam?(name: string): string;
  getNicTeamMembers?(team?: string): NicTeamMemberInfo[];
  getNicTeamNics?(team?: string): NicTeamNicInfo[];
  addNicTeamNic?(team: string, vlanId: number, name?: string): string;
  removeNicTeamNic?(team: string, vlanId: number): string;
  setNicTeamNic?(name: string, patch: { vlanId?: number; isDefault?: boolean }): string;
  addNicTeamMember?(team: string, name: string, administrativeMode?: string): string;
  setNicTeamMember?(name: string, administrativeMode: string): string;
  removeNicTeamMember?(name: string): string;
  getHostname(): string;
  getAdapters(): NetAdapterEntry[];
  getAdapter(name: string): NetAdapterEntry | null;
  setAdapterMac(portName: string, mac: import('@/network/core/types').MACAddress): void;
  getAdapterStatistics(name: string): AdapterStatisticsInfo | null;
  getIPAddresses(ifAlias?: string): IPAddressInfo[];
  addIPAddress(ip: string, prefixLength: number, ifAlias: string, opts?: NetIPAddressOptions): void;
  removeIPAddress(ip: string, ifAlias?: string): void;
  resolveNetInterface(spec: { alias?: string; index?: number }): { alias: string; ifIndex: number } | null;
  setDhcpEnabled(ifAlias: string, enabled: boolean): void;
  getRoutes(ifAlias?: string): RouteInfo[];
  getPrefixPolicies?(): NetPrefixPolicyRow[];
  getNeighbors(): NeighborInfo[];
  addNeighbor(plan: NetNeighborPlan): string;
  removeNeighbors(rows: readonly NeighborInfo[]): number;
  setNeighborLinkLayer(rows: readonly NeighborInfo[], linkLayerAddress: import('@/network/core/types').MACAddress): number;
  clearNeighbors(ifAlias?: string): void;
  addRoute(dest: string, ifAlias: string, nextHop: string, metric: number, opts?: NetRouteAttributes): void;
  removeRoute(route: NetRouteIdentity): void;
  setRoute(route: NetRouteIdentity, update: NetRouteUpdate): string;
  /** Modify properties of an existing IP — usually prefixLength. */
  setIPAddress(ip: string, ifAlias: string, opts: NetIPAddressUpdate): string;
  getTcpipNetbios(interfaceGuid: string): number;
  setTcpipNetbios(interfaceGuid: string, option: number): number;
  getDnsServers(ifAlias: string): string[];
  setDnsServers(ifAlias: string, servers: string[]): void;
  resetDnsServers(ifAlias: string): void;
  getDefaultGateway(): string | null;
  isDHCPConfigured(ifAlias: string): boolean;
  getDhcpServer?(ifAlias: string): string | null;
  /** Test-Connection (ping) */
  testConnection(target: string): boolean;
  testPingProbe(target: string, count?: number, options?: PingProbeOptions):
    { resolvedIp: string; probes: ReadonlyArray<PingProbeAnswer> } | null;
  /**
   * Synchronous TCP probe: open the socket, observe whether the handshake
   * settles to established inline. The simulator's bus is synchronous so
   * the SYN/SYN-ACK/ACK exchange completes within the connect() call.
   */
  testTcpProbe(target: string, port: number): boolean;
  /** Egress {sourceIp, interfaceAlias, nextHop} for a target IP, or null. */
  egressInfoFor(target: string): { sourceIp: string; interfaceAlias: string; nextHop: string } | null;
  /** Traceroute hop IP addresses ('0.0.0.0' for a timed-out/unreachable hop). */
  traceRoute(target: string): string[];
  attachReplayAwait?(port: ReplayAwait | null): void;
  /** Resolve-DnsName */
  resolveDns(name: string): string[];
  /**
   * `Resolve-DnsName` avec ses restrictions d'ordre (`-DnsOnly`,
   * `-LlmnrOnly`, `-NoHostsFile`, `-CacheOnly`) — la seule façon, la
   * cmdlet ne nommant pas le protocole qui a répondu, de savoir laquelle
   * des étapes a servi le nom.
   */
  resolveDnsWithOptions?(name: string, options: {
    dnsOnly?: boolean; llmnrOnly?: boolean;
    noHostsFile?: boolean; cacheOnly?: boolean;
  }): string[];
  /** Resolve-DnsName -Server: query a specific resolver over the wire. */
  resolveDnsViaServer?(name: string, server: string): string[];
  /** Resolve-DnsName -Server, with each answer's real TTL (does not touch the client cache). */
  resolveDnsViaServerWithTtl?(name: string, server: string): Array<{ ip: string; ttl: number }>;
  resolveDnsRecords?(name: string, type: string, server?: string): DnsAnswerRow[] | null;
  cachedDnsAnswer?(name: string): DnsAnswerRow[];
  dnsLookupFailure?(): DnsLookupFailure | null;
  /** Get-DnsClientCache */
  getDnsClientCache?(): DnsCacheRow[];
  /** Clear-DnsClientCache */
  clearDnsClientCache?(): void;
  /**
   * `Invoke-WebRequest -Uri` (PRD-Windows-Server.md §5 P11): resolves the
   * host (same real DNS chain as `Resolve-DnsName`) then dials a real
   * HTTP request over `TcpStack` — reaches the IIS role (or any other
   * real HTTP-hosting device) on the simulated network, not a stub.
   */
  invokeWebRequest?(url: string, options?: import('@/network/devices/windows/webRequest').WebRequestOptions): import('@/network/devices/windows/webRequest').WebRequestResult;
  /**
   * `Send-MailMessage`: a real outbound SMTP client transaction (DNS
   * resolution + `TcpStack` + `SmtpClientSession`, same engine as
   * `relay.ts`/Exchange transport, docs/PRD-SMTP.md §0.2) — not a stub
   * that unconditionally reports success.
   */
  sendMailMessage?(opts: {
    from: string; to: readonly string[]; cc?: readonly string[]; bcc?: readonly string[];
    subject: string; body: string; smtpServer: string; port?: number;
    useSsl?: boolean; credential?: { username: string; password: string };
  }): { ok: boolean; error?: string };
  openSocketConnection?(server: string, port: number, transport: 'udp' | 'tcp'): SocketConnection | { ok: false; error: string };
  ipGlobalProperties?(): { hostName: string; domainName: string };
  /** Get-NetTCPConnection */
  getTcpConnections(): Array<{ localAddress: string; localPort: number; remoteAddress: string; remotePort: number; state: string; pid: number }>;
  /**
   * `Get-NetUDPEndpoint` — le pendant UDP de `Get-NetTCPConnection`. UDP
   * n'ayant pas d'état, un point de terminaison est une écoute et rien
   * d'autre : c'est par là qu'on voit qu'un répondeur de lien tient
   * réellement son port.
   */
  getUdpEndpoints?(): Array<{ localAddress: string; localPort: number; pid: number; processName: string }>;
  getFirewallRules(): NetFirewallRuleEntry[];
  getFirewallProfiles(): NetFirewallProfileRow[];
  updateFirewallProfile(name: FirewallProfileName, patch: Partial<NetFirewallProfileRow>): void;
  addFirewallRule(rule: NetFirewallRuleEntry): string;
  updateFirewallRule(name: string, patch: Partial<NetFirewallRuleEntry>): void;
  removeFirewallRule(name: string): void;
  /** Adapter enable/disable/rename */
  getAdapterRss?(portName: string): import('@/network/devices/windows/netAdapterRss').NetAdapterRssSettings;
  setAdapterRss?(portName: string, patch: import('@/network/devices/windows/netAdapterRss').NetAdapterRssPatch): void;
  setAdapterStatus(name: string, status: 'Up' | 'Down'): void;
  renameAdapter(name: string, newName: string): void;
  /** Network profiles */
  getNetworkProfile(ifIndex: number): string;
  setNetworkProfile(ifIndex: number, category: string): void;
  /** WLAN */
  getWlanSSID(): string;
  getWlanProfiles(): string[];
  /** WinHTTP proxy */
  getWinhttpProxy(): string;
  setWinhttpProxy(proxy: string): void;
  /** Execute a CMD-level native command (ping, ipconfig, tracert, etc.) */
  executeCmdCommand(cmd: string): Promise<string>;
  /**
   * Synchronous variant for native commands whose underlying handler is
   * sync (ipconfig / netsh / arp / route / getmac / systeminfo / ver /
   * nslookup). Returns null when the command is async or unknown — callers
   * should fall back to executeCmdCommand or skip the call.
   */
  runSyncNativeCommand(cmd: string, args: string[]): string | null;
  programStem(name: string): string | null;
  nativeExitCode(output: string): number;
}

export interface IUserProvider {
  listUsers(): UserInfo[];
  getUser(name: string): UserInfo | null;
  createUser(name: string, opts: { password?: string; fullName?: string; description?: string; noPassword?: boolean }): string;
  removeUser(name: string): string;
  setUser(name: string, opts: LocalUserChanges): string;
  changePassword(name: string, oldPassword: string, newPassword: string): string;
  enableUser(name: string): string;
  disableUser(name: string): string;
  renameUser(oldName: string, newName: string): string;

  listGroups(): GroupInfo[];
  getGroup(name: string): GroupInfo | null;
  createGroup(name: string, opts?: { description?: string }): string;
  removeGroup(name: string): string;
  describeGroup(name: string, description: string): string;
  renameGroup(oldName: string, newName: string): string;
  addGroupMember(group: string, member: string): string;
  removeGroupMember(group: string, member: string): string;
  getGroupMembers(group: string): GroupMemberInfo[];
  isAdmin(userName: string): boolean;
  administersNow(userName: string): boolean;
}

export interface ScheduledTaskInfo {
  taskName: string;
  taskPath: string;
  state: 'Ready' | 'Running' | 'Disabled';
  command?: string;
  runAt?: Date;
  intervalMs?: number;
  principal?: { userId: string; runLevel: string };
  logon?: TaskLogon;
  /** Renseigné par le planificateur après chaque exécution. */
  lastRunTime?: Date;
  lastResult?: number;
  /**
   * Ce que `schtasks /query /v` imprime en plus des trois colonnes.
   * Décrit la même ligne de la même table que `WinScheduledTask` : une
   * tâche posée par `Register-ScheduledTask` doit se relire par `schtasks`
   * aussi complètement qu'une posée par `/create`, sans quoi la moitié de
   * la vue détaillée dépend de la commande qui a créé la tâche.
   */
  author?: string;
  runAsUser?: string;
  scheduleType?: string;
  /** Occurrences passées pendant que le planificateur était arrêté. */
  missedRuns?: number;
  startTime?: string;
  startDate?: Date;
  days?: string;
  months?: string;
}

export interface IScheduledTaskProvider {
  listTasks(nameFilter?: string): ScheduledTaskInfo[];
  registerTask(task: ScheduledTaskInfo): ScheduledTaskInfo;
  taskLogonRefusal?(account: string | undefined, logon: TaskLogon): string | null;
  unregisterTask(name: string): string;
  /** The device's own simulated clock — anchors trigger `-At` times. */
  now?(): Date;
  setNow?(epochMs: number): boolean;
  /**
   * Change one task in place — what `Enable-`, `Disable-` and
   * `Set-ScheduledTask` do. Returns an error message, or `''`.
   */
  updateTask?(name: string, patch: Partial<ScheduledTaskInfo>): string;
  /** Run a task now, whatever its trigger says — `Start-ScheduledTask`. */
  runTask?(name: string): string;
  /** End the running instance of a task — `Stop-ScheduledTask`. Rendered false when no instance runs. */
  stopTask?(name: string): boolean;
}

export interface DiskInfo {
  number: number;
  friendlyName: string;
  size: number;       // bytes
  partitionStyle: string;
  operationalStatus: string;
  uniqueId: string;
  serialNumber: string;
  isBoot: boolean;
  isSystem: boolean;
}
export interface VolumeInfo {
  driveLetter: string;
  fileSystemLabel: string;
  fileSystem: string;
  sizeRemaining: number;
  size: number;
  driveType: string;
  healthStatus: string;
  operationalStatus: string;
}
export interface IEnvironmentProvider {
  /** Returns every environment variable visible on the device. */
  list(): Array<{ Name: string; Value: string }>;
  /** Reads one variable (case-insensitive on Windows). */
  get(name: string): string | undefined;
  /** Persists a variable on the device so cmd subshells see it too. */
  set(name: string, value: string): void;
  /** Removes a variable. */
  remove(name: string): void;
  osVersion?(): string;
}

export interface PartitionInfo {
  diskNumber: number;
  partitionNumber: number;
  driveLetter: string;
  offset: number;
  size: number;
  type: string;
}

/**
 * Les classes WMI adossees a l'inventaire materiel de la machine. Une
 * seule declaration les porte (`network/devices/windows/WmiClasses.ts`),
 * lue par `wmic` comme par `Get-CimInstance` : deux facades, un WMI.
 */
export interface IWmiProvider {
  instances(className: string): Array<Record<string, string>> | null;
}

export interface IDiskProvider {
  listDisks(): DiskInfo[];
  listVolumes(): VolumeInfo[];
  listPartitions(): PartitionInfo[];
}

export interface IVpnProvider {
  phonebook(): import('@/network/devices/windows/vpnPhonebook').VpnPhonebook;
  currentUser(): string;
}

import type { DirectoryAuditPort } from '@/network/devices/windows/DirectoryAuditPort';
import type { PipelineAuditPort } from '@/network/devices/windows/PipelineAuditPort';
import type { TranscriptPort } from '@/network/devices/windows/TranscriptPort';

export interface IEventLogProvider {
  listLogs(): Array<{ logName: string; entries: number; maxSizeKB: number }>;
  getLogStatus?(logName: string): {
    logName: string; enabled: boolean; maxSizeKB: number; overflow: string; autoBackup: boolean; isolation: string;
    channelAccess: string; fileName: string; levelFilter: string | null; keywordsFilter: string | null;
    numberOfLogRecords: number; oldestRecordNumber: number; fileSize: number; created: Date; lastWriteTime: Date | null;
  } | null;
  providers?(): Array<{ name: string; logNames: string[] }>;
  readExportedEntries?(path: string): { channel: string; entries: EventLogEntryInfo[] } | null;
  getEntries(logName: string, opts?: { newest?: number; entryType?: string; source?: string }): EventLogEntryInfo[];
  callerMayRead?(logName: string): boolean;
}

// ─── PSProviders bag ────────────────────────────────────────────────────────

/**
 * DI bag injected into every CmdletContext.
 * Fields are null when running without a device (standalone PSInterpreter).
 * Windows-specific cmdlets check for null before using a provider:
 *
 *   if (!ctx.providers.filesystem) throw new PSRuntimeError('No filesystem available');
 */
/**
 * Le fuseau horaire de la machine (`docs/PRD-NTP-Tutoriel.md` §5).
 *
 * C'est un PORT etroit, et non un acces a l'identite systeme entiere :
 * `Get-TimeZone`/`Set-TimeZone` n'ont besoin que de lire et d'ecrire ce
 * champ, et le partager avec `timedatectl` est ce qui empeche une
 * machine Windows et une machine Linux de donner deux fuseaux
 * differents pour la meme configuration.
 */
export interface ITimezoneProvider {
  readonly timezone: string;
  setTimezone(nom: string): void;
  mayChangeTimezone?(): boolean;
}

export interface DnsClientInterfaceRow {
  readonly interfaceAlias: string;
  readonly interfaceIndex: number;
  readonly interfaceGuid: string;
  readonly connectionSpecificSuffix: string;
  readonly registerThisConnectionsAddress: boolean;
  readonly useSuffixWhenRegistering: boolean;
}

export interface DnsClientInterfaceChanges {
  readonly connectionSuffix?: string | null;
  readonly registerThisConnectionsAddress?: boolean;
  readonly useSuffixWhenRegistering?: boolean;
}

export interface IDnsClientProvider {
  interfaces(): DnsClientInterfaceRow[];
  changeInterface(interfaceGuid: string, changes: DnsClientInterfaceChanges): void;
  registerNames(): void;
  globalSettings(): DnsClientGlobalSettings;
  changeGlobalSettings(changes: { suffixSearchList?: readonly string[]; useDevolution?: boolean; devolutionLevel?: number }): void;
  nrptRules(): NrptRule[];
  addNrptRule(draft: NrptRuleDraft): NrptRule;
  changeNrptRule(name: string, changes: Partial<NrptRuleDraft>): NrptRule | null;
  removeNrptRule(name: string): boolean;
  nrptGlobal(): NrptGlobalSettings;
  changeNrptGlobal(changes: Partial<NrptGlobalSettings>): void;
  dohServers(): DohServerAddress[];
  saveDohServer(entry: DohServerAddress): void;
  removeDohServer(serverAddress: string): boolean;
}

export interface PSProviders {
  readonly identity:       ITimezoneProvider       | null;
  readonly filesystem:     IFileSystemProvider     | null;
  readonly registry:       IRegistryProvider       | null;
  readonly services:       IServiceProvider        | null;
  readonly network:        INetworkProvider        | null;
  readonly processes:      IProcessProvider        | null;
  readonly jobs:           IJobProvider            | null;
  readonly users:          IUserProvider           | null;
  readonly eventLog:       IEventLogProvider       | null;
  readonly directoryAudit?: DirectoryAuditPort     | null;
  readonly pipelineAudit?: PipelineAuditPort       | null;
  readonly transcript?: TranscriptPort             | null;
  readonly vpn:            IVpnProvider            | null;
  readonly scheduledTasks: IScheduledTaskProvider  | null;
  readonly disks:          IDiskProvider           | null;
  readonly wmi:            IWmiProvider            | null;
  readonly environment:    IEnvironmentProvider    | null;
  readonly remoting:       IRemotingProvider       | null;
  readonly capabilities:   ICapabilityProvider    | null;
  readonly roles:          IRoleProvider           | null;
  readonly smb:            ISmbProvider            | null;
  readonly ad:             IAdProvider             | null;
  readonly computer:       IComputerProvider       | null;
  readonly dns:            IDnsServerProvider      | null;
  readonly dnsClient:      IDnsClientProvider      | null;
  readonly dhcp:           IDhcpServerProvider     | null;
  readonly nps:            INpsProvider            | null;
  readonly gpo:            IGpoProvider            | null;
  readonly laps:           ILapsProvider           | null;
  readonly bitlocker:      IBitLockerProvider      | null;
  readonly iis:            IIisProvider            | null;
  readonly exchange:       IExchangeProvider       | null;
  readonly adcs:           IAdcsProvider           | null;
  readonly pki:            IPkiProvider            | null;
  readonly dfs:            IDfsProvider            | null;
  readonly rdp:            IRdpProvider            | null;
  readonly cluster:        IClusterProvider        | null;
  readonly wsus:           IWsusProvider           | null;
  readonly defender: { readonly engine: DefenderEngine; readonly isAdmin: () => boolean; readonly machineId: () => string } | null;
  readonly windowsUpdate:  IWindowsUpdateProvider  | null;
  readonly power:          IPowerProvider          | null;
  readonly print:          IPrintProvider          | null;
  readonly licensing:      ILicensingProvider      | null;
}
