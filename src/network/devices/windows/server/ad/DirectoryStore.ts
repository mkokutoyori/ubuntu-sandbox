/**
 * DirectoryStore — real AD DS directory (PRD-Windows-Server.md §5 P5),
 * backed by the genuine LDAP `DirectoryTree` engine (RFC 4511 DIT) rather
 * than a flat-Maps shortcut: every user/group/computer/OU is a real entry
 * at a real DN, with real AD schema attributes (objectClass chains,
 * sAMAccountName, userPrincipalName, userAccountControl bit flags,
 * groupType bit flags, member/memberOf linked attributes). One instance
 * per promoted domain (created by `Install-ADDSForest`), owned by the
 * DC's `WindowsServer`.
 *
 * `newUser`/`getUser`/`newGroup`/etc. are a convenience façade projecting
 * `DirectoryEntry` attributes to/from the plain `AdUser`/`AdGroup`/...
 * shapes AD cmdlets consume — `getTree()` exposes the real tree directly
 * so `LdapServerHandler` can serve the very same data over TCP/389 to a
 * genuine LDAP client.
 */

import type { DirectoryAccountView } from '@/network/devices/windows/domain/DomainLogonClient';
import { decodeGpoVersion, gpoIdOf, nextGpoVersion, withPoliciesNamedByGuid } from './adGpo';
import { simulationDate } from '@/network/core/SystemClock';

import { DirectoryTree, isDeletedEntry, isVisibleEntry, NEVER_RETURNED, type SearchScope, type DirectoryEntry, type EntryReplMeta, type Modification, type TreeOpResult } from './ldap/DirectoryTree';
import { RID_NOT_ALLOCATED } from './ldap/ldapDiagnostic';
import { NON_REPLICATED_ATTRIBUTES } from './ldap/nonReplicatedAttributes';
import { RidAllocator, ridManagerDn, ridSetDn, type RidMasterLink, type RidPool, type RidPoolRequest } from './RidAllocator';
import type { DirectoryRecord } from '../../domain/DomainAccountQueries';
import { deletionRefusalText, DirectoryDeletion, nameBeforeDeletion, type DeletionRefusal } from './ldap/DirectoryDeletion';
import type { ObjectCreation } from './ldap/DirectoryWriteAccess';
import { copiedSecurity, descriptorOf, objectSecurityOf, type ObjectSecurity } from './objectSecurity';
import { directoryTrustee, isProtectedPrincipal, protectedObjectDescriptor } from './classSecurity';
import { directoryRequester } from './directoryIdentities';
import type { LdapFilter } from './ldap/LdapFilter';
import { dnEquals, parseDN, formatDN, leafValue, type DistinguishedName } from './ldap/LdapDN';
import type { LdapBindCheck } from './ldap/LdapServer';
import type { AdUser, AdGroup, AdComputer, AdOrgUnit, Gpo, GpoSettings, GpoAccountPolicy, GpoRegistryValue, GpoLinkInfo, AdFineGrainedPasswordPolicy, AdAccessRule, AdGenericObject, AdServiceAccount } from './AdTypes';
import { DEFAULT_CONTAINERS, DEFAULT_GROUPS } from './adDefaultObjects';
import { DEFAULT_LOCKOUT_POLICY, DEFAULT_PASSWORD_AGE_DAYS, canonicalGpRegistryType, decodeGpLink, encodeGpLink, encodeGpLinksInOrder, orderedGpLinks, placeGpLink, gpRegistryValueProblem, normalisedPolicyKey } from './AdTypes';
import { containerChain, effectiveGpLinks, resolveGroupPolicy, type GpoContainerReader, type GroupPolicyResult, type PolicyTarget } from './GpoResolution';
import { accessRulesOf, defaultGpoSecurity, describesInSddl, gpoTrustees, securityOfAccessRules, withGpoPermission, type GpoPermission, type GpoPermissionLevel } from './gpoSecurity';
import { wmiFilterIdOf, wmiFilterReference, type GpoWmiFilter } from './gpoWmiFilter';
import { ridOf } from '@/network/devices/windows/security/AccessToken';
import { generateId } from '@/network/core/types';
import {
  type HighWatermarkVector, emptyHighWatermarkVector, recordUsn, cloneHighWatermarkVector,
} from './replication/HighWatermarkVector';
import { SiteRegistry, type SiteOpResult, type SiteInfo, type SubnetInfo, type SiteLinkInfo, type SiteLinkTransport } from './forest/sites';
import { SchemaValidator } from './schema/SchemaValidator';
import { SchemaPartition, seedDefaultSchema } from './schema/SchemaPartition';
import type { AttributeSchema, ObjectClassSchema, SchemaOpResult } from './schema/SchemaValidator';
import { TrustRegistry, type TrustDirection, type TrustOpResult, type TrustInfo, type TrustRecord } from './forest/TrustRelationship';
import { DirectoryAccessControl } from './DirectoryAccessControl';
import { AD_FUNCTIONAL_LEVELS, DEFAULT_AD_FUNCTIONAL_LEVEL } from './adFunctionalLevels';
import { OU_PROPERTIES, PROTECTION_OBJECT_RIGHTS, PROTECTION_PARENT_RIGHT, isProtectionAce, protectionAce } from './adOrganizationalUnit';
import { type AccountLockoutState, fileTimeValue, passwordHasExpired, withFileTimeInstants, ACCOUNT_CONTROL_FLAGS, LOGON_TIME_SYNC_INTERVAL_DAYS, NEVER_EXPIRES, USER_ACCOUNT_CONTROL, USER_FLAGS, USER_PROPERTIES, CHANGE_PASSWORD_TRUSTEES, accountExpiresDate, accountExpiresValue, applyUserFlag, cannotChangePasswordAce, fileTimeInstant, isCannotChangePasswordAce, isEnabledFromUac, passwordExpiryInstant, readUserFlag, userAccountControlAfter } from './adUser';
import { GROUP_PROPERTIES, MEMBER_ALREADY_IN_GROUP, MEMBER_NOT_IN_GROUP, groupNestingProblem, groupTypeParts, groupTypeValue } from './adGroup';
import { type AdOptionalFeatureSpec, RECYCLE_BIN_FEATURE, findOptionalFeature, forestModeAdmits, requiredForestModeFor } from './adOptionalFeatures';
import { getForestForDomain, type ForestDomain, type ForestFsmoRoles } from './forest/Forest';

export interface DirOpResult { ok: boolean; message: string }

export type DomainFsmoRole = 'RIDMaster' | 'PDCEmulator' | 'InfrastructureMaster';
export type ForestFsmoRole = 'SchemaMaster' | 'DomainNamingMaster';
export type FsmoRole = DomainFsmoRole | ForestFsmoRole;
export const DOMAIN_FSMO_ROLES: readonly DomainFsmoRole[] = ['RIDMaster', 'PDCEmulator', 'InfrastructureMaster'];
export const FOREST_FSMO_ROLES: readonly ForestFsmoRole[] = ['SchemaMaster', 'DomainNamingMaster'];

const FOUNDING_CONTROLLER_RID = 1000;
const FIRST_ACCOUNT_RID = 1103;
const NAME_ALREADY_EXISTS = 'An object with that name already exists.';
const DOMAIN_USERS_RID = DEFAULT_GROUPS.find(({ cn }) => cn === 'Domain Users')!.sid;
const SECURITY_DESCRIPTOR = 'ntsecuritydescriptor';
export const UNRESOLVED_TRUSTEE = 'Some or all identity references could not be translated.';
const DOMAIN_ADMINS_RID = 512;
const NEW_FOREST_TOMBSTONE_LIFETIME_DAYS = 180;
const UNSET_TOMBSTONE_LIFETIME_DAYS = 60;
const DEFAULT_GARBAGE_COLLECTION_HOURS = 12;
const MINIMUM_LIFETIME_DAYS = 2;
const OBJECT_GUID = /^\{?[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\}?$/i;
const BUILT_IN_USER_RIDS = { administrator: 500, guest: 501, krbtgt: 502 } as const;

function creationOutcome(created: TreeOpResult): DirOpResult {
  if (created.ok) return { ok: true, message: '' };
  return { ok: false, message: created.message === RID_NOT_ALLOCATED ? RID_NOT_ALLOCATED : NAME_ALREADY_EXISTS };
}

/** Real AD groupType bit-flag values: a scope bit (2/4/8) plus the top SECURITY_ENABLED bit (0x80000000) when the group is a security group — a Distribution group carries the same scope bit without that top bit set (docs/PRD-Exchange.md §1.2 point 3/§2.1 P3-préalable). */

function firstOf(values: string[] | undefined): string { return values?.[0] ?? ''; }
function hasObjectClass(entry: DirectoryEntry, oc: string): boolean {
  return (entry.attributes.get('objectclass') ?? []).some(v => v.toLowerCase() === oc.toLowerCase());
}
/** Drop attribute keys with no values so we don't materialize empty multi-valued attributes on the entry. */
function compact(attrs: Record<string, string[]>): Record<string, string[]> {
  return Object.fromEntries(Object.entries(attrs).filter(([, v]) => v.length > 0));
}
function hash32(seed: string, salt: number): number {
  let h = (salt * 0x9e3779b1) >>> 0;
  for (let i = 0; i < seed.length; i++) h = (Math.imul(h ^ seed.charCodeAt(i), 0x01000193)) >>> 0;
  return h;
}

export interface UserWriteOptions {
  commonName?: string;
  attributes?: Record<string, string>;
  flags?: Record<string, boolean>;
  spns?: string[];
  accountExpires?: string;
  changePasswordAtLogon?: boolean;
  cannotChangePassword?: boolean;
}

export type UserStateChanges = Pick<UserWriteOptions, 'attributes' | 'flags' | 'accountExpires' | 'changePasswordAtLogon' | 'cannotChangePassword'>;

export interface GroupWriteOptions {
  commonName?: string;
  attributes?: Record<string, string>;
}

export interface GroupMemberWriteOptions {
  permissiveModify?: boolean;
  ttlSeconds?: number;
}

export interface OrgUnitWriteOptions {
  attributes?: Record<string, string>;
  protected?: boolean;
}

export interface DirectoryEntrySnapshot {
  dn: string;
  attributes: Record<string, string[]>;
  replMeta: EntryReplMeta | null;
}

export interface DirectorySnapshot {
  entries: DirectoryEntrySnapshot[];
  acls: Array<{ dn: string } & ObjectSecurity>;
  localUsn: number;
  guidCounter: number;
  schema: { attributes: AttributeSchema[]; classes: ObjectClassSchema[] };
  highWatermark: Array<[string, number]>;
}

export interface DirectoryDelta {
  entries: DirectoryEntrySnapshot[];
  removedDns: string[];
  acls: Array<{ dn: string } & ObjectSecurity>;
  removedAcls: string[];
  kdsRootKey?: { keyId: string; effectiveTime: string } | null;
  nextRid?: number;
  localUsn: number;
  guidCounter?: number;
  optionalFeatureScopes?: Array<{ name: string; scopes: string[] }>;
  schema: { attributes: AttributeSchema[]; classes: ObjectClassSchema[] };
  highWatermark?: Array<[string, number]>;
}

export interface GpInheritanceInfo {
  readonly dn: string;
  readonly containerType: 'OU' | 'Domain';
  readonly gpoInheritanceBlocked: boolean;
  readonly gpoLinks: readonly GpoLinkInfo[];
  readonly inheritedGpoLinks: readonly GpoLinkInfo[];
}

export interface GpoPermissionInfo {
  readonly trustee: string;
  readonly sid: string;
  readonly trusteeType: string;
  readonly permission: GpoPermission;
}

const DIRECTORY_WELL_KNOWN_TRUSTEES: ReadonlyArray<readonly [string, string]> = [
  ['Authenticated Users', 'S-1-5-11'], ['Everyone', 'S-1-1-0'], ['SYSTEM', 'S-1-5-18'], ['ENTERPRISE DOMAIN CONTROLLERS', 'S-1-5-9'],
  [CHANGE_PASSWORD_TRUSTEES[1], 'S-1-5-10'],
];

function settingsScope(next: GpoSettings, current: GpoSettings): { user: boolean; computer: boolean } {
  if (next.registryPolicy === undefined) return { user: false, computer: true };
  const signature = (values: readonly GpoRegistryValue[], user: boolean): string =>
    JSON.stringify(values.filter(value => /^hkcu/.test(normalisedPolicyKey(value.key)) === user));
  const changed = (user: boolean): boolean =>
    signature(next.registryPolicy ?? [], user) !== signature(current.registryPolicy ?? [], user);
  return { user: changed(true), computer: changed(false) };
}

export interface DirectoryAgentFacts {
  readonly invocationId: string;
  readonly options: number;
  readonly namingContexts: readonly string[];
  readonly operatingSystem: string;
  readonly operatingSystemVersion: string;
}

function agentModifications(agent: DirectoryAgentFacts): Modification[] {
  const values: Array<readonly [string, readonly string[]]> = [
    ['invocationId', [agent.invocationId]], ['options', [String(agent.options)]], ['msDS-hasMasterNCs', agent.namingContexts],
    ['operatingSystem', [agent.operatingSystem]], ['operatingSystemVersion', [agent.operatingSystemVersion]],
  ];
  return values.map(([type, list]) => ({ op: 'replace', type, values: [...list] }));
}

export function guidFromText(text: string): string {
  const hex = [1, 2, 3, 4].map((salt) => hash32(text, salt).toString(16).padStart(8, '0')).join('');
  const variant = (parseInt(hex[16], 16) & 0x3 | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export class DirectoryStore {
  protected readonly tree: DirectoryTree;
  private readonly usersOuDn: DistinguishedName;
  private readonly computersOuDn: DistinguishedName;
  private readonly policiesDn: DistinguishedName;
  private readonly pswdSettingsDn: DistinguishedName;
  private readonly configurationDn: DistinguishedName;
  private readonly directoryServiceDn: DistinguishedName;
  private readonly deletedObjectsDn: DistinguishedName;
  private readonly adminSdHolderDn: DistinguishedName;
  private readonly partitionsDn: DistinguishedName;
  private readonly rootKeysDn: DistinguishedName;
  /** This DC's stable replication identity (PRD-Windows-Server-Advanced.md §5 P4, MS-DRSR's invocationId) — one per `DirectoryStore` instance, for its whole lifetime. */
  private readonly invocationId: string;
  private localUsn = 0;
  private guidCounter = 0;
  /** Highest USN already absorbed from each other known DC, via any replication partner — advances as `applyReplicatedEntry` runs. */
  private readonly inboundHighWatermark: HighWatermarkVector = emptyHighWatermarkVector();
  private readonly sites: SiteRegistry;
  private readonly schemaValidator: SchemaValidator;
  protected readonly schema: SchemaPartition;
  private readonly trustRegistry: TrustRegistry;
  private readonly domainSidPrefix: string;
  private readonly rids: RidAllocator;
  private servedController: string | null = null;
  private readonly acls = new Map<string, ObjectSecurity>();

  /**
   * `opts.skipSeed` (PRD-Windows-Server-Advanced.md §5 P5): an additional
   * DC joining an *existing* domain (`Install-ADDSDomainController`) must
   * not independently create its own Users/Computers OUs and default
   * groups — those already exist on the domain and would replicate in as
   * duplicates. It instead starts with an empty tree and relies entirely
   * on the initial replication sync (§5 P4) to populate everything,
   * exactly like real DCPromo's initial-sync-from-a-source-DC step.
   */
  /**
   * The device's simulated clock (`WindowsPC.simulatedDate`), NOT wall-clock
   * `new Date()` — devices boot at a fixed simulated epoch
   * (`WindowsPC.wallEpoch`, unrelated to real time) so every timestamp this
   * store stamps (`pwdLastSet`, `whenChanged`, KDS root key `effectiveTime`)
   * must agree with what `Get-Date`/`Get-ADUserResultantPasswordPolicy`
   * date arithmetic sees, or `PasswordLastSet + MaxPasswordAge` comparisons
   * against `Get-Date` drift by however far the simulated epoch and real
   * wall-clock have diverged.
   */
  private readonly now: () => Date;

  private static readonly BEHAVIOR_VERSION = 'msDS-Behavior-Version';

  get domainMode(): string {
    const root = this.tree.getByDn(this.tree.getRootDn());
    const rank = Number(root?.attributes.get(DirectoryStore.BEHAVIOR_VERSION.toLowerCase())?.[0]);
    return (AD_FUNCTIONAL_LEVELS.find((l) => l.rank === rank) ?? DEFAULT_AD_FUNCTIONAL_LEVEL).domainMode;
  }

  set domainMode(mode: string) {
    const level = AD_FUNCTIONAL_LEVELS.find((l) => l.domainMode === mode);
    const root = this.tree.getByDn(this.tree.getRootDn());
    if (!level || !root || mode === this.domainMode) return;
    this.tree.modifyEntry(root.dn, [{ op: 'replace', type: DirectoryStore.BEHAVIOR_VERSION, values: [String(level.rank)] }]);
  }

  constructor(
    readonly dnsName: string,
    readonly netbiosName: string,
    adminPassword: string,
    opts: { skipSeed?: boolean; sharedSchemaValidator?: SchemaValidator; now?: () => Date; invocationId?: string; tree?: DirectoryTree } = {},
  ) {
    this.invocationId = opts.invocationId ?? guidFromText(`invocation ${generateId()}`);
    this.now = opts.now ?? (() => simulationDate());
    const rootDn = parseDN(this.dnsName.split('.').map(p => `DC=${p}`).join(','));
    this.schemaValidator = opts.sharedSchemaValidator ?? new SchemaValidator();
    this.tree = opts.tree ?? new DirectoryTree(rootDn, {
      objectClass: ['top', 'domain', 'domainDNS'],
      ...(opts.skipSeed ? {} : {
        [DirectoryStore.BEHAVIOR_VERSION]: [String(DEFAULT_AD_FUNCTIONAL_LEVEL.rank)], 'ms-DS-MachineAccountQuota': ['10'],
        rIDManagerReference: [formatDN(ridManagerDn(rootDn))],
      }),
    }, {
      invocationId: this.invocationId, nextUsn: () => this.takeLocalUsn(), nextGuid: () => this.nextObjectGuid(), nextSid: () => this.nextObjectSid(),
    }, this.schemaValidator, this.now);
    this.tree.onEntryMoved = (from, to) => this.moveAcl(from, to);
    this.domainSidPrefix = `S-1-5-21-${hash32(this.dnsName, 1)}-${hash32(this.dnsName, 2)}-${hash32(this.dnsName, 3)}`;
    this.usersOuDn = [...parseDN('CN=Users'), ...rootDn];
    this.computersOuDn = [...parseDN('CN=Computers'), ...rootDn];
    this.policiesDn = [...parseDN('CN=Policies'), ...parseDN('CN=System'), ...rootDn];
    this.pswdSettingsDn = [...parseDN('CN=Password Settings Container'), ...parseDN('CN=System'), ...rootDn];
    this.configurationDn = [...parseDN('CN=Configuration'), ...rootDn];
    this.directoryServiceDn = [...parseDN('CN=Directory Service'), ...parseDN('CN=Windows NT'), ...parseDN('CN=Services'), ...this.configurationDn];
    this.deletedObjectsDn = [...parseDN('CN=Deleted Objects'), ...rootDn];
    this.adminSdHolderDn = [...parseDN('CN=AdminSDHolder,CN=System'), ...rootDn];
    this.partitionsDn = [...parseDN('CN=Partitions'), ...this.configurationDn];
    this.rootKeysDn = [...parseDN('CN=Master Root Keys,CN=Group Key Distribution Service,CN=Services'), ...this.configurationDn];
    this.deletion = new DirectoryDeletion({
      tree: this.tree, container: this.deletedObjectsDn, recycleBinEnabled: () => this.isRecycleBinEnabled(), now: this.now,
    });
    this.sites = new SiteRegistry(this.tree);
    this.schema = new SchemaPartition(this.tree, this.schemaValidator);
    this.trustRegistry = new TrustRegistry(this.tree, dn => this.removeEntryAt(dn));
    this.rids = new RidAllocator({
      tree: this.tree, masterName: () => this.getDomainFsmoRoleOwner('RIDMaster'),
      controllerDn: (name) => this.cnDn(name, this.ouDn('Domain Controllers')),
      issuedRids: () => this.issuedRids(), objectGuid: (seed) => this.guidFrom(seed),
    });
    if (!opts.skipSeed) {
      // A shared validator (PRD §5 P8 — a child domain joining an existing
      // forest) is already seeded by its forest root; seeding again would
      // just hit harmless-but-noisy "already exists" errors.
      if (!opts.sharedSchemaValidator) seedDefaultSchema(this.schema);
      this.seedDefaults(adminPassword);
    }
  }

  private nextObjectGuid(): string {
    return this.guidFrom(String(++this.guidCounter));
  }

  private guidFrom(seed: string): string {
    return guidFromText(`${this.invocationId}:${seed}`);
  }

  exportSnapshot(): DirectorySnapshot {
    return {
      entries: this.tree.everyEntry().map((e) => ({
        dn: formatDN(e.dn),
        attributes: Object.fromEntries([...e.attributes].map(([k, v]) => [k, [...v]])),
        replMeta: e.replMeta,
      })),
      acls: [...this.acls].map(([dn, security]) => {
        const entry = this.tree.getByDn(parseDN(dn));
        return { dn, ...copiedSecurity(entry === null || hasObjectClass(entry, 'groupPolicyContainer') ? security : this.securityAt(entry)) };
      }),
      localUsn: this.localUsn,
      guidCounter: this.guidCounter,
      schema: { attributes: this.schema.listAttributes(), classes: this.schema.listObjectClasses() },
      highWatermark: [...this.inboundHighWatermark.usnByInvocationId],
    };
  }

  importSnapshot(delta: DirectoryDelta): void {
    for (const attribute of delta.schema.attributes) this.schema.newAttribute(attribute);
    for (const objectClass of delta.schema.classes) this.schema.newObjectClass(objectClass);
    const depth = (dn: string): number => parseDN(dn).length;
    for (const entry of withPoliciesNamedByGuid(delta.entries).sort((a, b) => depth(a.dn) - depth(b.dn))) {
      this.tree.restoreEntry(parseDN(entry.dn), withFileTimeInstants(entry.attributes), entry.replMeta);
    }
    for (const dn of [...delta.removedDns].sort((a, b) => depth(b) - depth(a))) this.tree.deleteEntry(parseDN(dn));
    for (const { dn, ...security } of delta.acls) this.acls.set(dn, copiedSecurity(security));
    for (const dn of delta.removedAcls) this.acls.delete(dn);
    if (delta.kdsRootKey) this.storeKdsRootKey(delta.kdsRootKey);
    for (const { name, scopes } of delta.optionalFeatureScopes ?? []) {
      const feature = findOptionalFeature(name);
      for (const scope of feature === null ? [] : scopes) this.markFeatureEnabled(feature, parseDN(scope));
    }
    if (delta.nextRid !== undefined) this.rids.adoptUnrecordedPosition(delta.nextRid, this.controllerRid());
    this.localUsn = Math.max(this.localUsn, delta.localUsn);
    this.guidCounter = Math.max(this.guidCounter, delta.guidCounter ?? 0);
    for (const [invocationId, usn] of delta.highWatermark ?? []) recordUsn(this.inboundHighWatermark, invocationId, usn);
  }

  // ─── Schema (PRD-Windows-Server-Advanced.md §5 P7) ─────────────────────

  newAttribute(schema: AttributeSchema): SchemaOpResult { return this.schema.newAttribute(schema); }
  newObjectClass(schema: ObjectClassSchema): SchemaOpResult { return this.schema.newObjectClass(schema); }
  listSchemaAttributes(): AttributeSchema[] { return this.schema.listAttributes(); }
  listSchemaObjectClasses(): ObjectClassSchema[] { return this.schema.listObjectClasses(); }
  /** The live schema validator — shared by reference across every domain of a forest (§5 P8). */
  getSchemaValidatorForSharing(): SchemaValidator { return this.schemaValidator; }

  // ─── Sites (PRD-Windows-Server-Advanced.md §5 P6) ──────────────────────

  newSite(name: string, description = ''): SiteOpResult { return this.sites.newSite(name, description); }
  /** `Set-ADReplicationSite -Identity <old> -Name <new>` — also repoints every DC whose `site` attribute (assignServerToSite, below) held the old name, since that's a plain string copy, not a DN reference the rename would otherwise fix up on its own. */
  renameSite(oldName: string, newName: string): SiteOpResult {
    const res = this.sites.renameSite(oldName, newName);
    if (!res.ok) return res;
    for (const dc of this.listDomainControllers()) {
      if (this.siteForDc(dc.name) === oldName) this.assignServerToSite(dc.name, newName);
    }
    return res;
  }
  private readonly localWriteListeners = new Set<() => void>();

  private takeLocalUsn(): number {
    const usn = ++this.localUsn;
    for (const listener of this.localWriteListeners) listener();
    return usn;
  }

  onLocalWrite(listener: () => void): () => void {
    this.localWriteListeners.add(listener);
    return () => { this.localWriteListeners.delete(listener); };
  }

  listSites(): SiteInfo[] { return this.sites.listSites(); }
  getSite(name: string): SiteInfo | null { return this.sites.getSite(name); }
  newSubnet(cidr: string, siteName: string, description = ''): SiteOpResult { return this.sites.newSubnet(cidr, siteName, description); }
  listSubnets(): SubnetInfo[] { return this.sites.listSubnets(); }
  /** The name of the site whose subnet contains `ip`, or null if none does (§2.2 scope — no fallback-site guessing). */
  siteForIp(ip: string): string | null { return this.sites.siteForIp(ip); }

  /** `New-ADReplicationSiteLink`/`Get`/`Set` — bookkeeping only, cost/frequency/schedule are stored and reported, never consulted to pace or route replication (PRD-Repadmin.md §0.2, same "no KCC" boundary as `/kcc`). */
  ensureDefaultSiteLink(): void { this.sites.ensureDefaultSiteLink(); }
  newSiteLink(
    name: string, sitesIncluded: string[],
    opts?: { cost?: number; replicationFrequencyInMinutes?: number; transport?: SiteLinkTransport; description?: string },
  ): SiteOpResult { return this.sites.newSiteLink(name, sitesIncluded, opts); }
  listSiteLinks(): SiteLinkInfo[] { return this.sites.listSiteLinks(); }
  getSiteLink(name: string): SiteLinkInfo | null { return this.sites.getSiteLink(name); }
  setSiteLink(
    name: string, patch: { cost?: number; replicationFrequencyInMinutes?: number; sitesIncluded?: string[]; description?: string },
  ): SiteOpResult { return this.sites.setSiteLink(name, patch); }

  /**
   * `Move-ADDirectoryServer -Identity <dc> -Site <site>` — explicit admin
   * override of a DC's site membership, independent of `siteForIp` (real
   * AD's own reason this cmdlet exists — see forest/sites.ts header).
   *
   * Stored as `site`/`ipAddress` attributes directly on the DC's own
   * computer-account entry (already reliably replicated — every
   * `Get-ADDomainController` test depends on that) rather than as a
   * separate `CN=Servers,CN=<site>,...` structural entry that would need
   * moving between sites: this simulator has no tombstone/deletion
   * replication (PRD-Repadmin.md §0.2 point 2 — permanent, not a gap to
   * close here), so a delete+add "move" would hard-delete on the
   * originating DC only, leaving a stale duplicate on every DC that
   * independently created its own copy (e.g. a DC's initial
   * self-assignment at promotion) — an attribute REPLACE on one
   * already-shared entry has no such split-brain failure mode.
   */
  assignServerToSite(dcName: string, siteName: string, ipAddress?: string, agent?: DirectoryAgentFacts): SiteOpResult {
    if (!this.sites.siteExists(siteName)) return { ok: false, message: `Cannot find a site named "${siteName}".` };
    const entry = this.findComputerEntry(dcName);
    if (!entry) return { ok: false, message: `Cannot find a domain controller named "${dcName}".` };
    const changes: Modification[] = [{ op: 'replace', type: 'site', values: [siteName] }];
    if (ipAddress) changes.push({ op: 'replace', type: 'ipAddress', values: [ipAddress] });
    if (agent) changes.push(...agentModifications(agent));
    this.tree.modifyEntry(entry.dn, changes);
    return { ok: true, message: '' };
  }

  /** The site `dcName` is explicitly assigned to (via promotion-time auto-assignment or `Move-ADDirectoryServer`), or `null` if never assigned. */
  siteForDc(dcName: string): string | null {
    return firstOf(this.findComputerEntry(dcName)?.attributes.get('site')) || null;
  }

  /** The IP address recorded for `dcName` at its last `assignServerToSite` call (§ above — a pragmatic stand-in for DNS, which isn't replicated between DCs here), or `null`. */
  ipForDc(dcName: string): string | null {
    return firstOf(this.findComputerEntry(dcName)?.attributes.get('ipaddress')) || null;
  }

  recordAgentOptions(dcName: string, options: number): void {
    const entry = this.findComputerEntry(dcName);
    if (entry) this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'options', values: [String(options)] }]);
  }

  agentFacts(dcName: string): Partial<DirectoryAgentFacts> {
    const attributes = this.findComputerEntry(dcName)?.attributes;
    const read = (name: string): string | undefined => firstOf(attributes?.get(name)) || undefined;
    const options = read('options');
    return {
      invocationId: read('invocationid'), operatingSystem: read('operatingsystem'), operatingSystemVersion: read('operatingsystemversion'),
      ...(options === undefined ? {} : { options: Number(options) }),
      namingContexts: attributes?.get('msds-hasmasterncs') ?? undefined,
    };
  }

  controllerObjectGuid(name: string): string | null {
    return firstOf(this.findComputerEntry(name)?.attributes.get('objectguid')) || null;
  }

  moveDirectoryServer(identity: string, siteName: string): DirOpResult {
    const dcName = identity.split('.')[0];
    if (!this.listDomainControllers().some(dc => dc.name.toLowerCase() === dcName.toLowerCase())) {
      return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    }
    return this.assignServerToSite(dcName, siteName);
  }

  setComputerAddress(name: string, ipAddress: string): boolean {
    const entry = this.findComputerEntry(name);
    if (!entry || firstOf(entry.attributes.get('ipaddress')) === ipAddress) return false;
    this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'ipAddress', values: [ipAddress] }]);
    return true;
  }

  clearComputerAddress(name: string): boolean {
    const entry = this.findComputerEntry(name);
    if (!entry || firstOf(entry.attributes.get('ipaddress')) === '') return false;
    this.tree.modifyEntry(entry.dn, [{ op: 'delete', type: 'ipAddress', values: [] }]);
    return true;
  }

  listComputerAddresses(): Array<{ name: string; ipAddress: string }> {
    return this.listComputers().flatMap((computer) => {
      const ipAddress = this.ipForDc(computer.name);
      return ipAddress === null ? [] : [{ name: computer.name, ipAddress }];
    });
  }

  /** The DC name whose recorded address is `ip`, or `null`. */
  dcForIp(ip: string): string | null {
    const dc = this.listDomainControllers().find(c => this.ipForDc(c.name) === ip);
    return dc?.name ?? null;
  }

  // ─── Trusts (PRD-Windows-Server-Advanced.md §5 P9) ─────────────────────

  addTrust(remoteRealm: string, direction: TrustDirection, transitive: boolean, interrealmKey: string, remoteNetbiosName?: string): TrustOpResult {
    return this.trustRegistry.addTrust(remoteRealm, direction, transitive, interrealmKey, remoteNetbiosName);
  }
  getTrust(remoteRealm: string): TrustRecord | null { return this.trustRegistry.getTrust(remoteRealm); }
  listTrusts(): TrustInfo[] { return this.trustRegistry.listTrusts(); }
  removeTrust(remoteRealm: string): TrustOpResult { return this.trustRegistry.removeTrust(remoteRealm); }
  resetTrustSecret(remoteRealm: string, newInterrealmKey: string): TrustOpResult { return this.trustRegistry.resetTrustSecret(remoteRealm, newInterrealmKey); }

  /** The domain root's DN — the default `New-GPLink -Target` for a domain-wide policy (Default Domain Policy). */
  getDomainDn(): string { return formatDN(this.tree.getRootDn()); }

  /** Kerberos realm name (RFC 4120 §6.1: the DNS domain name, uppercased) — used by `KdcSession`/`KerberosClient`. */
  getRealm(): string { return this.dnsName.toUpperCase(); }

  // ─── Domain-wide FSMO roles (RID/PDC Emulator/Infrastructure Master) ──
  //
  // Stored as real attributes on the domain root entry (`fSMORoleOwner`
  // isn't split per-role on the real root object, but this simulator has
  // no separate RID Manager/Infrastructure container objects to hang each
  // role on individually — three attributes on the one root entry is the
  // simplification). Being real attributes on a replicated entry, a role
  // transfer performed on one DC becomes visible on a replication partner
  // through the existing `replicateFrom`/`changedSince` pull, exactly
  // like any other attribute change — no separate FSMO propagation path.

  private static readonly FSMO_DOMAIN_ATTRS = {
    RIDMaster: 'fsmoRidMaster',
    PDCEmulator: 'fsmoPdcEmulator',
    InfrastructureMaster: 'fsmoInfrastructureMaster',
    SchemaMaster: 'fsmoSchemaMaster',
    DomainNamingMaster: 'fsmoDomainNamingMaster',
  } as const;

  /** Called once at `Install-ADDSForest` — all 3 domain-level roles start on the founding DC. */
  initializeDomainFsmoRoles(foundingDcHostname: string, roles: readonly FsmoRole[] = DOMAIN_FSMO_ROLES): void {
    const root = this.tree.getByDn(this.tree.getRootDn());
    if (!root) return;
    this.tree.modifyEntry(root.dn, roles.map(role => ({
      op: 'replace' as const, type: DirectoryStore.FSMO_DOMAIN_ATTRS[role], values: [foundingDcHostname],
    })));
  }

  getDomainFsmoRoleOwner(role: FsmoRole): string {
    const root = this.tree.getByDn(this.tree.getRootDn());
    return root ? firstOf(root.attributes.get(DirectoryStore.FSMO_DOMAIN_ATTRS[role].toLowerCase())) : '';
  }

  transferDomainFsmoRole(role: FsmoRole, newOwnerHostname: string): void {
    const root = this.tree.getByDn(this.tree.getRootDn());
    if (!root) return;
    this.tree.modifyEntry(root.dn, [{ op: 'replace', type: DirectoryStore.FSMO_DOMAIN_ATTRS[role], values: [newOwnerHostname] }]);
  }

  connectRidMaster(link: RidMasterLink): void { this.rids.connect(link); }

  isRidMaster(): boolean { return this.rids.isMaster(); }

  grantRidPool(request: RidPoolRequest): RidPool | null { return this.rids.grantPool(request); }

  /** The real DIT this store operates on — `LdapServerHandler` serves this same tree over TCP/389. */
  getTree(): DirectoryTree { return this.tree; }

  // ─── Multi-DC replication (PRD-Windows-Server-Advanced.md §5 P4) ──────

  getInvocationId(): string { return this.invocationId; }
  getLocalUsn(): number { return this.localUsn; }

  /** PRD-Repadmin.md P2: how far this DC has absorbed a specific partner's changes — `/showrepl`'s per-neighbor USN column. */
  highestKnownUsnFor(invocationId: string): number {
    return this.inboundHighWatermark.usnByInvocationId.get(invocationId) ?? 0;
  }

  /** The vector to send a replication partner: what this DC already knows, from itself and from every other DC it's absorbed via replication — so the partner only returns genuinely new objects. */
  getOutboundHighWatermark(): HighWatermarkVector {
    const vector = cloneHighWatermarkVector(this.inboundHighWatermark);
    recordUsn(vector, this.invocationId, this.localUsn);
    return vector;
  }

  /** Every local entry a partner requesting `partnerVector` hasn't seen yet. */
  changesSince(partnerVector: HighWatermarkVector): DirectoryEntry[] {
    return this.tree.changedSince(partnerVector);
  }

  /** Applies one entry pulled from a replication partner and advances this DC's record of how caught-up it is with that entry's originating DC. */
  applyReplicatedEntry(dn: string, attributes: Record<string, string[]>, stamp: EntryReplMeta): void {
    let parsed: DistinguishedName;
    try { parsed = parseDN(dn); } catch { return; }
    const isPolicy = (attributes.objectclass ?? []).some(name => name.toLowerCase() === 'grouppolicycontainer');
    const { [SECURITY_DESCRIPTOR]: descriptor, ...rest } = attributes;
    const applied = this.tree.applyReplicatedEntry(parsed, isPolicy ? attributes : rest, stamp);
    if (applied && !isPolicy && descriptor !== undefined) this.acls.set(formatDN(parsed).toLowerCase(), objectSecurityOf(descriptor[0], sid => sid));
    recordUsn(this.inboundHighWatermark, stamp.originatingInvocationId, stamp.originatingUsn);
  }

  private ouDn(name: string): DistinguishedName { return [...parseDN(`OU=${name}`), ...this.tree.getRootDn()]; }
  private cnDn(cn: string, containerDn: DistinguishedName): DistinguishedName { return [...parseDN(`CN=${cn}`), ...containerDn]; }
  private computerDn(name: string): DistinguishedName { return this.cnDn(name, this.computersOuDn); }

  private seedDefaults(adminPassword: string): void {
    this.tree.addEntry(this.usersOuDn, { objectClass: ['top', 'container'], cn: ['Users'] });
    this.tree.addEntry(this.computersOuDn, { objectClass: ['top', 'container'], cn: ['Computers'] });
    this.tree.addEntry(this.ouDn('Domain Controllers'), { objectClass: ['top', 'organizationalUnit'], ou: ['Domain Controllers'] });
    this.tree.addEntry([...parseDN('CN=System'), ...this.tree.getRootDn()], { objectClass: ['top', 'container'], cn: ['System'] });
    this.tree.addEntry(this.adminSdHolderDn, { objectClass: ['top', 'container'], cn: ['AdminSDHolder'] });
    this.rids.seedManager();
    this.tree.addEntry(this.policiesDn, { objectClass: ['top', 'container'], cn: ['Policies'] });
    const wmiPolicyDn = [...parseDN('CN=WMIPolicy,CN=System'), ...this.tree.getRootDn()];
    this.tree.addEntry(wmiPolicyDn, { objectClass: ['top', 'container'], cn: ['WMIPolicy'] });
    this.tree.addEntry(this.cnDn('SOM', wmiPolicyDn), { objectClass: ['top', 'container'], cn: ['SOM'] });
    this.tree.addEntry(this.pswdSettingsDn, { objectClass: ['top', 'container'], cn: ['Password Settings Container'] });
    this.tree.addEntry(this.configurationDn, { objectClass: ['top', 'container'], cn: ['Configuration'] });
    this.tree.addEntry(this.partitionsDn, { objectClass: ['top', 'container'], cn: ['Partitions'] });
    // Real AD's own crossRef object for this domain (`CN=<netbios>,CN=
    // Partitions,CN=Configuration,...`), carrying the NetBIOS↔DNS mapping
    // (`nETBIOSName`/`dnsRoot`) — queried over real LDAP by a remote DC
    // creating a trust with us (PRD-Wecutil.md's sibling gap fix,
    // WindowsServer.newADTrust §1.3 grounding) to learn our flat name for
    // its own 4769 `TargetDomainName` auditing, exactly as real cross-realm
    // Kerberos referral auditing does.
    this.publishPartition(this);
    this.tree.addEntry([...parseDN('CN=Services'), ...this.configurationDn], { objectClass: ['top', 'container'], cn: ['Services'] });
    this.tree.addEntry([...parseDN('CN=Windows NT'), ...parseDN('CN=Services'), ...this.configurationDn], { objectClass: ['top', 'container'], cn: ['Windows NT'] });
    this.tree.addEntry(this.directoryServiceDn, { objectClass: ['top', 'container'], cn: ['Directory Service'], tombstoneLifetime: [String(NEW_FOREST_TOMBSTONE_LIFETIME_DAYS)] });
    // Real AD always has this container, whether or not the Recycle Bin
    // optional feature is enabled (it also backs pre-2008-R2 tombstone
    // reanimation) — seeded unconditionally so `Enable-ADOptionalFeature`
    // only needs to flip the feature flag, not lazily create it.
    this.tree.addEntry(this.deletedObjectsDn, { objectClass: ['top', 'container'], cn: ['Deleted Objects'], isDeleted: ['TRUE'] });

    for (const spec of DEFAULT_CONTAINERS) {
      this.tree.addEntry(this.cnDn(spec.cn, this.tree.getRootDn()), {
        objectClass: ['top', spec.objectClass], cn: [spec.cn], ...(spec.description ? { description: [spec.description] } : {}),
      });
    }
    for (const spec of DEFAULT_GROUPS) {
      const containerDn = spec.container === 'Builtin' ? this.cnDn('Builtin', this.tree.getRootDn()) : this.usersOuDn;
      const sid = spec.sid.startsWith('S-') ? spec.sid : `${this.domainSidPrefix}-${spec.sid}`;
      this.createGroupEntry(spec.cn, 'Global', containerDn, 'Security', {
        attributes: { groupType: String(spec.groupType), objectSid: sid, description: spec.description },
      });
    }

    this.createUserEntry('Administrator', { rid: BUILT_IN_USER_RIDS.administrator, password: adminPassword, fullName: 'Administrator', containerDn: this.usersOuDn, attributes: { description: 'Built-in account for administering the computer/domain' } });
    this.createUserEntry('Guest', {
      rid: BUILT_IN_USER_RIDS.guest,
      password: '', fullName: 'Guest', containerDn: this.usersOuDn, enabled: false,
      attributes: { description: 'Built-in account for guest access to the computer/domain' },
    });
    for (const spec of DEFAULT_GROUPS) {
      for (const member of spec.members) this.addGroupMember(spec.cn, member);
    }
    this.addGroupMember('Domain Users', 'Administrator');
    const holder = this.tree.getByDn(this.adminSdHolderDn);
    if (holder !== null) this.secure(holder, { owner: `${this.domainSidPrefix}-${DOMAIN_ADMINS_RID}`, ...objectSecurityOf(protectedObjectDescriptor(), sid => this.trusteeAt(this.sidOfTrustee(directoryTrustee(sid)) ?? sid).trustee) });
    this.protectAdministrators();
  }

  private publishPartition(domain: ForestDomain): void {
    this.tree.addEntry(this.cnDn(domain.netbiosName, this.partitionsDn), {
      objectClass: ['top', 'crossRef'], cn: [domain.netbiosName], nETBIOSName: [domain.netbiosName], dnsRoot: [domain.dnsName],
    });
  }

  // ─── Organizational Units ───────────────────────────────────────────

  /** A real nested container DN (`OU=Child,OU=Parent,DC=...`) if `rawDn` names one that already exists, else `null` — real AD's `-Path` for OU/user/group creation, not just a leaf name under the domain root. */
  private resolveContainerDn(rawDn: string): DistinguishedName | null {
    try {
      const parsed = parseDN(rawDn);
      if (this.tree.getByDn(parsed)) return parsed;
    } catch { /* not a valid DN */ }
    return null;
  }

  /** `-Path`/`ou` container resolution shared by `newUser`/`newGroup`: a full nested DN first (real AD `-Path`), falling back to a bare OU name directly under the domain root for callers that only ever passed a leaf name. `undefined` input returns `fallback` unconditionally; a non-empty input that resolves to neither returns `null` (caller reports "not found"). */
  private resolveOuContainer(rawPathOrName: string | undefined, fallback: DistinguishedName): DistinguishedName | null {
    if (rawPathOrName === undefined) return fallback;
    const nested = this.resolveContainerDn(rawPathOrName);
    if (nested) return nested;
    const flat = this.ouDn(this.resolveIdentity(rawPathOrName));
    return this.tree.getByDn(flat) ? flat : null;
  }

  newOrgUnit(name: string, path?: string, opts: OrgUnitWriteOptions = {}): DirOpResult {
    const parentDn = path ? this.resolveContainerDn(path) : this.tree.getRootDn();
    if (!parentDn) return { ok: false, message: `Cannot find an object with identity: '${path}'.` };
    const dn = [...parseDN(`OU=${name}`), ...parentDn];
    const attributes: Record<string, string[]> = { objectClass: ['top', 'organizationalUnit'], ou: [name], name: [name] };
    for (const [ldap, value] of Object.entries(opts.attributes ?? {})) {
      if (value !== '') attributes[ldap] = [value];
    }
    const res = this.tree.addEntry(dn, attributes);
    if (!res.ok) return { ok: false, message: NAME_ALREADY_EXISTS };
    this.setOrgUnitProtection(dn, opts.protected !== false);
    return { ok: true, message: '' };
  }

  setOrgUnitAttributes(identity: string, attributes: Record<string, string>): DirOpResult {
    const entry = this.findOrgUnitEntry(this.resolveIdentity(identity)) ?? this.resolveTargetEntry(identity);
    if (!entry || !hasObjectClass(entry, 'organizationalUnit')) {
      return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    }
    this.writeAttributes(entry, attributes);
    return { ok: true, message: '' };
  }

  private writeAttributes(entry: DirectoryEntry, attributes: Record<string, string>): void {
    const changes = Object.entries(attributes).map(([type, value]): Modification =>
      (value === '' ? { op: 'delete', type, values: [] } : { op: 'replace', type, values: [value] }));
    if (changes.length > 0) this.tree.modifyEntry(entry.dn, changes);
  }

  setOrgUnitProtectionByIdentity(identity: string, protect: boolean): DirOpResult {
    const entry = this.findOrgUnitEntry(this.resolveIdentity(identity)) ?? this.resolveTargetEntry(identity);
    if (!entry || !hasObjectClass(entry, 'organizationalUnit')) {
      return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    }
    this.setOrgUnitProtection(entry.dn, protect);
    return { ok: true, message: '' };
  }

  removeOrgUnit(identity: string, ctx?: { recursive?: boolean }): DirOpResult {
    const entry = this.findOrgUnitEntry(this.resolveIdentity(identity)) ?? this.resolveTargetEntry(identity);
    if (!entry || !hasObjectClass(entry, 'organizationalUnit')) {
      return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    }
    const dnText = formatDN(entry.dn);
    if (this.deniedRight(dnText, 'Delete')) {
      return { ok: false, message: `Access is denied. The object ${dnText} is protected from accidental deletion.` };
    }
    const children = this.tree.allDescendants(entry.dn).filter(e => e.dn.length > entry.dn.length);
    if (children.length > 0 && ctx?.recursive !== true) {
      return { ok: false, message: 'The directory service can perform the requested operation only on a leaf object.' };
    }
    for (const child of [...children].sort((a, b) => b.dn.length - a.dn.length)) {
      if (this.deniedRight(formatDN(child.dn), 'Delete')) {
        return { ok: false, message: `Access is denied. The object ${formatDN(child.dn)} is protected from accidental deletion.` };
      }
    }
    for (const child of [...children].sort((a, b) => b.dn.length - a.dn.length)) this.deleteEntry(child);
    return this.deleteEntry(entry);
  }

  private setOrgUnitProtection(dn: DistinguishedName, protect: boolean): void {
    const own = formatDN(dn);
    const kept = (this.getAcl(own) ?? []).filter(ace => !isProtectionAce(ace));
    this.setAcl(own, protect ? [...kept, ...PROTECTION_OBJECT_RIGHTS.map(protectionAce)] : kept);
    if (dn.length <= this.tree.getRootDn().length) return;
    const parent = formatDN(dn.slice(1));
    const parentKept = (this.getAcl(parent) ?? []).filter(ace => !isProtectionAce(ace));
    const stillProtected = protect || this.tree.allDescendants(dn.slice(1))
      .some(child => child.dn.length === dn.length && this.deniedRight(formatDN(child.dn), 'Delete'));
    this.setAcl(parent, stillProtected ? [...parentKept, protectionAce(PROTECTION_PARENT_RIGHT)] : parentKept);
  }

  isOrgUnitProtected(dn: string): boolean { return this.deniedRight(dn, 'Delete'); }

  private findOrgUnitEntry(name: string): DirectoryEntry | null {
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'ou', value: name })
      .filter(e => hasObjectClass(e, 'organizationalUnit'));
    return entry ?? null;
  }

  getOrgUnit(name: string): AdOrgUnit | null {
    const entry = this.findOrgUnitEntry(name);
    return entry ? this.projectOrgUnit(entry) : null;
  }

  listOrgUnits(): AdOrgUnit[] {
    return this.tree.allDescendants(this.tree.getRootDn())
      .filter(e => hasObjectClass(e, 'organizationalUnit'))
      .map(e => this.projectOrgUnit(e));
  }

  private projectOrgUnit(entry: DirectoryEntry): AdOrgUnit {
    const properties: Record<string, string> = {};
    const known = new Set(['objectclass', 'ou', 'name', 'gplink']);
    for (const spec of OU_PROPERTIES) {
      known.add(spec.ldap.toLowerCase());
      const value = firstOf(entry.attributes.get(spec.ldap.toLowerCase()));
      if (value) properties[spec.parameter] = value;
    }
    for (const [ldap, values] of entry.attributes) {
      if (!known.has(ldap.toLowerCase()) && values.length > 0) {
        properties[this.tree.canonicalAttributeName(ldap)] = values[0];
      }
    }
    return {
      name: firstOf(entry.attributes.get('ou')), dn: formatDN(entry.dn),
      gpLinks: (entry.attributes.get('gplink') ?? []).map(v => decodeGpLink(v).gpoDn),
      properties, protectedFromAccidentalDeletion: this.isOrgUnitProtected(formatDN(entry.dn)),
    };
  }

  // ─── Group Policy Objects (PRD-Windows-Server.md §5 P10) ────────────

  newGpo(name: string, description = ''): DirOpResult {
    if (this.findGpoEntry(name)) return { ok: false, message: `A GPO named "${name}" already exists.` };
    const cn = `{${gpoIdOf(name, this.nextObjectGuid())}}`;
    const res = this.tree.addEntry(this.cnDn(cn, this.policiesDn), {
      objectClass: ['top', 'container', 'groupPolicyContainer'],
      cn: [cn], displayName: [name],
      ...(description ? { description: [description] } : {}),
      versionNumber: ['0'], whenCreated: [this.now().toISOString()], whenChanged: [this.now().toISOString()],
    });
    return res;
  }

  private findGpoEntry(name: string): DirectoryEntry | null {
    return this.tree.allDescendants(this.policiesDn).find(entry =>
      hasObjectClass(entry, 'groupPolicyContainer') && firstOf(entry.attributes.get('displayname')).toLowerCase() === name.toLowerCase()) ?? null;
  }

  getGpo(name: string): Gpo | null {
    const entry = this.findGpoEntry(name);
    return entry ? this.projectGpo(entry) : null;
  }

  listGpos(): Gpo[] {
    return this.tree.allDescendants(this.policiesDn)
      .filter(e => hasObjectClass(e, 'groupPolicyContainer'))
      .map(e => this.projectGpo(e));
  }

  private projectGpo(entry: DirectoryEntry): Gpo {
    const accountPolicyJson = firstOf(entry.attributes.get('gpoaccountpolicy'));
    const logonBannerJson = firstOf(entry.attributes.get('gpologonbanner'));
    const startupScript = firstOf(entry.attributes.get('gpostartupscript'));
    const auditPolicyJson = firstOf(entry.attributes.get('gpoauditpolicy'));
    const registryPolicyJson = firstOf(entry.attributes.get('gporegistrypolicy'));
    const gpoDn = formatDN(entry.dn);
    return {
      id: /^\{(.+)\}$/.exec(firstOf(entry.attributes.get('cn')))?.[1] ?? gpoIdOf(firstOf(entry.attributes.get('displayname')), firstOf(entry.attributes.get('objectguid'))),
      createdAt: firstOf(entry.attributes.get('whencreated')),
      modifiedAt: firstOf(entry.attributes.get('whenchanged')),
      versions: decodeGpoVersion(Number(firstOf(entry.attributes.get('versionnumber'))) || 0),
      description: firstOf(entry.attributes.get('description')),
      name: firstOf(entry.attributes.get('displayname')),
      flags: Number(firstOf(entry.attributes.get('flags'))) || 0,
      wmiFilter: this.wmiFilterAt(wmiFilterIdOf(firstOf(entry.attributes.get('gpcwqlfilter'))) ?? '')?.name ?? '',
      links: this.tree.allDescendants(this.tree.getRootDn())
        .filter(e => (e.attributes.get('gplink') ?? []).some(v => decodeGpLink(v).gpoDn.toLowerCase() === gpoDn.toLowerCase()))
        .map(e => formatDN(e.dn)),
      settings: {
        accountPolicy: accountPolicyJson ? JSON.parse(accountPolicyJson) : undefined,
        logonBanner: logonBannerJson ? JSON.parse(logonBannerJson) : undefined,
        startupScript: startupScript || undefined,
        auditPolicy: auditPolicyJson ? JSON.parse(auditPolicyJson) : undefined,
        registryPolicy: registryPolicyJson ? JSON.parse(registryPolicyJson) : undefined,
      },
    };
  }

  setGpoSettings(name: string, settings: GpoSettings): DirOpResult {
    const entry = this.findGpoEntry(name);
    if (!entry) return { ok: false, message: `Cannot find a GPO with name "${name}".` };
    const changes: { op: 'replace'; type: string; values: string[] }[] = [];
    if (settings.accountPolicy !== undefined) changes.push({ op: 'replace', type: 'gpoAccountPolicy', values: [JSON.stringify(settings.accountPolicy)] });
    if (settings.logonBanner !== undefined) changes.push({ op: 'replace', type: 'gpoLogonBanner', values: [JSON.stringify(settings.logonBanner)] });
    if (settings.startupScript !== undefined) changes.push({ op: 'replace', type: 'gpoStartupScript', values: [settings.startupScript] });
    if (settings.auditPolicy !== undefined) changes.push({ op: 'replace', type: 'gpoAuditPolicy', values: [JSON.stringify(settings.auditPolicy)] });
    if (settings.registryPolicy !== undefined) changes.push({ op: 'replace', type: 'gpoRegistryPolicy', values: [JSON.stringify(settings.registryPolicy)] });
    const version = Number(firstOf(entry.attributes.get('versionnumber'))) || 0;
    changes.push({ op: 'replace', type: 'versionNumber', values: [String(nextGpoVersion(version, settingsScope(settings, this.projectGpo(entry).settings)))] });
    changes.push({ op: 'replace', type: 'whenChanged', values: [this.now().toISOString()] });
    this.tree.modifyEntry(entry.dn, changes);
    return { ok: true, message: '' };
  }

  /** `Set-GPRegistryValue` — records/updates one registry-based policy entry on a GPO (keyed by key+valueName), applied into the target's registry hive by `gpupdate` (PRD-Windows-Server.md §5 P10). */
  setGpRegistryValue(gpoName: string, entryPatch: GpoRegistryValue): DirOpResult {
    const gpo = this.getGpo(gpoName);
    if (!gpo) return { ok: false, message: `Cannot find a GPO with name "${gpoName}".` };
    const invalid = gpRegistryValueProblem(entryPatch);
    if (invalid) return { ok: false, message: invalid };
    entryPatch = { ...entryPatch, type: canonicalGpRegistryType(entryPatch.type) ?? entryPatch.type };
    const existing = gpo.settings.registryPolicy ?? [];
    const idx = existing.findIndex(e => normalisedPolicyKey(e.key) === normalisedPolicyKey(entryPatch.key) && e.valueName.toLowerCase() === entryPatch.valueName.toLowerCase());
    const next = [...existing];
    if (idx >= 0) next[idx] = entryPatch; else next.push(entryPatch);
    return this.setGpoSettings(gpoName, { registryPolicy: next });
  }

  /** `New-GPLink` — links a GPO to a domain or OU DN (`gPLink`, RFC-faithful attribute name — real AD stores an ordered, precedence-flagged list encoded as a trailing options bitmask on each link string; this simulator mirrors that shape (`<gpoDn>;linkEnabled=..;enforced=..;order=..`) instead of a bare DN, so `-LinkEnabled`/`-Enforced`/`-Order` round-trip through `Get-GPInheritance`). */
  newGPLink(gpoName: string, targetDn: string, opts?: { linkEnabled?: boolean; enforced?: boolean; order?: number }): DirOpResult {
    const gpo = this.findGpoEntry(gpoName);
    if (!gpo) return { ok: false, message: `Cannot find a GPO with name "${gpoName}".` };
    const targetEntry = this.resolveTargetEntry(targetDn);
    if (!targetEntry) return { ok: false, message: `Cannot find an object with distinguished name: '${targetDn}'.` };
    const gpoDn = formatDN(gpo.dn);
    const existingLinks = targetEntry.attributes.get('gplink') ?? [];
    if (existingLinks.some(v => decodeGpLink(v).gpoDn.toLowerCase() === gpoDn.toLowerCase())) {
      return { ok: false, message: `The GPO "${gpoName}" is already linked to '${targetDn}'.` };
    }
    const lowest = existingLinks.length + 1;
    const link = { gpoDn, linkEnabled: opts?.linkEnabled ?? true, enforced: opts?.enforced ?? false, order: lowest };
    const placed = placeGpLink(existingLinks.map(decodeGpLink), link, opts?.order ?? lowest);
    this.tree.modifyEntry(targetEntry.dn, [{ op: 'replace', type: 'gPLink', values: placed }]);
    return { ok: true, message: '' };
  }

  /** `Set-GPLink` — updates the link options (`-LinkEnabled`/`-Enforced`/`-Order`) of an EXISTING link between a GPO and a target; fields omitted from `opts` keep their current value. */
  setGpLink(gpoName: string, targetDn: string, opts: { linkEnabled?: boolean; enforced?: boolean; order?: number }): DirOpResult {
    const gpo = this.findGpoEntry(gpoName);
    if (!gpo) return { ok: false, message: `Cannot find a GPO with name "${gpoName}".` };
    const targetEntry = this.resolveTargetEntry(targetDn);
    if (!targetEntry) return { ok: false, message: `Cannot find an object with distinguished name: '${targetDn}'.` };
    const gpoDn = formatDN(gpo.dn).toLowerCase();
    const links = targetEntry.attributes.get('gplink') ?? [];
    const idx = links.findIndex(v => decodeGpLink(v).gpoDn.toLowerCase() === gpoDn);
    if (idx < 0) return { ok: false, message: `The GPO "${gpoName}" is not linked to '${targetDn}'.` };
    const current = decodeGpLink(links[idx]);
    const others = links.filter((_, position) => position !== idx).map(decodeGpLink);
    const next = placeGpLink(others, {
      ...current, linkEnabled: opts.linkEnabled ?? current.linkEnabled, enforced: opts.enforced ?? current.enforced,
    }, opts.order ?? current.order);
    this.tree.modifyEntry(targetEntry.dn, [{ op: 'replace', type: 'gPLink', values: next }]);
    return { ok: true, message: '' };
  }

  resultantSetOfPolicy(computerName?: string, userSam?: string, target?: PolicyTarget): GroupPolicyResult {
    const rootDn = formatDN(this.tree.getRootDn());
    const computer = computerName ? this.findComputerEntry(computerName) : null;
    const user = userSam ? this.findUserEntry(userSam) : null;
    return resolveGroupPolicy(
      this.gpoReader(),
      computer ? containerChain(formatDN(computer.dn), rootDn) : [rootDn],
      user ? containerChain(formatDN(user.dn), rootDn) : undefined,
      target,
    );
  }

  policySubjects(computerName: string, userSam?: string): { computerDn: string | null; userDn: string | null } {
    const computer = this.findComputerEntry(computerName);
    const user = userSam ? this.findUserEntry(userSam) : null;
    return { computerDn: computer ? formatDN(computer.dn) : null, userDn: user ? formatDN(user.dn) : null };
  }

  private gpoEntryAt(dn: string): DirectoryEntry | null {
    try { return this.tree.getByDn(parseDN(dn)); } catch { return null; }
  }

  private gpoReader(): GpoContainerReader {
    return {
      gpLinks: dn => this.gpoEntryAt(dn)?.attributes.get('gplink') ?? [],
      inheritanceBlocked: dn => firstOf(this.gpoEntryAt(dn)?.attributes.get('gpoptions')) === '1',
      readGpo: dn => {
        const entry = this.gpoEntryAt(dn);
        if (!entry) return null;
        const gpo = this.projectGpo(entry);
        return {
          name: gpo.name, settings: gpo.settings, flags: gpo.flags, security: this.gpoSecurity(entry),
          wmiFilter: firstOf(entry.attributes.get('gpcwqlfilter')),
        };
      },
      readWmiFilter: filterId => this.wmiFilterAt(filterId),
    };
  }

  private wmiFilterDn(filterId: string): string {
    return `CN=${filterId},CN=SOM,CN=WMIPolicy,CN=System,${formatDN(this.tree.getRootDn())}`;
  }

  private wmiFilterAt(filterId: string): GpoWmiFilter | null {
    const entry = filterId === '' ? null : this.gpoEntryAt(this.wmiFilterDn(filterId));
    return entry === null ? null : { name: firstOf(entry.attributes.get('mswmi-name')), queries: firstOf(entry.attributes.get('mswmi-parm2')) };
  }

  protected gpoSecurity(entry: DirectoryEntry): string {
    return firstOf(entry.attributes.get('ntsecuritydescriptor')) || defaultGpoSecurity(this.domainSidPrefix);
  }

  protected changeGpo(name: string, type: string, value: string): DirOpResult {
    const entry = this.findGpoEntry(name);
    if (!entry) return { ok: false, message: `A GPO with the name "${name}" cannot be found.` };
    this.tree.modifyEntry(entry.dn, [
      { op: 'replace', type, values: value === '' ? [] : [value] }, { op: 'replace', type: 'whenChanged', values: [this.now().toISOString()] },
    ]);
    return { ok: true, message: '' };
  }

  setGpoFlags(name: string, flags: number): DirOpResult { return this.changeGpo(name, 'flags', String(flags)); }

  setGpoWmiFilter(name: string, filterName: string): DirOpResult {
    if (filterName === '') return this.changeGpo(name, 'gPCWQLFilter', '');
    const filter = this.tree.allDescendants(this.tree.getRootDn()).find(entry =>
      hasObjectClass(entry, 'msWMI-Som') && firstOf(entry.attributes.get('mswmi-name')).toLowerCase() === filterName.toLowerCase());
    if (!filter) return { ok: false, message: `Cannot find an object with identity: '${filterName}'.` };
    return this.changeGpo(name, 'gPCWQLFilter', wmiFilterReference(this.dnsName, firstOf(filter.attributes.get('mswmi-id')) || firstOf(filter.attributes.get('cn'))));
  }

  gpoPermissions(name: string): GpoPermissionInfo[] | null {
    const entry = this.findGpoEntry(name);
    if (!entry) return null;
    return gpoTrustees(this.gpoSecurity(entry)).map(({ sid, permission }) => ({ ...this.trusteeAt(sid), permission }))
      .sort((a, b) => (a.trustee.toLowerCase() < b.trustee.toLowerCase() ? -1 : 1));
  }

  setGpoPermission(name: string, trustee: { name: string; type: string }, level: GpoPermissionLevel, replace: boolean): DirOpResult {
    const entry = this.findGpoEntry(name);
    if (!entry) return { ok: false, message: `A GPO with the name "${name}" cannot be found.` };
    const sid = this.trusteeSid(trustee.name, trustee.type);
    if (sid === null) return { ok: false, message: `Cannot find an object with identity: '${trustee.name}'.` };
    const security = this.gpoSecurity(entry);
    const next = withGpoPermission(security, sid, level, replace);
    return next === security ? { ok: true, message: '' } : this.changeGpo(name, 'nTSecurityDescriptor', next);
  }

  protected trusteeAt(sid: string): Omit<GpoPermissionInfo, 'permission'> {
    const wellKnown = DIRECTORY_WELL_KNOWN_TRUSTEES.find(([, known]) => known === sid);
    if (wellKnown !== undefined) return { trustee: wellKnown[0], sid, trusteeType: 'WellKnownGroup' };
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'objectSid', value: sid });
    if (!entry) return { trustee: sid, sid, trusteeType: 'Unknown' };
    const type = hasObjectClass(entry, 'group') ? 'Group' : hasObjectClass(entry, 'computer') ? 'Computer' : 'User';
    return { trustee: firstOf(entry.attributes.get('samaccountname')), sid, trusteeType: type };
  }

  protected trusteeSid(name: string, type: string): string | null {
    const leaf = name.slice(name.lastIndexOf('\\') + 1).toLowerCase();
    const wellKnown = DIRECTORY_WELL_KNOWN_TRUSTEES.find(([known]) => known.slice(known.lastIndexOf('\\') + 1).toLowerCase() === leaf);
    if (wellKnown !== undefined && (type === '' || type.toLowerCase() === 'group')) return wellKnown[1];
    const names = type === '' || type.toLowerCase() === 'computer' ? [leaf, `${leaf.replace(/\$$/, '')}$`] : [leaf];
    for (const value of names) {
      const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value });
      const sid = entry ? firstOf(entry.attributes.get('objectsid')) : '';
      if (sid !== '' && (type === '' || this.trusteeAt(sid).trusteeType.toLowerCase() === type.toLowerCase())) return sid;
    }
    return null;
  }

  private linkHolders(gpoDn: string): DirectoryEntry[] {
    const wanted = gpoDn.toLowerCase();
    return this.tree.allDescendants(this.tree.getRootDn())
      .filter(e => (e.attributes.get('gplink') ?? []).some(v => decodeGpLink(v).gpoDn.toLowerCase() === wanted));
  }

  /** `Remove-GPO` — deletes the GPO and, unless `keepLinks`, every link to it in this domain. */
  removeGpo(name: string, keepLinks = false): DirOpResult {
    const gpo = this.findGpoEntry(name);
    if (!gpo) return { ok: false, message: `A GPO with the name "${name}" cannot be found.` };
    const gpoDn = formatDN(gpo.dn);
    for (const holder of keepLinks ? [] : this.linkHolders(gpoDn)) {
      const kept = encodeGpLinksInOrder(orderedGpLinks((holder.attributes.get('gplink') ?? []).map(decodeGpLink).filter(link => link.gpoDn.toLowerCase() !== gpoDn.toLowerCase())));
      this.tree.modifyEntry(holder.dn, [{ op: 'replace', type: 'gPLink', values: kept }]);
    }
    return this.deleteEntry(gpo);
  }

  /** `Rename-GPO` — renames the container and rewrites every link that names it. */
  renameGpo(name: string, newName: string): DirOpResult {
    if (!this.findGpoEntry(name)) return { ok: false, message: `A GPO with the name "${name}" cannot be found.` };
    if (this.findGpoEntry(newName)) return { ok: false, message: `A GPO with the name "${newName}" already exists.` };
    return this.changeGpo(name, 'displayName', newName);
  }

  /** `Remove-GPLink` — drops the link between a GPO and one container, leaving the GPO. */
  removeGpLink(gpoName: string, targetDn: string): DirOpResult {
    const gpo = this.findGpoEntry(gpoName);
    if (!gpo) return { ok: false, message: `A GPO with the name "${gpoName}" cannot be found.` };
    const target = this.resolveTargetEntry(targetDn);
    if (!target) return { ok: false, message: `Cannot find an object with distinguished name: '${targetDn}'.` };
    const gpoDn = formatDN(gpo.dn).toLowerCase();
    const links = target.attributes.get('gplink') ?? [];
    const kept = encodeGpLinksInOrder(orderedGpLinks(links.map(decodeGpLink).filter(link => link.gpoDn.toLowerCase() !== gpoDn)));
    if (kept.length === links.length) return { ok: false, message: `The GPO "${gpoName}" is not linked to '${targetDn}'.` };
    this.tree.modifyEntry(target.dn, [{ op: 'replace', type: 'gPLink', values: kept }]);
    return { ok: true, message: '' };
  }

  /** `Get-GPRegistryValue` — every value a GPO sets under `key` (all of its values when `valueName` is empty). */
  getGpRegistryValues(gpoName: string, key: string, valueName: string): GpoRegistryValue[] | null {
    const gpo = this.getGpo(gpoName);
    if (!gpo) return null;
    const wantedKey = normalisedPolicyKey(key);
    return (gpo.settings.registryPolicy ?? []).filter(e =>
      normalisedPolicyKey(e.key) === wantedKey && (valueName === '' || e.valueName.toLowerCase() === valueName.toLowerCase()));
  }

  /** `Remove-GPRegistryValue` — removes one value, or every value under `key` when `valueName` is empty. */
  removeGpRegistryValue(gpoName: string, key: string, valueName: string): DirOpResult {
    const gpo = this.getGpo(gpoName);
    if (!gpo) return { ok: false, message: `A GPO with the name "${gpoName}" cannot be found.` };
    const doomed = this.getGpRegistryValues(gpoName, key, valueName) ?? [];
    if (doomed.length === 0) return { ok: false, message: `The following Group Policy registry setting was not found: ${key}${valueName ? `\\${valueName}` : ''}` };
    const identity = (e: GpoRegistryValue): string => `${normalisedPolicyKey(e.key)}|${e.valueName.toLowerCase()}`;
    const doomedIdentities = new Set(doomed.map(identity));
    const kept = (gpo.settings.registryPolicy ?? []).filter(e => !doomedIdentities.has(identity(e)));
    return this.setGpoSettings(gpoName, { registryPolicy: kept });
  }

  setGpInheritance(targetDn: string, blocked: boolean): DirOpResult {
    const entry = this.resolveTargetEntry(targetDn);
    if (!entry) return { ok: false, message: `Cannot find an object with distinguished name: '${targetDn}'.` };
    this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'gPOptions', values: [blocked ? '1' : '0'] }]);
    return { ok: true, message: '' };
  }

  private linkInfo(link: ReturnType<typeof decodeGpLink>, target: string): GpoLinkInfo {
    const gpoEntry = this.gpoEntryAt(link.gpoDn);
    return {
      gpoId: gpoEntry ? this.projectGpo(gpoEntry).id : '', displayName: gpoEntry ? firstOf(gpoEntry.attributes.get('displayname')) : link.gpoDn,
      gpoDn: link.gpoDn, enabled: link.linkEnabled, enforced: link.enforced, order: link.order, target,
    };
  }

  getGpInheritance(targetDn: string): GpInheritanceInfo | null {
    const entry = this.resolveTargetEntry(targetDn);
    if (!entry) return null;
    const links = entry.attributes.get('gplink') ?? [];
    return {
      dn: formatDN(entry.dn),
      containerType: hasObjectClass(entry, 'organizationalUnit') ? 'OU' : 'Domain',
      gpoInheritanceBlocked: firstOf(entry.attributes.get('gpoptions')) === '1',
      gpoLinks: orderedGpLinks(links.map(decodeGpLink)).map(decoded => this.linkInfo(decoded, formatDN(entry.dn))),
      inheritedGpoLinks: effectiveGpLinks(this.gpoReader(), containerChain(`CN=,${formatDN(entry.dn)}`, formatDN(this.tree.getRootDn())))
        .map(({ link, container }, index) => ({ ...this.linkInfo(link, container), order: index + 1 })),
    };
  }

  // ─── Password policy: Default Domain Policy + Fine-Grained (PSO) ────
  //
  // The Default Domain Password Policy is real Windows Server's own
  // account-policy settings on the "Default Domain Policy" GPO — not a
  // separate store, matching where real AD actually keeps it (Computer
  // Configuration > Windows Settings > Security Settings > Account
  // Policies). FGPPs (`msDS-PasswordSettings`) are real entries under a
  // "Password Settings Container" sibling of the Policies container,
  // replicating like any other object; each PSO's settings blob reuses
  // the same `GpoAccountPolicy` shape as the domain policy's.

  getDefaultDomainPasswordPolicy(): GpoAccountPolicy {
    return this.getGpo('Default Domain Policy')?.settings.accountPolicy ?? {};
  }

  setDefaultDomainPasswordPolicy(patch: GpoAccountPolicy): DirOpResult {
    const gpo = this.getGpo('Default Domain Policy');
    if (!gpo) return { ok: false, message: 'Cannot find the Default Domain Policy GPO.' };
    return this.setGpoSettings('Default Domain Policy', { accountPolicy: { ...gpo.settings.accountPolicy, ...patch } });
  }

  private findPsoEntry(name: string): DirectoryEntry | null {
    return this.tree.getByDn(this.cnDn(name, this.pswdSettingsDn));
  }

  newFineGrainedPasswordPolicy(name: string, precedence: number, settings: GpoAccountPolicy, description?: string): DirOpResult {
    const res = this.tree.addEntry(this.cnDn(name, this.pswdSettingsDn), {
      objectClass: ['top', 'msDS-PasswordSettings'],
      cn: [name],
      'msDS-PasswordSettingsPrecedence': [String(precedence)],
      'msDS-PSOSettings': [JSON.stringify(settings)],
      ...(description ? { description: [description] } : {}),
    });
    return res.ok ? { ok: true, message: '' } : { ok: false, message: `A password settings object named "${name}" already exists.` };
  }

  getFineGrainedPasswordPolicy(name: string): AdFineGrainedPasswordPolicy | null {
    const entry = this.findPsoEntry(name);
    return entry ? this.projectPso(entry) : null;
  }

  listFineGrainedPasswordPolicies(): AdFineGrainedPasswordPolicy[] {
    return this.tree.allDescendants(this.pswdSettingsDn).filter(e => hasObjectClass(e, 'msDS-PasswordSettings')).map(e => this.projectPso(e));
  }

  private projectPso(entry: DirectoryEntry): AdFineGrainedPasswordPolicy {
    const settingsJson = firstOf(entry.attributes.get('msds-psosettings'));
    return {
      name: firstOf(entry.attributes.get('cn')),
      precedence: Number(firstOf(entry.attributes.get('msds-passwordsettingsprecedence')) || '0'),
      description: firstOf(entry.attributes.get('description')),
      settings: settingsJson ? JSON.parse(settingsJson) as GpoAccountPolicy : {},
    };
  }

  /** `Add-ADFineGrainedPasswordPolicySubject` — subjects may be users or groups (real AD's `msDS-PSOAppliesTo` accepts either). */
  addFineGrainedPasswordPolicySubject(name: string, subjectSams: string[]): DirOpResult {
    const entry = this.findPsoEntry(name);
    if (!entry) return { ok: false, message: `Cannot find a password settings object with identity: '${name}'.` };
    const dns: string[] = [];
    for (const sam of subjectSams) {
      const subject = this.findUserEntry(sam) ?? this.findGroupEntry(sam);
      if (!subject) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
      dns.push(formatDN(subject.dn));
    }
    this.tree.modifyEntry(entry.dn, [{ op: 'add', type: 'msDS-PSOAppliesTo', values: dns }]);
    return { ok: true, message: '' };
  }

  listFineGrainedPasswordPolicySubjects(name: string): string[] {
    const entry = this.findPsoEntry(name);
    if (!entry) return [];
    return (entry.attributes.get('msds-psoappliesto') ?? []).map(dnStr => this.samOfDn(dnStr)).filter((s): s is string => s !== null);
  }

  /**
   * `Get-ADUserResultantPasswordPolicy` — the PSO with the LOWEST
   * Precedence among every PSO the user is a subject of, directly or via
   * group membership (real AD's own tie-breaking rule). Null when no PSO
   * applies — the Default Domain Policy governs implicitly, matching
   * real AD returning nothing in that case rather than that policy
   * itself.
   */
  getResultantPasswordPolicy(userSam: string): AdFineGrainedPasswordPolicy | null {
    const user = this.findUserEntry(userSam);
    const applied = user ? this.resultantPsoEntry(user) : null;
    return applied ? this.projectPso(applied) : null;
  }

  private resultantPsoEntry(user: DirectoryEntry): DirectoryEntry | null {
    const userDn = formatDN(user.dn).toLowerCase();
    const groupDns = new Set((user.attributes.get('memberof') ?? []).map(d => d.toLowerCase()));
    const applicable = this.listPsoEntries().filter(entry => {
      const subjects = entry.attributes.get('msds-psoappliesto') ?? [];
      return subjects.some(dn => dn.toLowerCase() === userDn || groupDns.has(dn.toLowerCase()));
    });
    if (applicable.length === 0) return null;
    applicable.sort((a, b) =>
      Number(firstOf(a.attributes.get('msds-passwordsettingsprecedence'))) - Number(firstOf(b.attributes.get('msds-passwordsettingsprecedence'))));
    return applicable[0];
  }

  private listPsoEntries(): DirectoryEntry[] {
    return this.tree.allDescendants(this.pswdSettingsDn).filter(e => hasObjectClass(e, 'msDS-PasswordSettings'));
  }

  // ─── Users ──────────────────────────────────────────────────────────

  newUser(sam: string, opts: { password: string; fullName?: string; ou?: string; enabled?: boolean; department?: string; title?: string; emailAddress?: string; passwordNeverExpires?: boolean } & UserWriteOptions): DirOpResult {
    const containerDn = this.resolveOuContainer(opts.ou, this.usersOuDn);
    if (!containerDn) {
      return { ok: false, message: `Cannot find an object with identity: '${opts.ou}'.` };
    }
    const res = this.createUserEntry(sam, {
      password: opts.password, fullName: opts.fullName ?? '', containerDn, enabled: opts.enabled,
      department: opts.department, title: opts.title, emailAddress: opts.emailAddress,
      passwordNeverExpires: opts.passwordNeverExpires,
      commonName: opts.commonName,
      attributes: opts.attributes, flags: opts.flags, spns: opts.spns,
      accountExpires: opts.accountExpires, changePasswordAtLogon: opts.changePasswordAtLogon,
    });
    if (!res.ok) return res;
    if (opts.cannotChangePassword) this.setCannotChangePassword(sam, true);
    this.joinDefaultGroup('Domain Users', sam);
    return { ok: true, message: '' };
  }

  protected joinDefaultGroup(groupSam: string, sam: string): void {
    this.addGroupMember(groupSam, sam);
  }

  private sidOf(rid: number): string { return `${this.domainSidPrefix}-${rid}`; }

  private nextObjectSid(): string | null {
    const rid = this.rids.takeRid();
    return rid === null ? null : this.sidOf(rid);
  }

  private controllerRid(): number {
    const sid = this.servedController === null ? undefined : this.getComputer(this.servedController)?.sid;
    return sid ? ridOf(sid) : 0;
  }

  private issuedRids(): number[] {
    return this.tree.everyEntry()
      .map((entry) => firstOf(entry.attributes.get('objectsid')))
      .filter((sid) => sid.startsWith(`${this.domainSidPrefix}-`))
      .map(ridOf);
  }

  private createUserEntry(sam: string, opts: { rid?: number; password: string; fullName: string; containerDn: DistinguishedName; enabled?: boolean; department?: string; title?: string; emailAddress?: string; passwordNeverExpires?: boolean } & UserWriteOptions): DirOpResult {
    const enabled = opts.enabled ?? true;
    let uac = enabled ? USER_ACCOUNT_CONTROL.NORMAL_ACCOUNT : USER_ACCOUNT_CONTROL.NORMAL_ACCOUNT | USER_ACCOUNT_CONTROL.ACCOUNTDISABLE;
    if (opts.passwordNeverExpires) uac |= USER_ACCOUNT_CONTROL.DONT_EXPIRE_PASSWORD;
    for (const spec of USER_FLAGS) {
      const wanted = opts.flags?.[spec.parameter];
      if (wanted !== undefined) uac = applyUserFlag(uac, spec, wanted);
    }
    const attributes: Record<string, string[]> = compact({
      objectClass: ['top', 'person', 'organizationalPerson', 'user'],
      cn: [opts.commonName || sam],
      name: [opts.commonName || sam],
      sAMAccountName: [sam],
      userPrincipalName: [`${sam}@${this.dnsName}`],
      objectSid: opts.rid === undefined ? [] : [this.sidOf(opts.rid)],
      userAccountControl: [String(uac)],
      userPassword: [opts.password],
      displayName: opts.fullName ? [opts.fullName] : [],
      department: opts.department ? [opts.department] : [],
      title: opts.title ? [opts.title] : [],
      mail: opts.emailAddress ? [opts.emailAddress] : [],
      pwdLastSet: [opts.changePasswordAtLogon ? '0' : fileTimeValue(this.now())],
      whenCreated: [this.now().toISOString()],
      accountExpires: [opts.accountExpires ?? NEVER_EXPIRES],
      servicePrincipalName: opts.spns ?? [],
    });
    for (const [ldap, value] of Object.entries(opts.attributes ?? {})) {
      if (value !== '') attributes[ldap] = [value];
    }
    return creationOutcome(this.tree.addEntry(this.cnDn(opts.commonName || sam, opts.containerDn), attributes));
  }

  setCannotChangePassword(identity: string, blocked: boolean): DirOpResult {
    const entry = this.findUserEntry(this.resolveIdentity(identity));
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    const dn = formatDN(entry.dn);
    const kept = (this.getAcl(dn) ?? []).filter(ace => !isCannotChangePasswordAce(ace));
    this.setAcl(dn, blocked ? [...kept, ...CHANGE_PASSWORD_TRUSTEES.map(cannotChangePasswordAce)] : kept);
    return { ok: true, message: '' };
  }

  cannotChangePassword(dn: string): boolean {
    return (this.getAcl(dn) ?? []).some(isCannotChangePasswordAce);
  }

  private findUserEntry(sam: string): DirectoryEntry | null {
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam })
      .filter(e => hasObjectClass(e, 'user') && !hasObjectClass(e, 'computer'));
    return entry ?? null;
  }

  getUser(sam: string): AdUser | null {
    this.expireMemberships();
    const entry = this.findUserEntry(sam);
    return entry ? this.projectUser(entry) : null;
  }

  listUsers(): AdUser[] {
    this.expireMemberships();
    return this.tree.allDescendants(this.tree.getRootDn())
      .filter(e => hasObjectClass(e, 'user') && !hasObjectClass(e, 'computer'))
      .map(e => this.projectUser(e));
  }

  private projectUserProperties(entry: DirectoryEntry): Record<string, string> {
    const known = new Set(['objectclass', 'objectguid', 'cn', 'name', 'samaccountname', 'objectsid', 'useraccountcontrol',
      'userpassword', 'serviceprincipalname', 'memberof', 'ou']);
    const out: Record<string, string> = {};
    for (const spec of USER_PROPERTIES) {
      known.add(spec.ldap.toLowerCase());
      const value = firstOf(entry.attributes.get(spec.ldap.toLowerCase()));
      if (value) out[spec.parameter] = value;
    }
    for (const [ldap, values] of entry.attributes) {
      if (!known.has(ldap.toLowerCase()) && values.length > 0) {
        out[this.tree.canonicalAttributeName(ldap)] = values[0];
      }
    }
    if (this.hasDefaultPrimaryGroup(entry)) {
      out.PrimaryGroup = this.defaultPrimaryGroupDn();
      out.primaryGroupID = DOMAIN_USERS_RID;
    }
    return out;
  }

  private defaultPrimaryGroupDn(): string {
    return formatDN(this.cnDn('Domain Users', this.usersOuDn));
  }

  private hasDefaultPrimaryGroup(entry: DirectoryEntry): boolean {
    const primary = this.defaultPrimaryGroupDn().toLowerCase();
    return (entry.attributes.get('memberof') ?? []).some(dn => dn.toLowerCase() === primary);
  }

  private projectUserFlags(entry: DirectoryEntry): Record<string, boolean> {
    const uac = Number(firstOf(entry.attributes.get('useraccountcontrol'))) || 0;
    const out: Record<string, boolean> = {};
    for (const spec of ACCOUNT_CONTROL_FLAGS) out[spec.parameter] = readUserFlag(uac, spec);
    return out;
  }

  private memberOfWithoutPrimaryGroup(entry: DirectoryEntry): string[] {
    const primary = this.defaultPrimaryGroupDn().toLowerCase();
    return (entry.attributes.get('memberof') ?? []).filter(dn => dn.toLowerCase() !== primary);
  }

  private projectUser(entry: DirectoryEntry): AdUser {
    const containerDn = entry.dn.slice(1);
    return {
      sam: firstOf(entry.attributes.get('samaccountname')),
      upn: firstOf(entry.attributes.get('userprincipalname')),
      dn: formatDN(entry.dn),
      sid: firstOf(entry.attributes.get('objectsid')),
      guid: firstOf(entry.attributes.get('objectguid')),
      commonName: firstOf(entry.attributes.get('cn')),
      memberOfDns: this.memberOfWithoutPrimaryGroup(entry),
      ou: dnEqualsOu(containerDn, this.usersOuDn) ? 'Users' : firstOf(entry.attributes.get('ou')) || leafOuName(containerDn),
      enabled: isEnabledFromUac(entry.attributes.get('useraccountcontrol')),
      password: firstOf(entry.attributes.get('userpassword')),
      emailAddress: firstOf(entry.attributes.get('mail')),
      passwordLastSet: fileTimeInstant(firstOf(entry.attributes.get('pwdlastset'))),
      passwordNeverExpires: this.passwordNeverExpires(entry),
      memberOf: (entry.attributes.get('memberof') ?? []).map(dnStr => this.samOfDn(dnStr)).filter((s): s is string => s !== null),
      fullName: firstOf(entry.attributes.get('displayname')),
      properties: this.projectUserProperties(entry),
      flags: this.projectUserFlags(entry),
      accountExpirationDate: accountExpiresDate(firstOf(entry.attributes.get('accountexpires'))),
      cannotChangePassword: this.cannotChangePassword(formatDN(entry.dn)),
      changePasswordAtLogon: firstOf(entry.attributes.get('pwdlastset')) === '0',
      lastLogonDate: fileTimeInstant(firstOf(entry.attributes.get('lastlogontimestamp'))),
      department: firstOf(entry.attributes.get('department')),
      title: firstOf(entry.attributes.get('title')),
      servicePrincipalNames: entry.attributes.get('serviceprincipalname') ?? [],
      profilePath: firstOf(entry.attributes.get('profilepath')),
      homeDirectory: firstOf(entry.attributes.get('homedirectory')),
      homeDrive: firstOf(entry.attributes.get('homedrive')),
    };
  }

  setUser(sam: string, opts: { enabled?: boolean; fullName?: string; password?: string; department?: string; title?: string; addSpns?: string[]; removeSpns?: string[]; profilePath?: string; homeDirectory?: string; homeDrive?: string; samAccountName?: string } & UserStateChanges): DirOpResult {
    const entry = this.findUserEntry(sam);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
    const changes: { op: 'replace' | 'add' | 'delete'; type: string; values: string[] }[] = [];
    if (opts.samAccountName !== undefined && opts.samAccountName.toLowerCase() !== sam.toLowerCase()) {
      if (this.findUserEntry(opts.samAccountName)) return { ok: false, message: 'The specified account already exists' };
      changes.push({ op: 'replace', type: 'sAMAccountName', values: [opts.samAccountName] });
    }
    const flags = { ...opts.flags, ...(opts.enabled === undefined ? {} : { Enabled: opts.enabled }) };
    if (Object.keys(flags).length > 0) {
      changes.push({ op: 'replace', type: 'userAccountControl', values: [String(this.uacAfter(entry, flags))] });
    }
    if (opts.accountExpires !== undefined) changes.push({ op: 'replace', type: 'accountExpires', values: [opts.accountExpires] });
    if (opts.changePasswordAtLogon !== undefined && opts.password === undefined) {
      changes.push({ op: 'replace', type: 'pwdLastSet', values: [opts.changePasswordAtLogon ? '0' : fileTimeValue(this.now())] });
    }
    for (const [type, value] of Object.entries(opts.attributes ?? {})) changes.push({ op: 'replace', type, values: value === '' ? [] : [value] });
    if (opts.fullName !== undefined) changes.push({ op: 'replace', type: 'displayName', values: opts.fullName ? [opts.fullName] : [] });
    if (opts.password !== undefined) {
      changes.push({ op: 'replace', type: 'userPassword', values: [opts.password] });
      changes.push({ op: 'replace', type: 'pwdLastSet', values: [opts.changePasswordAtLogon ? '0' : fileTimeValue(this.now())] });
    }
    if (opts.department !== undefined) changes.push({ op: 'replace', type: 'department', values: opts.department ? [opts.department] : [] });
    if (opts.title !== undefined) changes.push({ op: 'replace', type: 'title', values: opts.title ? [opts.title] : [] });
    if (opts.addSpns && opts.addSpns.length > 0) changes.push({ op: 'add', type: 'servicePrincipalName', values: opts.addSpns });
    if (opts.removeSpns && opts.removeSpns.length > 0) changes.push({ op: 'delete', type: 'servicePrincipalName', values: opts.removeSpns });
    if (opts.profilePath !== undefined) changes.push({ op: 'replace', type: 'profilePath', values: opts.profilePath ? [opts.profilePath] : [] });
    if (opts.homeDirectory !== undefined) changes.push({ op: 'replace', type: 'homeDirectory', values: opts.homeDirectory ? [opts.homeDirectory] : [] });
    if (opts.homeDrive !== undefined) changes.push({ op: 'replace', type: 'homeDrive', values: opts.homeDrive ? [opts.homeDrive] : [] });
    if (opts.cannotChangePassword !== undefined) this.setCannotChangePassword(sam, opts.cannotChangePassword);
    this.tree.modifyEntry(entry.dn, changes);
    return { ok: true, message: '' };
  }

  /**
   * The lockout policy that governs `sam`: the fine-grained PSO that
   * resolves for the account when there is one, else the Default Domain
   * Policy, field by field. Threshold 0 never locks; duration 0 keeps the
   * lock until an administrator unlocks the account.
   */
  private lockoutPolicyFor(sam: string): { threshold: number; durationMinutes: number; windowMinutes: number } {
    const domain = this.getDefaultDomainPasswordPolicy();
    const pso = this.getResultantPasswordPolicy(sam)?.settings ?? {};
    return {
      threshold: pso.lockoutThreshold ?? domain.lockoutThreshold ?? DEFAULT_LOCKOUT_POLICY.threshold,
      durationMinutes: pso.lockoutDurationMinutes ?? domain.lockoutDurationMinutes ?? DEFAULT_LOCKOUT_POLICY.durationMinutes,
      windowMinutes: pso.lockoutWindowMinutes ?? domain.lockoutWindowMinutes ?? DEFAULT_LOCKOUT_POLICY.windowMinutes,
    };
  }

  private lockedAtMs(entry: DirectoryEntry): number {
    return fileTimeInstant(firstOf(entry.attributes.get('lockouttime')))?.getTime() ?? 0;
  }

  private lockoutActive(entry: DirectoryEntry): boolean {
    const lockedAt = this.lockedAtMs(entry);
    if (lockedAt === 0) return false;
    const { durationMinutes } = this.lockoutPolicyFor(firstOf(entry.attributes.get('samaccountname')));
    return durationMinutes === 0 || this.now().getTime() < lockedAt + durationMinutes * 60_000;
  }

  /**
   * A failed Kerberos pre-authentication (bad password): counts it inside the
   * observation window (a count older than the window starts again, and so
   * does the count of an account whose lockout has run out) and locks the
   * account once the threshold is reached, on the machine's simulated clock.
   */
  recordBadPasswordAttempt(sam: string): void {
    const entry = this.findUserEntry(sam);
    if (!entry) return;
    const policy = this.lockoutPolicyFor(sam);
    const now = this.now();
    const lockRanOut = this.lockedAtMs(entry) !== 0 && !this.lockoutActive(entry);
    const lastBadAt = fileTimeInstant(firstOf(entry.attributes.get('badpasswordtime')))?.getTime() ?? 0;
    const windowElapsed = lastBadAt !== 0 && now.getTime() - lastBadAt > policy.windowMinutes * 60_000;
    const previous = lockRanOut || windowElapsed ? 0 : Number(firstOf(entry.attributes.get('badpwdcount'))) || 0;
    const next = previous + 1;
    const changes: { op: 'replace'; type: string; values: string[] }[] = [
      { op: 'replace', type: 'badPwdCount', values: [String(next)] },
      { op: 'replace', type: 'badPasswordTime', values: [fileTimeValue(now)] },
    ];
    if (lockRanOut) changes.push({ op: 'replace', type: 'lockoutTime', values: [] });
    if (policy.threshold > 0 && next >= policy.threshold) {
      changes.push({ op: 'replace', type: 'lockoutTime', values: [fileTimeValue(now)] });
    }
    this.tree.modifyEntry(entry.dn, changes);
  }

  recordSuccessfulLogon(sam: string): void {
    const machine = sam.endsWith('$');
    const entry = machine ? this.findComputerEntry(sam) : this.findUserEntry(sam);
    if (!entry) return;
    const now = this.now();
    const changes: Modification[] = [];
    if (!machine) {
      changes.push(
        { op: 'replace', type: 'badPwdCount', values: [] },
        { op: 'replace', type: 'badPasswordTime', values: [] },
        { op: 'replace', type: 'lockoutTime', values: [] },
      );
    }
    const published = fileTimeInstant(firstOf(entry.attributes.get('lastlogontimestamp')));
    if (published === null || now.getTime() - published.getTime() >= LOGON_TIME_SYNC_INTERVAL_DAYS * 86_400_000) {
      changes.push({ op: 'replace', type: 'lastLogonTimestamp', values: [fileTimeValue(now)] });
    }
    if (changes.length > 0) this.tree.modifyEntry(entry.dn, changes);
    this.tree.recordLocally(entry.dn, 'lastLogon', fileTimeValue(now));
  }

  searchRecords(baseDn: DistinguishedName, scope: SearchScope, filter: LdapFilter, wanted: readonly string[]): DirectoryRecord[] {
    this.expireMemberships();
    return this.tree.search(baseDn, scope, filter).map(entry => ({
      dn: formatDN(entry.dn),
      attributes: [...[...entry.attributes].map(([type, values]) => ({ type, values })), ...this.constructedAttributes(entry, wanted)],
    }));
  }

  constructedAttributes(entry: DirectoryEntry, wanted: readonly string[]): Array<{ type: string; values: string[] }> {
    const asked = new Set(wanted.map(name => name.toLowerCase()));
    const constructors: Array<readonly [string, () => string | null]> = [
      ...(entry.attributes.has('ntsecuritydescriptor') ? [] : [
        ['nTSecurityDescriptor', () => this.securityDescriptorOf(entry)],
      ] as const),
      ['fSMORoleOwner', () => this.forestRoleOwner(entry)],
      ...(dnEquals(entry.dn, this.tree.getRootDn()) ? [
        ['minPwdAge', () => this.ageInterval(this.passwordAgesOf(null).minimum)],
        ['maxPwdAge', () => this.ageInterval(this.passwordAgesOf(null).maximum)],
      ] as const : []),
      ...(hasObjectClass(entry, 'msDS-PasswordSettings') ? [
        ['msDS-MinimumPasswordAge', () => this.ageInterval(this.passwordAgesOf(entry).minimum)],
        ['msDS-MaximumPasswordAge', () => this.ageInterval(this.passwordAgesOf(entry).maximum)],
      ] as const : []),
      ...(hasObjectClass(entry, 'user') && !hasObjectClass(entry, 'computer') ? [
        ['msDS-ResultantPSO', () => { const pso = this.resultantPsoEntry(entry); return pso ? formatDN(pso.dn) : null; }],
        ['msDS-UserPasswordExpiryTimeComputed', () => this.passwordExpiryValue(entry)],
        ['msDS-User-Account-Control-Computed', () => String(this.computedAccountControl(entry))],
      ] as const : []),
    ];
    return constructors.flatMap(([type, construct]) => {
      const value = asked.has(type.toLowerCase()) ? construct() : null;
      return value === null ? [] : [{ type, values: [value] }];
    });
  }

  forestFsmoRoles(): ForestFsmoRoles {
    const shared = getForestForDomain(this.dnsName)?.getFsmoRoles();
    return {
      schemaMaster: this.getDomainFsmoRoleOwner('SchemaMaster') || (shared?.schemaMaster ?? ''),
      domainNamingMaster: this.getDomainFsmoRoleOwner('DomainNamingMaster') || (shared?.domainNamingMaster ?? ''),
    };
  }

  private forestRoleOwner(entry: DirectoryEntry): string | null {
    const roles = this.forestFsmoRoles();
    const schemaDn = [...parseDN('CN=Schema'), ...this.configurationDn];
    const holder = dnEquals(entry.dn, this.partitionsDn) ? roles?.domainNamingMaster : dnEquals(entry.dn, schemaDn) ? roles?.schemaMaster : undefined;
    if (!holder) return null;
    return `CN=NTDS Settings,CN=${holder},CN=Servers,CN=${this.siteForDc(holder) ?? 'Default-First-Site-Name'},CN=Sites,${formatDN(this.configurationDn)}`;
  }

  forestDomains(): ForestDomain[] {
    const nameOf = (entry: DirectoryEntry): string => firstOf(entry.attributes.get('dnsroot'));
    return this.crossRefs().map(entry => {
      const parent = firstOf(entry.attributes.get('trustparent'));
      const above = parent === '' ? null : this.tree.getByDn(parseDN(parent));
      return {
        dnsName: nameOf(entry), netbiosName: firstOf(entry.attributes.get('netbiosname')),
        ...(above === null ? {} : { parentDnsName: nameOf(above) }),
      };
    });
  }

  private crossRefs(): DirectoryEntry[] {
    return this.tree.search(this.partitionsDn, 'one', { kind: 'equalityMatch', attr: 'objectClass', value: 'crossRef' });
  }

  publishForestPartitions(domains: readonly ForestDomain[]): void {
    const crossRefOf = (dnsName: string): DirectoryEntry | undefined =>
      this.crossRefs().find(entry => firstOf(entry.attributes.get('dnsroot')).toLowerCase() === dnsName.toLowerCase());
    for (const domain of domains) if (crossRefOf(domain.dnsName) === undefined) this.publishPartition(domain);
    for (const domain of domains) {
      const own = crossRefOf(domain.dnsName);
      const parent = domain.parentDnsName === undefined ? undefined : crossRefOf(domain.parentDnsName);
      if (own === undefined || parent === undefined || own.attributes.has('trustparent')) continue;
      this.tree.modifyEntry(own.dn, [{ op: 'replace', type: 'trustParent', values: [formatDN(parent.dn)] }]);
    }
  }

  private ageInterval(days: number): string {
    return String(BigInt(-Math.round(days * 86_400)) * 10_000_000n);
  }

  private passwordAgesOf(pso: DirectoryEntry | null): { minimum: number; maximum: number } {
    const policy = pso ? this.projectPso(pso).settings : this.getDefaultDomainPasswordPolicy();
    return {
      minimum: policy.minPasswordAge ?? DEFAULT_PASSWORD_AGE_DAYS.minimum,
      maximum: policy.maxPasswordAge ?? DEFAULT_PASSWORD_AGE_DAYS.maximum,
    };
  }

  private passwordNeverExpires(entry: DirectoryEntry): boolean {
    return (Number(firstOf(entry.attributes.get('useraccountcontrol'))) & USER_ACCOUNT_CONTROL.DONT_EXPIRE_PASSWORD) !== 0;
  }

  private passwordExpiry(entry: DirectoryEntry): Date | null {
    return passwordExpiryInstant(fileTimeInstant(firstOf(entry.attributes.get('pwdlastset'))), this.passwordNeverExpires(entry), this.passwordAgesOf(this.resultantPsoEntry(entry)).maximum);
  }

  private passwordExpiryValue(entry: DirectoryEntry): string {
    return firstOf(entry.attributes.get('pwdlastset')) === '0' ? '0' : accountExpiresValue(this.passwordExpiry(entry));
  }

  private computedAccountControl(entry: DirectoryEntry): number {
    const expired = passwordHasExpired({
      changeAtLogon: firstOf(entry.attributes.get('pwdlastset')) === '0', neverExpires: this.passwordNeverExpires(entry), expiry: this.passwordExpiry(entry),
    }, this.now());
    return (this.lockoutActive(entry) ? USER_ACCOUNT_CONTROL.LOCKOUT : 0)
      | (this.cannotChangePassword(formatDN(entry.dn)) ? USER_ACCOUNT_CONTROL.PASSWD_CANT_CHANGE : 0)
      | (expired ? USER_ACCOUNT_CONTROL.PASSWORD_EXPIRED : 0);
  }

  isLockedOut(sam: string): boolean {
    const entry = this.findUserEntry(sam);
    return entry ? this.lockoutActive(entry) : false;
  }

  isUserEnabled(sam: string): boolean {
    const entry = this.findUserEntry(sam);
    return entry ? isEnabledFromUac(entry.attributes.get('useraccountcontrol')) : false;
  }

  userDoesNotRequirePreAuth(sam: string): boolean {
    const entry = this.findUserEntry(sam);
    if (!entry) return false;
    const spec = ACCOUNT_CONTROL_FLAGS.find(f => f.parameter === 'DoesNotRequirePreAuth');
    return spec ? readUserFlag(Number(firstOf(entry.attributes.get('useraccountcontrol'))) || 0, spec) : false;
  }

  private uacAfter(entry: DirectoryEntry, flags: Record<string, boolean | undefined>): number {
    return userAccountControlAfter(Number(firstOf(entry.attributes.get('useraccountcontrol'))) || 0, flags);
  }

  /** `Unlock-ADAccount` — clears `lockoutTime` and the bad-password counter; an account that is not locked is left as it is, as in real AD. */
  unlockUser(identity: string): DirOpResult {
    const entry = this.findUserEntry(this.resolveIdentity(identity));
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}' under: '${this.getDomainDn()}'.` };
    this.tree.modifyEntry(entry.dn, [
      { op: 'replace', type: 'lockoutTime', values: [] },
      { op: 'replace', type: 'badPwdCount', values: [] },
      { op: 'replace', type: 'badPasswordTime', values: [] },
    ]);
    return { ok: true, message: '' };
  }

  /** `Set-ADAccountControl` — flips userAccountControl bits, keeping every other bit, and the change-password ACE for `CannotChangePassword`. */
  setAccountControl(identity: string, change: { flags: Record<string, boolean>; cannotChangePassword?: boolean }): DirOpResult {
    const entry = this.findUserEntry(this.resolveIdentity(identity));
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}' under: '${this.getDomainDn()}'.` };
    if (Object.keys(change.flags).length > 0) {
      this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'userAccountControl', values: [String(this.uacAfter(entry, change.flags))] }]);
    }
    if (change.cannotChangePassword !== undefined) return this.setCannotChangePassword(identity, change.cannotChangePassword);
    return { ok: true, message: '' };
  }

  /** `Search-ADAccount -LockedOut`. */
  listLockedOutUsers(): Array<{ sam: string; name: string; badPwdCount: number }> {
    return this.listUserEntries()
      .filter(e => this.lockoutActive(e))
      .map(e => ({
        sam: firstOf(e.attributes.get('samaccountname')),
        name: firstOf(e.attributes.get('displayname')) || firstOf(e.attributes.get('samaccountname')),
        badPwdCount: Number(firstOf(e.attributes.get('badpwdcount'))) || 0,
      }));
  }

  lockoutState(sam: string): AccountLockoutState {
    const entry = this.findUserEntry(sam);
    if (!entry) return { lockedOut: false, badLogonCount: 0, lockoutTime: null, lastBadPasswordAt: null };
    const lockedAt = this.lockedAtMs(entry);
    return {
      lockedOut: this.lockoutActive(entry),
      badLogonCount: Number(firstOf(entry.attributes.get('badpwdcount'))) || 0,
      lockoutTime: lockedAt === 0 ? null : new Date(lockedAt),
      lastBadPasswordAt: fileTimeInstant(firstOf(entry.attributes.get('badpasswordtime'))),
    };
  }

  private listUserEntries(): DirectoryEntry[] {
    return this.tree.allDescendants(this.tree.getRootDn()).filter(e => hasObjectClass(e, 'user') && !hasObjectClass(e, 'computer'));
  }

  removeUser(sam: string): DirOpResult {
    const entry = this.findUserEntry(sam);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
    return this.deleteEntry(entry);
  }

  /** `Remove-ADDomainController` / the AD-metadata-cleanup half of `ntdsutil` — deletes a (real or seized-from) DC's own computer account and its group memberships, same shape as `removeUser`. */
  removeComputer(name: string): DirOpResult {
    const entry = this.findComputerEntry(name);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${name}'.` };
    this.removeEntryAt(ridSetDn(entry.dn));
    return this.deleteEntry(entry);
  }

  /** `Remove-ADGroup` — same shape as `removeUser`/`removeComputer`; also unlinks this group from any parent group it's nested in. The group's OWN `member` attribute is left untouched, so a `Restore-ADObject` brings its membership back automatically (real AD Recycle Bin's actual behavior — no separate membership ledger needed). */
  removeGroup(sam: string): DirOpResult {
    const entry = this.findGroupEntry(sam);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
    return this.deleteEntry(entry);
  }

  // ─── AD Recycle Bin / Optional Features ─────────────────────────────

  /** `(Get-ADRootDSE).configurationNamingContext`. */
  getConfigurationNamingContext(): string { return formatDN(this.configurationDn); }

  /** `Get-ADObject -Identity "CN=Directory Service,CN=Windows NT,CN=Services,$ConfigNC"` — the well-known object real `Set-ADObject -Replace @{msDS-DeletedObjectLifetime=...}` targets. */
  getDirectoryServiceObjectDn(): string { return formatDN(this.directoryServiceDn); }

  getOptionalFeature(name: string): { name: string; enabledScopes: string[] } | null {
    const feature = findOptionalFeature(name);
    if (!feature) return null;
    return { name: feature.name, enabledScopes: this.scopesEnabling(feature).map(entry => formatDN(entry.dn)) };
  }

  private optionalFeatureDn(feature: AdOptionalFeatureSpec): string {
    return `CN=${feature.name},CN=Optional Features,${formatDN(this.directoryServiceDn)}`;
  }

  private scopesEnabling(feature: AdOptionalFeatureSpec): DirectoryEntry[] {
    return this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'msDS-EnabledFeature', value: this.optionalFeatureDn(feature) });
  }

  private markFeatureEnabled(feature: AdOptionalFeatureSpec, scope: DistinguishedName): boolean {
    const known = this.tree.getByDn(scope)?.attributes.get('msds-enabledfeature') ?? [];
    if (known.includes(this.optionalFeatureDn(feature))) return true;
    const enabled = this.tree.modifyEntry(scope, [{ op: 'add', type: 'msDS-EnabledFeature', values: [this.optionalFeatureDn(feature)] }]).ok;
    if (enabled && feature.name === RECYCLE_BIN_FEATURE) this.deletion.retireTombstones();
    return enabled;
  }

  protected admitsFeature(feature: AdOptionalFeatureSpec): boolean {
    return forestModeAdmits(feature, this.forestMode());
  }

  enableOptionalFeature(name: string, scopeDn: string): DirOpResult {
    const feature = findOptionalFeature(name);
    if (!feature) return { ok: false, message: `Cannot find an optional feature with identity: '${name}'.` };
    if (!this.admitsFeature(feature)) {
      return { ok: false, message: `The forest functional level must be ${requiredForestModeFor(feature)} or higher to enable '${feature.name}'.` };
    }
    let scope: DistinguishedName | null = null;
    try { scope = parseDN(scopeDn); } catch { scope = null; }
    if (scope === null || !this.markFeatureEnabled(feature, scope)) {
      return { ok: false, message: `Cannot find an object with distinguished name: '${scopeDn}'.` };
    }
    return { ok: true, message: '' };
  }

  isOptionalFeatureEnabled(name: string): boolean {
    const feature = findOptionalFeature(name);
    return feature !== null && this.scopesEnabling(feature).length > 0;
  }

  forestMode(): string {
    return getForestForDomain(this.dnsName)?.functionalLevel ?? DEFAULT_AD_FUNCTIONAL_LEVEL.forestMode;
  }

  private isRecycleBinEnabled(): boolean { return this.isOptionalFeatureEnabled(RECYCLE_BIN_FEATURE); }

  readonly deletion: DirectoryDeletion;

  private removeEntryAt(dn: DistinguishedName): boolean {
    const entry = this.tree.getByDn(dn);
    return entry !== null && this.deleteEntry(entry).ok;
  }

  protected deleteEntry(entry: DirectoryEntry): DirOpResult {
    return this.deletionResult(this.deletion.remove(entry.dn));
  }

  protected undeleteEntry(entry: DirectoryEntry, target: DistinguishedName): DirOpResult {
    return this.deletionResult(this.deletion.undelete(entry.dn, target));
  }

  private deletionResult(refusal: DeletionRefusal | null): DirOpResult {
    return refusal === null ? { ok: true, message: '' } : { ok: false, message: deletionRefusalText(refusal) };
  }

  garbageCollectionHours(): number {
    return Number(this.directoryServiceValue('garbagecollperiod')) || DEFAULT_GARBAGE_COLLECTION_HOURS;
  }

  private directoryServiceValue(attribute: string): string {
    return firstOf(this.tree.getByDn(this.directoryServiceDn)?.attributes.get(attribute));
  }

  collectGarbage(): void {
    const days = (attribute: string, fallback: number): number =>
      Math.max(MINIMUM_LIFETIME_DAYS, Number(this.directoryServiceValue(attribute) || fallback));
    const tombstoneDays = days('tombstonelifetime', UNSET_TOMBSTONE_LIFETIME_DAYS);
    this.deletion.collectGarbage({ tombstoneDays, deletedObjectDays: days('msds-deletedobjectlifetime', tombstoneDays) });
  }

  removeObject(identity: string, opts: { recursive?: boolean; includeDeleted?: boolean } = {}): DirOpResult {
    const entry = this.objectNamed(identity, opts.includeDeleted === true);
    if (entry === null) return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    if (this.deniedRight(formatDN(entry.dn), 'Delete')) return { ok: false, message: 'Access is denied' };
    if (opts.recursive === true) {
      const below = this.tree.allDescendants(entry.dn).filter(child => child.dn.length > entry.dn.length).sort((a, b) => b.dn.length - a.dn.length);
      for (const child of below) {
        const removed = this.deleteEntry(child);
        if (!removed.ok) return removed;
      }
    }
    return this.deleteEntry(entry);
  }

  restoreObject(identity: string, targetPathDn?: string, newName?: string): DirOpResult {
    const entry = this.objectNamed(identity, true);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    const [{ type }] = entry.dn[0];
    const parent = this.parsedDn(targetPathDn || firstOf(entry.attributes.get('lastknownparent')));
    if (parent === null) return { ok: false, message: `Cannot find an object with identity: '${targetPathDn}'.` };
    return this.undeleteEntry(entry, [[{ type, value: newName || nameBeforeDeletion(entry) }], ...parent]);
  }

  private parsedDn(text: string): DistinguishedName | null {
    try { return parseDN(text); } catch { return null; }
  }

  private objectNamed(identity: string, includeDeleted: boolean): DirectoryEntry | null {
    const visibility = { deleted: includeDeleted };
    if (OBJECT_GUID.test(identity)) {
      return this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'objectGUID', value: identity }, visibility)[0] ?? null;
    }
    const dn = this.parsedDn(identity);
    const entry = dn === null ? null : this.tree.getByDn(dn);
    return entry !== null && isVisibleEntry(entry, visibility) ? entry : null;
  }

  // ─── Generic AD objects (Get-ADObject / Set-ADObject) ────────────────

  private genericObjectClassOf(entry: DirectoryEntry): string {
    if (hasObjectClass(entry, 'computer')) return 'computer';
    if (hasObjectClass(entry, 'user')) return 'user';
    if (hasObjectClass(entry, 'group')) return 'group';
    if (hasObjectClass(entry, 'organizationalUnit')) return 'organizationalUnit';
    if (hasObjectClass(entry, 'groupPolicyContainer')) return 'groupPolicyContainer';
    return entry.attributes.get('objectclass')?.at(-1) ?? 'container';
  }

  private projectGenericObject(entry: DirectoryEntry): AdGenericObject {
    const attributes: Record<string, string[]> = {};
    for (const [k, v] of entry.attributes) if (!NEVER_RETURNED.has(k)) attributes[k] = [...v];
    return {
      dn: formatDN(entry.dn),
      name: firstOf(entry.attributes.get('cn')) || firstOf(entry.attributes.get('ou')) || firstOf(entry.attributes.get('samaccountname')),
      objectClass: this.genericObjectClassOf(entry),
      isDeleted: isDeletedEntry(entry),
      lastKnownParent: firstOf(entry.attributes.get('lastknownparent')) || undefined,
      whenChanged: firstOf(entry.attributes.get('whenchanged')) || undefined,
      attributes,
    };
  }

  getObjectByDn(rawDn: string, includeDeleted: boolean): AdGenericObject | null {
    const entry = this.objectNamed(rawDn, includeDeleted);
    return entry === null ? null : this.projectGenericObject(entry);
  }

  /** `Get-ADObject -Filter {...} [-SearchBase <dn>] [-IncludeDeletedObjects]` — every real object in the tree (any class), for the cmdlet layer's own generic `-Filter` clause matching. */
  listObjects(opts: { includeDeleted: boolean; searchBaseDn?: string }): AdGenericObject[] {
    let baseDn = this.tree.getRootDn();
    if (opts.searchBaseDn) {
      try { baseDn = parseDN(opts.searchBaseDn); } catch { /* fall back to the root */ }
    }
    return this.tree.allDescendants(baseDn, { deleted: opts.includeDeleted })
      .map(e => this.projectGenericObject(e));
  }

  newObject(name: string, objectClass: string, containerDn: string, attributes: Record<string, string>): DirOpResult {
    const container = this.resolveTargetEntry(containerDn || formatDN(this.tree.getRootDn()));
    if (!container) return { ok: false, message: `Cannot find an object with distinguished name: '${containerDn}'.` };
    const now = this.now().toISOString();
    return this.tree.addEntry(this.cnDn(name, container.dn), {
      cn: [name], whenCreated: [now], whenChanged: [now], ...Object.fromEntries(Object.entries(attributes).map(([type, value]) => [type, [value]])),
      objectClass: ['top', objectClass],
    });
  }

  /** `Set-ADObject -Identity <dn> -Replace @{attr = value}`. */
  setObjectAttributes(rawDn: string, replace: Record<string, string>): DirOpResult {
    let entry: DirectoryEntry | null;
    try { entry = this.tree.getByDn(parseDN(rawDn)); } catch { entry = null; }
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${rawDn}'.` };
    this.tree.modifyEntry(entry.dn, Object.entries(replace).map(([type, value]) => ({ op: 'replace' as const, type, values: [value] })));
    return { ok: true, message: '' };
  }

  // ─── KDS root key / Managed Service Accounts (gMSA/sMSA) ────────────

  /** `Add-KdsRootKey` — the forest-wide secret every gMSA's managed password is derived from in real AD; this simulator only needs its presence (as a real prerequisite `New-ADServiceAccount` enforces), not the actual key-derivation cryptography. */
  addKdsRootKey(): { keyId: string; effectiveTime: string } {
    const effectiveTime = simulationDate().toISOString();
    const key = { keyId: this.guidFrom(`root key ${this.rootKeyEntries().length} ${effectiveTime}`), effectiveTime };
    this.storeKdsRootKey(key);
    return key;
  }

  getKdsRootKey(): { keyId: string; effectiveTime: string } | null {
    const newest = this.rootKeyEntries()
      .sort((a, b) => Number(firstOf(b.attributes.get('mskds-createtime'))) - Number(firstOf(a.attributes.get('mskds-createtime'))))[0];
    const effective = newest === undefined ? null : fileTimeInstant(firstOf(newest.attributes.get('mskds-usestarttime')));
    return newest === undefined || effective === null ? null : { keyId: firstOf(newest.attributes.get('cn')), effectiveTime: effective.toISOString() };
  }

  private rootKeyEntries(): DirectoryEntry[] {
    return this.tree.search(this.configurationDn, 'sub', { kind: 'equalityMatch', attr: 'objectClass', value: 'msKds-ProvRootKey' });
  }

  private storeKdsRootKey(key: { keyId: string; effectiveTime: string }): void {
    for (const container of [this.rootKeysDn.slice(1), this.rootKeysDn]) {
      if (this.tree.getByDn(container)) continue;
      this.tree.addEntry(container, { objectClass: ['top', 'container'], cn: [leafValue(container) ?? ''], objectGUID: [this.guidFrom(formatDN(container))] });
    }
    const instant = fileTimeValue(new Date(key.effectiveTime));
    this.tree.addEntry(this.cnDn(key.keyId, this.rootKeysDn), {
      objectClass: ['top', 'msKds-ProvRootKey'], cn: [key.keyId], objectGUID: [key.keyId],
      'msKds-CreateTime': [instant], 'msKds-UseStartTime': [instant], 'msKds-Version': ['1'], 'msKds-KDFAlgorithmID': ['SP800_108_CTR_HMAC'],
    });
  }

  /** `New-ADServiceAccount` — a gMSA (`principalsAllowed` non-empty, multi-computer) or an sMSA (`-RestrictToSingleComputer`, linked to exactly one computer via `Add-ADComputerServiceAccount`). Real AD refuses without a KDS root key already present. */
  newServiceAccount(name: string, opts: {
    dnsHostName: string; description?: string; path?: string;
    principalsAllowed?: string[]; managedPasswordIntervalDays?: number; restrictToSingleComputer?: boolean;
  }): DirOpResult {
    if (this.getKdsRootKey() === null) {
      return { ok: false, message: 'The Key Distribution Services root key is not yet available. Run Add-KdsRootKey first.' };
    }
    const containerDn = this.resolveOuContainer(opts.path, this.usersOuDn);
    if (!containerDn) return { ok: false, message: `Cannot find an object with identity: '${opts.path}'.` };
    const isGroupManaged = !opts.restrictToSingleComputer;
    const res = this.tree.addEntry(this.cnDn(name, containerDn), compact({
      objectClass: ['top', isGroupManaged ? 'msDS-GroupManagedServiceAccount' : 'msDS-ManagedServiceAccount'],
      cn: [name],
      sAMAccountName: [`${name}$`],
      dNSHostName: [opts.dnsHostName],
      description: opts.description ? [opts.description] : [],
      'msDS-ManagedPasswordInterval': [String(opts.managedPasswordIntervalDays ?? 30)],
      'msDS-GroupMSAMembership': opts.principalsAllowed ?? [],
      pwdLastSet: [fileTimeValue(this.now())],
    }));
    return res.ok ? { ok: true, message: '' } : { ok: false, message: NAME_ALREADY_EXISTS };
  }

  private findServiceAccountEntry(name: string): DirectoryEntry | null {
    const bare = name.replace(/\$$/, '');
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'cn', value: bare })
      .filter(e => hasObjectClass(e, 'msDS-GroupManagedServiceAccount') || hasObjectClass(e, 'msDS-ManagedServiceAccount'));
    return entry ?? null;
  }

  private projectServiceAccount(entry: DirectoryEntry): AdServiceAccount {
    const hostComputerDn = firstOf(entry.attributes.get('msds-hostserviceaccount'));
    return {
      sam: firstOf(entry.attributes.get('samaccountname')),
      dn: formatDN(entry.dn),
      dnsHostName: firstOf(entry.attributes.get('dnshostname')),
      description: firstOf(entry.attributes.get('description')),
      isGroupManaged: hasObjectClass(entry, 'msDS-GroupManagedServiceAccount'),
      principalsAllowed: entry.attributes.get('msds-groupmsamembership') ?? [],
      managedPasswordIntervalDays: Number(firstOf(entry.attributes.get('msds-managedpasswordinterval'))) || 30,
      hostComputerDn,
      servicePrincipalNames: entry.attributes.get('serviceprincipalname') ?? [],
      passwordLastSet: fileTimeInstant(firstOf(entry.attributes.get('pwdlastset'))),
    };
  }

  getServiceAccount(name: string): AdServiceAccount | null {
    const entry = this.findServiceAccountEntry(name);
    return entry ? this.projectServiceAccount(entry) : null;
  }

  /** `Set-ADServiceAccount -ServicePrincipalNames @{ Add = @(...) }`. */
  addServiceAccountSpns(name: string, addSpns: string[]): DirOpResult {
    const entry = this.findServiceAccountEntry(name);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${name}'.` };
    this.tree.modifyEntry(entry.dn, [{ op: 'add', type: 'servicePrincipalName', values: addSpns }]);
    return { ok: true, message: '' };
  }

  /** `Add-ADComputerServiceAccount -Identity <computer> -ServiceAccount <sMSA>` — links an sMSA to its exclusive host computer. */
  addComputerServiceAccount(computerName: string, serviceAccountName: string): DirOpResult {
    const computer = this.findComputerEntry(computerName);
    if (!computer) return { ok: false, message: `Cannot find an object with identity: '${computerName}'.` };
    const account = this.findServiceAccountEntry(serviceAccountName);
    if (!account) return { ok: false, message: `Cannot find an object with identity: '${serviceAccountName}'.` };
    this.tree.modifyEntry(account.dn, [{ op: 'replace', type: 'msDS-HostServiceAccount', values: [formatDN(computer.dn)] }]);
    return { ok: true, message: '' };
  }

  checkPassword(sam: string, password: string): boolean {
    const entry = this.findUserEntry(sam);
    if (!entry) return false;
    return isEnabledFromUac(entry.attributes.get('useraccountcontrol')) && firstOf(entry.attributes.get('userpassword')) === password;
  }

  /** The user's (or krbtgt's) long-term secret — for `KdcSession` to derive the client's/service's Kerberos key from, not for authentication (see `checkPassword`). Null if absent, matching `KDC_ERR_C_PRINCIPAL_UNKNOWN`. */
  getUserSecret(sam: string): string | null {
    const entry = this.findUserEntry(sam);
    return entry ? firstOf(entry.attributes.get('userpassword')) || null : null;
  }

  /** Direct group membership only (real AD's `memberOf` linked attribute reflects direct membership — no nested-group expansion, per PRD §2.2 scope). */
  accountView(sam: string): DirectoryAccountView | null {
    const entry = this.findUserEntry(sam);
    return entry ? this.viewOf(entry) : null;
  }

  accountViewAt(dn: string): DirectoryAccountView | null {
    const entry = this.tree.getByDn(parseDN(dn));
    return entry ? this.viewOf(entry) : null;
  }

  private viewOf(entry: DirectoryEntry): DirectoryAccountView {
    return {
      name: firstOf(entry.attributes.get('samaccountname')), sid: firstOf(entry.attributes.get('objectsid')),
      memberOf: entry.attributes.get('memberof') ?? [], groupType: Number(firstOf(entry.attributes.get('grouptype')) || 0),
    };
  }

  groupsForUser(sam: string): AdGroup[] {
    const entry = this.findUserEntry(sam);
    if (!entry) return [];
    return (entry.attributes.get('memberof') ?? [])
      .map(dnStr => this.tree.getByDn(parseDN(dnStr)))
      .filter((e): e is DirectoryEntry => e !== null && hasObjectClass(e, 'group'))
      .map(e => this.projectGroup(e));
  }

  // ─── Groups ─────────────────────────────────────────────────────────

  newGroup(sam: string, scope: AdGroup['scope'] = 'Global', ou?: string, category: AdGroup['category'] = 'Security', opts: GroupWriteOptions = {}): DirOpResult {
    const containerDn = this.resolveOuContainer(ou, this.usersOuDn);
    if (!containerDn) {
      return { ok: false, message: `Cannot find an object with identity: '${ou}'.` };
    }
    return creationOutcome(this.createGroupEntry(sam, scope, containerDn, category, opts));
  }

  setGroupAttributes(identity: string, attributes: Record<string, string>): DirOpResult {
    const entry = this.findGroupEntry(this.resolveIdentity(identity));
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}'.` };
    const newSam = attributes['sAMAccountName'];
    if (newSam !== undefined) {
      const holder = this.findUserEntry(newSam) ?? this.findGroupEntry(newSam);
      if (newSam === '' || (holder !== null && holder !== entry)) return { ok: false, message: 'The specified account already exists' };
    }
    this.writeAttributes(entry, attributes);
    return { ok: true, message: '' };
  }

  private createGroupEntry(sam: string, scope: AdGroup['scope'], containerDn: DistinguishedName, category: AdGroup['category'] = 'Security', opts: GroupWriteOptions = {}): DirOpResult {
    const cn = opts.commonName || sam;
    const attributes: Record<string, string[]> = {
      objectClass: ['top', 'group'],
      cn: [cn],
      name: [cn],
      sAMAccountName: [sam],
      groupType: [String(groupTypeValue(scope, category))],
    };
    for (const [ldap, value] of Object.entries(opts.attributes ?? {})) {
      if (value !== '') attributes[ldap] = [value];
    }
    return this.tree.addEntry(this.cnDn(cn, containerDn), attributes);
  }

  private findGroupEntry(sam: string): DirectoryEntry | null {
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam })
      .filter(e => hasObjectClass(e, 'group'));
    return entry ?? null;
  }

  private listGroupEntries(): DirectoryEntry[] {
    return this.tree.allDescendants(this.tree.getRootDn()).filter(e => hasObjectClass(e, 'group'));
  }

  getGroup(sam: string): AdGroup | null {
    this.expireMemberships();
    const entry = this.findGroupEntry(sam);
    return entry ? this.projectGroup(entry) : null;
  }

  principalNamed(sam: string): { dn: string; sid: string } | undefined {
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam });
    const sid = entry === undefined ? '' : firstOf(entry.attributes.get('objectsid'));
    return entry === undefined || sid === '' ? this.deletedPrincipalNamed(sam) : { dn: formatDN(entry.dn), sid };
  }

  private deletedPrincipalNamed(sam: string): { dn: string; sid: string } | undefined {
    const former = this.tree.everyEntry().filter(isDeletedEntry)
      .filter(entry => firstOf(entry.attributes.get('samaccountname')).toLowerCase() === sam.toLowerCase())
      .sort((a, b) => firstOf(a.attributes.get('whenchanged')).localeCompare(firstOf(b.attributes.get('whenchanged')))).at(-1);
    if (former === undefined) return undefined;
    const name = { type: former.dn[0][0].type, value: nameBeforeDeletion(former) };
    const dn = `${formatDN([[name]])},${firstOf(former.attributes.get('lastknownparent'))}`;
    return { dn, sid: firstOf(former.attributes.get('objectsid')) };
  }

  getGroupSid(sam: string): string | null {
    const entry = this.findGroupEntry(sam);
    return entry === null ? null : firstOf(entry.attributes.get('objectsid')) || null;
  }

  listGroups(): AdGroup[] {
    this.expireMemberships();
    return this.listGroupEntries().map(e => this.projectGroup(e));
  }

  private projectGroup(entry: DirectoryEntry): AdGroup {
    const groupType = Number(firstOf(entry.attributes.get('grouptype')));
    const { scope, category } = groupTypeParts(groupType);
    const known = new Set(['objectclass', 'cn', 'name', 'samaccountname', 'grouptype', 'member', 'memberof', 'objectsid']);
    const properties: Record<string, string> = {};
    for (const spec of GROUP_PROPERTIES) {
      known.add(spec.ldap.toLowerCase());
      const value = firstOf(entry.attributes.get(spec.ldap.toLowerCase()));
      if (value) properties[spec.parameter] = value;
    }
    for (const [ldap, values] of entry.attributes) {
      if (!known.has(ldap.toLowerCase()) && values.length > 0) {
        properties[this.tree.canonicalAttributeName(ldap)] = values[0];
      }
    }
    return {
      sam: firstOf(entry.attributes.get('samaccountname')),
      dn: formatDN(entry.dn),
      name: firstOf(entry.attributes.get('name')) || firstOf(entry.attributes.get('cn')),
      sid: firstOf(entry.attributes.get('objectsid')),
      scope,
      category,
      properties,
      members: (entry.attributes.get('member') ?? []).map(dnStr => this.samOfDn(dnStr)).filter((s): s is string => s !== null),
    };
  }

  /** A group member can itself be a user, a computer, another group, or a
   *  `foreignSecurityPrincipal` stub for a cross-domain trust member —
   *  real AD's AGDLP model (Account → Global → Domain Local → Permission)
   *  relies on nesting Global groups inside Domain Local ones. */
  private findGroupMemberEntry(sam: string): DirectoryEntry | null {
    return this.findUserEntry(sam) ?? this.findComputerEntry(sam) ?? this.findGroupEntry(sam)
      ?? this.findForeignSecurityPrincipalEntry(sam);
  }

  getPrincipalGroups(identity: string): AdGroup[] | null {
    this.expireMemberships();
    const entry = this.findGroupMemberEntry(this.resolveIdentity(identity));
    if (!entry) return null;
    const groups: AdGroup[] = [];
    for (const dnStr of entry.attributes.get('memberof') ?? []) {
      const sam = this.samOfDn(dnStr);
      const group = sam ? this.getGroup(sam) : null;
      if (group) groups.push(group);
    }
    return groups;
  }

  moveObject(identity: string, targetPath: string): DirOpResult {
    const entry = this.findGroupMemberEntry(this.resolveIdentity(identity)) ?? this.resolveTargetEntry(identity);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${identity}' under: '${this.getDomainDn()}'.` };
    const targetParent = this.resolveTargetEntry(targetPath);
    if (!targetParent) return { ok: false, message: `The specified target path '${targetPath}' does not exist.` };
    const leafRdn = formatDN([entry.dn[0]]);
    const res = this.tree.renameEntry(entry.dn, leafRdn, false, targetParent.dn);
    if (res.ok) return { ok: true, message: '' };
    if (res.message === 'entryAlreadyExists') {
      return { ok: false, message: `An object with the DistinguishedName '${leafRdn},${formatDN(targetParent.dn)}' already exists.` };
    }
    return { ok: false, message: res.message };
  }

  private foreignSecurityPrincipalsDn(): DistinguishedName {
    return [...parseDN('CN=ForeignSecurityPrincipals'), ...this.tree.getRootDn()];
  }

  private ensureForeignSecurityPrincipalsContainer(): void {
    const dn = this.foreignSecurityPrincipalsDn();
    if (!this.tree.getByDn(dn)) {
      this.tree.addEntry(dn, { objectClass: ['top', 'container'], cn: ['ForeignSecurityPrincipals'] });
    }
  }

  private findForeignSecurityPrincipalEntry(qualifiedSam: string): DirectoryEntry | null {
    this.ensureForeignSecurityPrincipalsContainer();
    const container = this.tree.getByDn(this.foreignSecurityPrincipalsDn());
    if (!container) return null;
    for (const entry of container.children.values()) {
      if (hasObjectClass(entry, 'foreignSecurityPrincipal') && firstOf(entry.attributes.get('samaccountname')) === qualifiedSam) {
        return entry;
      }
    }
    return null;
  }

  /**
   * `Add-ADGroupMember -Members "<remoteRealm>\<sam>"` (trust-relationships
   * gap 1): real AD never fully imports a trusted domain's object — it
   * creates a lightweight local `foreignSecurityPrincipal` stub the group's
   * `member` attribute can actually reference. Only succeeds when
   * `remoteRealm` has a real established trust (`TrustRegistry.getTrust`,
   * already checked by `New-ADTrust`/`netdom trust`) — a made-up domain
   * name is rejected exactly like a made-up local user would be.
   */
  addForeignSecurityPrincipal(remoteRealm: string, remoteSam: string): DirOpResult & { sam?: string } {
    if (!this.getTrust(remoteRealm)) {
      return { ok: false, message: `Cannot find an object with identity: '${remoteRealm}\\${remoteSam}'.` };
    }
    const qualifiedSam = `${remoteRealm}\\${remoteSam}`;
    const existing = this.findForeignSecurityPrincipalEntry(qualifiedSam);
    if (existing) return { ok: true, message: '', sam: qualifiedSam };
    this.ensureForeignSecurityPrincipalsContainer();
    const rdn = `${remoteSam}@${remoteRealm}`;
    const dn = [...parseDN(`CN=${rdn}`), ...this.foreignSecurityPrincipalsDn()];
    const res = this.tree.addEntry(dn, {
      objectClass: ['top', 'foreignSecurityPrincipal'],
      cn: [rdn],
      sAMAccountName: [qualifiedSam],
      name: [remoteSam],
    });
    return res.ok ? { ok: true, message: '', sam: qualifiedSam } : { ok: false, message: NAME_ALREADY_EXISTS };
  }

  addGroupMember(groupSam: string, memberSam: string, opts: GroupMemberWriteOptions = {}): DirOpResult {
    return this.addGroupMembers(groupSam, [memberSam], opts);
  }

  addGroupMembers(groupSam: string, memberSams: string[], opts: GroupMemberWriteOptions = {}): DirOpResult {
    this.expireMemberships();
    const group = this.findGroupEntry(groupSam);
    if (!group) return { ok: false, message: `Cannot find an object with identity: '${groupSam}'.` };
    const groupDn = formatDN(group.dn);
    const resolved: DirectoryEntry[] = [];
    for (const sam of memberSams) {
      const member = this.findGroupMemberEntry(sam);
      if (!member) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
      const nesting = this.nestingProblem(group, member);
      if (nesting) return { ok: false, message: nesting };
      if (this.holdsMember(group, formatDN(member.dn))) {
        if (opts.permissiveModify === false) return { ok: false, message: MEMBER_ALREADY_IN_GROUP };
        continue;
      }
      resolved.push(member);
    }
    for (const member of resolved) {
      this.tree.addMember(group.dn, formatDN(member.dn), opts.ttlSeconds);
    }
    return { ok: true, message: '' };
  }

  removeGroupMember(groupSam: string, memberSam: string, opts: GroupMemberWriteOptions = {}): DirOpResult {
    return this.removeGroupMembers(groupSam, [memberSam], opts);
  }

  removeGroupMembers(groupSam: string, memberSams: string[], opts: GroupMemberWriteOptions = {}): DirOpResult {
    this.expireMemberships();
    const group = this.findGroupEntry(groupSam);
    if (!group) return { ok: false, message: `Cannot find an object with identity: '${groupSam}'.` };
    const held: string[] = [];
    for (const sam of memberSams) {
      const member = this.findGroupMemberEntry(sam);
      if (!member) return { ok: false, message: `Cannot find an object with identity: '${sam}'.` };
      const memberDn = formatDN(member.dn);
      if (!this.holdsMember(group, memberDn)) {
        if (opts.permissiveModify === false) return { ok: false, message: MEMBER_NOT_IN_GROUP };
        continue;
      }
      held.push(memberDn);
    }
    if (held.length > 0) {
      this.tree.modifyEntry(group.dn, [{ op: 'delete', type: 'member', values: held }]);
    }
    return { ok: true, message: '' };
  }

  private holdsMember(group: DirectoryEntry, memberDn: string): boolean {
    return (group.attributes.get('member') ?? []).some(v => v.toLowerCase() === memberDn.toLowerCase());
  }

  private nestingProblem(group: DirectoryEntry, member: DirectoryEntry): string | null {
    if (!hasObjectClass(member, 'group')) return null;
    const container = groupTypeParts(this.groupTypeOf(group)).scope;
    const nested = groupTypeParts(this.groupTypeOf(member)).scope;
    return groupNestingProblem(container, nested);
  }

  private groupTypeOf(entry: DirectoryEntry): number {
    const raw = firstOf(entry.attributes.get('grouptype'));
    const parsed = raw === undefined ? NaN : parseInt(raw, 10);
    return Number.isNaN(parsed) ? groupTypeValue('Global', 'Security') : parsed;
  }

  private expireMemberships(): void { this.tree.expireLinks(); }

  memberTimeToLive(groupSam: string): Map<string, number> {
    const group = this.findGroupEntry(groupSam);
    return group ? this.tree.linkTtls(group.dn) : new Map();
  }

  /** `Get-ADGroupMember` — direct members only, each tagged by kind so a caller can distinguish a nested Global group, a cross-domain `foreignSecurityPrincipal`, or a plain user/computer (real AD's AGDLP model). */
  getGroupMembersDetailed(groupSam: string): Array<{ sam: string; dn: string; guid: string; sid: string; objectClass: 'user' | 'computer' | 'group' | 'foreignSecurityPrincipal' }> {
    this.expireMemberships();
    const group = this.findGroupEntry(groupSam);
    if (!group) return [];
    const out: Array<{ sam: string; dn: string; guid: string; sid: string; objectClass: 'user' | 'computer' | 'group' | 'foreignSecurityPrincipal' }> = [];
    for (const dnStr of group.attributes.get('member') ?? []) {
      let dn: DistinguishedName;
      try { dn = parseDN(dnStr); } catch { continue; }
      const entry = this.tree.getByDn(dn);
      if (!entry) continue;
      const sam = firstOf(entry.attributes.get('samaccountname'));
      if (!sam) continue;
      const objectClass: 'user' | 'computer' | 'group' | 'foreignSecurityPrincipal' = hasObjectClass(entry, 'foreignSecurityPrincipal')
        ? 'foreignSecurityPrincipal' : hasObjectClass(entry, 'group')
        ? 'group' : hasObjectClass(entry, 'computer') ? 'computer' : 'user';
      out.push({
        sam, dn: formatDN(entry.dn), objectClass,
        guid: firstOf(entry.attributes.get('objectguid')), sid: firstOf(entry.attributes.get('objectsid')),
      });
    }
    return out;
  }

  /** Resolve a member DN string back to its sAMAccountName (real AD's `member`/`memberOf` store DNs, not names — callers want the friendlier sam). */
  private samOfDn(dnStr: string): string | null {
    let dn: DistinguishedName;
    try { dn = parseDN(dnStr); } catch { return null; }
    const entry = this.tree.getByDn(dn);
    return entry ? firstOf(entry.attributes.get('samaccountname')) || null : null;
  }

  // ─── Computers ──────────────────────────────────────────────────────

  /** Creates the computer account — the side effect of a successful domain join (P6), or DC promotion for the DC's own account. */
  newComputer(name: string, machineSecret: string): DirOpResult {
    const res = this.tree.addEntry(this.computerDn(name), {
      objectClass: ['top', 'person', 'organizationalPerson', 'user', 'computer'],
      cn: [name],
      sAMAccountName: [`${name}$`],
      userAccountControl: [String(USER_ACCOUNT_CONTROL.WORKSTATION_TRUST_ACCOUNT)],
      userPassword: [machineSecret],
      servicePrincipalName: [`HOST/${name}`, `HOST/${name}.${this.dnsName}`],
    });
    if (!res.ok) return creationOutcome(res);
    this.joinGroupByDn('Domain Computers', this.computerDn(name));
    return { ok: true, message: '' };
  }

  private findComputerEntry(name: string): DirectoryEntry | null {
    // `cn` holds the bare machine name, but callers resolving a group
    // member identity (PRD-Wecutil.md §2.1 P2) pass the real
    // `sAMAccountName` form ("<Name>$", precedent §1.3) — strip the
    // trailing `$` before searching so both forms resolve.
    const cn = name.endsWith('$') ? name.slice(0, -1) : name;
    const computers = (attr: string, value: string) => this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr, value })
      .filter(e => hasObjectClass(e, 'computer'));
    const [bySam] = computers('sAMAccountName', `${cn}$`);
    if (bySam) return bySam;
    const [byName] = computers('cn', cn).filter(e => firstOf(e.attributes.get('samaccountname')) === '' || firstOf(e.attributes.get('samaccountname')) === `${cn}$`);
    return byName ?? null;
  }

  /** Creates the DC's own computer account under the Domain Controllers OU at promotion time — a distinct container and UAC flag (SERVER_TRUST_ACCOUNT) from a regular domain-joined workstation, matching real AD. */
  promoteDomainController(name: string, machineSecret: string): DirOpResult {
    const dcOuDn = this.ouDn('Domain Controllers');
    const controllers = this.listDomainControllers();
    const joinsExistingControllers = controllers.some((dc) => dc.name.toLowerCase() !== name.toLowerCase());
    this.servedController = name;
    this.rids.serve(name);
    if (joinsExistingControllers && this.tree.getByDn(this.cnDn(name, dcOuDn))) return { ok: false, message: NAME_ALREADY_EXISTS };
    const pool = this.rids.obtainFirstPool();
    if (pool === null) return { ok: false, message: RID_NOT_ALLOCATED };
    const accountRid = joinsExistingControllers ? this.rids.firstUnissued(pool) : FOUNDING_CONTROLLER_RID;
    const res = this.tree.addEntry(this.cnDn(name, dcOuDn), {
      objectClass: ['top', 'person', 'organizationalPerson', 'user', 'computer'],
      cn: [name],
      sAMAccountName: [`${name}$`],
      objectSid: [this.sidOf(accountRid)],
      userAccountControl: [String(USER_ACCOUNT_CONTROL.SERVER_TRUST_ACCOUNT)],
      userPassword: [machineSecret],
      servicePrincipalName: [
        `ldap/${name}`, `ldap/${name}.${this.dnsName}`, `ldap/${name}.${this.dnsName}/${this.dnsName}`,
        `GC/${name}.${this.dnsName}/${this.dnsName}`,
        `HOST/${name}`, `HOST/${name}.${this.dnsName}`,
        `RestrictedKrbHost/${name}`, `RestrictedKrbHost/${name}.${this.dnsName}`,
      ],
    });
    if (res.ok) this.rids.openFirstPool(pool, joinsExistingControllers ? accountRid + 1 : FIRST_ACCOUNT_RID);
    return creationOutcome(res);
  }

  /** `Get-ADDomainController` (PRD-Windows-Server-Advanced.md §5 P5) — every computer account under the Domain Controllers OU, real or replicated in from a partner. */
  listDomainControllers(): AdComputer[] {
    return this.listComputers().filter(c => c.dn.toLowerCase().includes('ou=domain controllers,'));
  }

  getComputer(name: string): AdComputer | null {
    this.expireMemberships();
    const entry = this.findComputerEntry(name);
    return entry ? this.projectComputer(entry) : null;
  }

  listComputers(): AdComputer[] {
    this.expireMemberships();
    return this.tree.allDescendants(this.tree.getRootDn()).filter(e => hasObjectClass(e, 'computer')).map(e => this.projectComputer(e));
  }

  private projectComputer(entry: DirectoryEntry): AdComputer {
    return {
      name: firstOf(entry.attributes.get('cn')),
      dn: formatDN(entry.dn),
      machineSecret: firstOf(entry.attributes.get('userpassword')),
      enabled: isEnabledFromUac(entry.attributes.get('useraccountcontrol')),
      servicePrincipalNames: entry.attributes.get('serviceprincipalname') ?? [],
      sam: firstOf(entry.attributes.get('samaccountname')),
      sid: firstOf(entry.attributes.get('objectsid')),
      creatorSid: firstOf(entry.attributes.get('ms-ds-creatorsid')) || undefined,
      guid: firstOf(entry.attributes.get('objectguid')),
      lastLogonDate: fileTimeInstant(firstOf(entry.attributes.get('lastlogontimestamp'))),
    };
  }

  /** Every user/computer object carrying at least one SPN — `Get-ADObject -Filter {ServicePrincipalName -like "*"}`, the basis for cross-object duplicate-SPN detection. */
  listObjectsWithSpns(): Array<{ name: string; servicePrincipalNames: string[] }> {
    const users = this.listUsers().filter(u => u.servicePrincipalNames.length > 0).map(u => ({ name: u.sam, servicePrincipalNames: u.servicePrincipalNames }));
    const computers = this.listComputers().filter(c => c.servicePrincipalNames.length > 0).map(c => ({ name: c.name, servicePrincipalNames: c.servicePrincipalNames }));
    return [...users, ...computers];
  }

  checkComputerSecret(name: string, secret: string): boolean {
    const entry = this.findComputerEntry(name);
    if (!entry) return false;
    return isEnabledFromUac(entry.attributes.get('useraccountcontrol')) && firstOf(entry.attributes.get('userpassword')) === secret;
  }

  findComputerByServicePrincipal(servicePrincipal: string): string | null {
    const wanted = servicePrincipal.toLowerCase();
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'present', attr: 'servicePrincipalName' })
      .filter((candidate) => hasObjectClass(candidate, 'computer')
        && (candidate.attributes.get('serviceprincipalname') ?? []).some((value) => value.toLowerCase() === wanted));
    return entry === undefined ? null : firstOf(entry.attributes.get('cn')) || null;
  }

  /** The computer account's long-term secret — for `KdcSession` to derive a machine principal's Kerberos key from (mirrors `getUserSecret`). */
  getComputerSecret(name: string): string | null {
    const entry = this.findComputerEntry(name);
    return entry ? firstOf(entry.attributes.get('userpassword')) || null : null;
  }

  /** `Set-ADComputer -Identity <name> -AllowedToDelegateTo <svc1,svc2,...>` (PRD-Windows-Server-Advanced.md §5 P10) — the `msDS-AllowedToDelegateTo` multi-valued attribute S4U2Proxy checks. */
  renameComputerSam(name: string, newSam: string): DirOpResult {
    const entry = this.findComputerEntry(name);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${name}'.` };
    const holders = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: newSam })
      .filter(e => e !== entry);
    if (newSam === '' || holders.length > 0) return { ok: false, message: 'The specified account already exists' };
    this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'sAMAccountName', values: [newSam] }]);
    return { ok: true, message: '' };
  }

  setAllowedToDelegateTo(name: string, targetServiceNames: string[]): DirOpResult {
    const entry = this.findComputerEntry(name);
    if (!entry) return { ok: false, message: `Cannot find an object with identity: '${name}'.` };
    this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'msDS-AllowedToDelegateTo', values: targetServiceNames }]);
    return { ok: true, message: '' };
  }

  /** Whether `delegatingComputerName`'s `msDS-AllowedToDelegateTo` lists `targetServiceName` — the S4U2Proxy gate (`KdcSession.handleS4U2Proxy`). */
  isDelegationAllowedFrom(delegatingComputerName: string, targetServiceName: string): boolean {
    const entry = this.findComputerEntry(delegatingComputerName);
    if (!entry) return false;
    const allowed = entry.attributes.get('msds-allowedtodelegateto') ?? [];
    return allowed.some(v => v.toLowerCase() === targetServiceName.toLowerCase());
  }

  /**
   * Creates the `krbtgt` account the KDC uses to encrypt every ticket-
   * granting ticket, if it doesn't already exist (idempotent — real DC
   * promotion creates it exactly once). Disabled and excluded from
   * `Domain Users`, matching real AD's krbtgt: it never interactively
   * logs on, it only exists to hold the KDC's own long-term key.
   */
  ensureKrbtgtPrincipal(secret: string): DirOpResult {
    if (this.findUserEntry('krbtgt')) return { ok: true, message: '' };
    const created = this.createUserEntry('krbtgt', {
      rid: BUILT_IN_USER_RIDS.krbtgt,
      password: secret, fullName: 'Key Distribution Center Service Account',
      containerDn: this.usersOuDn, enabled: false,
      attributes: { description: 'Key Distribution Center Service Account' },
    });
    if (created.ok) this.addGroupMember('Denied RODC Password Replication Group', 'krbtgt');
    this.protectAdministrators();
    return created;
  }

  resolveSidToSam(identity: string): string {
    if (!identity.startsWith('S-1-5-')) return identity;
    const [entry] = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr: 'objectSid', value: identity });
    return entry ? firstOf(entry.attributes.get('samaccountname')) : identity;
  }

  deniedRight(targetDn: string, right: string): boolean {
    return this.getAcl(targetDn)?.some(ace => ace.accessControlType === 'Deny' && ace.rights === right) ?? false;
  }

  accessControl(): DirectoryAccessControl {
    return new DirectoryAccessControl(this);
  }

  protected resolveTargetEntry(rawDn: string): DirectoryEntry | null {
    try {
      const parsed = parseDN(rawDn);
      const direct = this.tree.getByDn(parsed);
      if (direct) return direct;
    } catch { /* not a valid DN */ }
    return this.tree.getByDn(this.ouDn(this.resolveIdentity(rawDn)));
  }

  completeCreation(dn: DistinguishedName, creation: ObjectCreation): void {
    const entry = this.tree.getByDn(dn);
    if (entry === null) return;
    if (creation.owner !== undefined) this.secure(entry, { owner: creation.owner });
    if (creation.creator !== undefined) this.grantToCreator(entry, creation.creator);
    const stamps: Modification[] = [];
    if (!entry.attributes.has('whencreated')) stamps.push({ op: 'replace', type: 'whenCreated', values: [this.now().toISOString()] });
    if (entry.attributes.has('userpassword') && !entry.attributes.has('pwdlastset')) stamps.push({ op: 'replace', type: 'pwdLastSet', values: [fileTimeValue(this.now())] });
    if (stamps.length > 0) this.tree.modifyEntry(dn, stamps);
    this.schema.adopt(entry);
    if (hasObjectClass(entry, 'computer')) this.joinGroupByDn('Domain Computers', dn);
    else if (hasObjectClass(entry, 'user')) this.joinGroupByDn('Domain Users', dn);
  }

  private joinGroupByDn(groupSam: string, memberDn: DistinguishedName): void {
    const group = this.findGroupEntry(groupSam);
    if (group && !this.holdsMember(group, formatDN(memberDn))) this.tree.addMember(group.dn, formatDN(memberDn));
  }

  private grantToCreator(entry: DirectoryEntry, creator: string): void {
    const granted = this.accessControl().creatorRules(entry.attributes.get('objectclass')?.at(-1) ?? 'top', creator);
    if (granted.length > 0) this.secure(entry, { rules: [...this.securityAt(entry).rules, ...granted] });
  }

  private secure(entry: DirectoryEntry, change: Partial<ObjectSecurity>): void {
    this.acls.set(formatDN(entry.dn).toLowerCase(), { ...this.securityAt(entry), ...change });
    this.tree.modifyEntry(entry.dn, []);
  }

  private moveAcl(from: DistinguishedName, to: DistinguishedName | null): void {
    const security = this.acls.get(formatDN(from).toLowerCase());
    if (security === undefined) return;
    this.acls.delete(formatDN(from).toLowerCase());
    if (to !== null) this.acls.set(formatDN(to).toLowerCase(), security);
  }

  getAcl(dn: string): AdAccessRule[] | null {
    const entry = this.resolveTargetEntry(dn);
    return entry === null ? null : [...this.securityAt(entry).rules];
  }

  securityAt(entry: DirectoryEntry): ObjectSecurity {
    const stored = this.acls.get(formatDN(entry.dn).toLowerCase()) ?? { rules: [] };
    if (hasObjectClass(entry, 'groupPolicyContainer')) return { ...stored, rules: accessRulesOf(this.gpoSecurity(entry), sid => this.trusteeAt(sid).trustee) };
    if (!stored.rules.some(rule => rule.identitySam.startsWith('S-1-'))) return stored;
    return { ...stored, rules: stored.rules.map(rule => (rule.identitySam.startsWith('S-1-') ? { ...rule, identitySam: this.trusteeAt(rule.identitySam).trustee } : rule)) };
  }

  ownerOf(entry: DirectoryEntry): string {
    return this.securityAt(entry).owner ?? `${this.domainSidPrefix}-${DOMAIN_ADMINS_RID}`;
  }

  describeSecurity(dn: string): { owner: string; isProtected: boolean } | null {
    const entry = this.resolveTargetEntry(dn);
    if (entry === null) return null;
    const { trustee } = this.trusteeAt(this.ownerOf(entry));
    return { owner: trustee.includes('\\') || trustee.startsWith('S-1-') ? trustee : `${this.netbiosName}\\${trustee}`, isProtected: this.securityAt(entry).isProtected === true };
  }

  securityDescriptorOf(entry: DirectoryEntry): string {
    if (hasObjectClass(entry, 'groupPolicyContainer')) return `O:${this.ownerOf(entry)}${this.gpoSecurity(entry)}`;
    const sidOf = (name: string): string | null => this.sidOfTrustee(name);
    const security = this.securityAt(entry);
    return descriptorOf({ ...security, rules: security.rules.filter(rule => describesInSddl(rule, sidOf)) }, this.ownerOf(entry), name => sidOf(name) ?? name);
  }

  writeSecurityDescriptor(dn: DistinguishedName, descriptor: string): void {
    const entry = this.tree.getByDn(dn);
    if (entry === null) return;
    const { owner, isProtected, rules } = objectSecurityOf(descriptor, sid => this.trusteeAt(sid).trustee);
    if (owner !== undefined) this.secure(entry, { owner: this.sidOfTrustee(directoryTrustee(owner)) ?? owner });
    if (hasObjectClass(entry, 'groupPolicyContainer')) {
      this.changeGpo(firstOf(entry.attributes.get('displayname')), 'nTSecurityDescriptor', descriptor.slice(descriptor.indexOf('D:')));
      return;
    }
    const unexpressed = this.securityAt(entry).rules.filter(rule => !describesInSddl(rule, name => this.sidOfTrustee(name)));
    this.secure(entry, { rules: [...rules, ...unexpressed], isProtected });
  }

  replicatedAttributes(entry: DirectoryEntry): Record<string, string[]> {
    const attributes = Object.fromEntries([...entry.attributes].filter(([name]) => !NON_REPLICATED_ATTRIBUTES.has(name)));
    const isSecured = this.acls.has(formatDN(entry.dn).toLowerCase()) && !hasObjectClass(entry, 'groupPolicyContainer');
    return isSecured ? { ...attributes, [SECURITY_DESCRIPTOR]: [this.securityDescriptorOf(entry)] } : attributes;
  }

  protected sidOfTrustee(name: string): string | null {
    return name.startsWith('S-1-') ? name : this.trusteeSid(name, '');
  }

  setAcl(dn: string, rules: AdAccessRule[], owner?: string): DirOpResult {
    const entry = this.resolveTargetEntry(dn);
    if (!entry) return { ok: false, message: `Cannot find path '${dn}' because it does not exist.` };
    const ownerSid = owner === undefined ? undefined : this.sidOfTrustee(owner);
    if (ownerSid === null) return { ok: false, message: UNRESOLVED_TRUSTEE };
    if (ownerSid !== undefined && ownerSid !== this.ownerOf(entry)) this.secure(entry, { owner: ownerSid });
    if (hasObjectClass(entry, 'groupPolicyContainer')) {
      const security = securityOfAccessRules(rules, name => this.sidOfTrustee(name) ?? name);
      return this.changeGpo(firstOf(entry.attributes.get('displayname')), 'nTSecurityDescriptor', security);
    }
    this.secure(entry, { rules: rules.map(r => ({ ...r, identitySam: this.resolveSidToSam(r.identitySam) })) });
    return { ok: true, message: '' };
  }

  protectAdministrators(): void {
    const holder = this.tree.getByDn(this.adminSdHolderDn);
    if (holder === null) return;
    const wanted = this.securityDescriptorOf(holder);
    const accounts = this.tree.search(this.tree.getRootDn(), 'sub', { kind: 'present', attr: 'sAMAccountName' });
    for (const entry of accounts.filter(account => this.isProtectedAccount(account))) {
      if (this.securityDescriptorOf(entry) !== wanted) this.secure(entry, { ...this.securityAt(holder), owner: this.ownerOf(holder) });
      if (firstOf(entry.attributes.get('admincount')) !== '1') this.tree.modifyEntry(entry.dn, [{ op: 'replace', type: 'adminCount', values: ['1'] }]);
    }
  }

  private isProtectedAccount(entry: DirectoryEntry): boolean {
    const isGroup = hasObjectClass(entry, 'group');
    if (hasObjectClass(entry, 'computer') || (!isGroup && !hasObjectClass(entry, 'user'))) return false;
    if (isGroup && this.projectGroup(entry).category !== 'Security') return false;
    const { sids } = directoryRequester(this.tree, firstOf(entry.attributes.get('samaccountname')));
    return isProtectedPrincipal(firstOf(entry.attributes.get('objectsid')), sids, this.domainSidPrefix);
  }

  // ─── Identity resolution / LDAP bind ────────────────────────────────

  /** Resolves an AD "-Identity"-style argument (a full DN, a UPN, or a bare sAMAccountName) down to a plain sam, for cmdlets and LDAP simple-bind names alike. */
  resolveIdentity(identity: string): string {
    if (identity.includes('=')) {
      const named = this.samOfDn(identity);
      if (named !== null) return named;
      try {
        const v = leafValue(parseDN(identity));
        if (v !== null) return v;
      } catch { /* not a valid DN — fall through to UPN/bare handling */ }
    }
    if (identity.includes('@')) return identity.split('@')[0];
    return identity;
  }

  /** An `LdapBindCheck` backed by this directory's user/computer passwords — for `LdapServerHandler` to authenticate simple binds against. */
  getBindCheck(): LdapBindCheck {
    return {
      checkBind: (name, password) => {
        const qualified = /^([^\\=]+)\\(.+)$/.exec(name);
        if (qualified !== null) {
          const domain = qualified[1].toLowerCase();
          if (domain !== this.netbiosName.toLowerCase() && domain !== this.dnsName.toLowerCase()) return false;
          name = qualified[2];
        }
        if (name.includes('=') && this.samOfDn(name) === null) return false;
        const sam = this.resolveIdentity(name);
        return this.checkPassword(sam, password) || this.checkComputerSecret(sam.replace(/\$$/, ''), password);
      },
    };
  }
}

function dnEqualsOu(dn: DistinguishedName, ou: DistinguishedName): boolean {
  return formatDN(dn).toLowerCase() === formatDN(ou).toLowerCase();
}
function leafOuName(dn: DistinguishedName): string {
  return dn[0]?.[0]?.value ?? '';
}
