import type { AdAccessRule } from './AdTypes';
import { DirectoryStore, type DirOpResult } from './DirectoryStore';
import { findOptionalFeature } from './adOptionalFeatures';
import { DEFAULT_AD_FUNCTIONAL_LEVEL, functionalLevelOfRank } from './adFunctionalLevels';
import { accessRulesOf, describesInSddl, securityOfAccessRules } from './gpoSecurity';
import type { DirectoryEntry } from './ldap/DirectoryTree';
import { ENABLE_OPTIONAL_FEATURE, ROLE_OPERATIONS, type FsmoRole } from './ldap/directoryOperations';
import type { LdapClient } from './ldap/LdapClient';
import { DirectoryWriteRefusal, RemoteDirectoryTree } from './ldap/RemoteDirectoryTree';
import { formatDN, parseDN } from './ldap/LdapDN';
import type { AttributeSchema, ObjectClassSchema, SchemaOpResult } from './schema/SchemaValidator';

const UNRESOLVED_TRUSTEE = 'Some or all identity references could not be translated.';

export interface RemoteDomain {
  readonly dnsName: string;
}

function netbiosNameHeldBy(tree: RemoteDirectoryTree, dnsName: string): string {
  const [crossRef] = tree.search(parseDN(`CN=Partitions,${tree.rootDse('configurationNamingContext')}`), 'one', { kind: 'equalityMatch', attr: 'dnsRoot', value: dnsName });
  return crossRef?.attributes.get('netbiosname')?.[0] ?? dnsName.split('.')[0].toUpperCase();
}

export class RemoteDirectoryStore extends DirectoryStore {
  private readonly remote: RemoteDirectoryTree;

  constructor(client: LdapClient, domain: RemoteDomain, now: () => Date) {
    const tree = new RemoteDirectoryTree(client, domain.dnsName.split('.').map((label) => `DC=${label}`).join(','));
    super(domain.dnsName, netbiosNameHeldBy(tree, domain.dnsName), '', { skipSeed: true, now, tree });
    this.remote = tree;
  }

  get answeringServer(): string {
    return this.remote.rootDse('dnsHostName').split('.')[0];
  }

  takeRole(role: FsmoRole): void {
    this.remote.operate(ROLE_OPERATIONS[role], '1');
  }

  forestRoleHolder(role: 'SchemaMaster' | 'DomainNamingMaster'): string {
    const container = role === 'SchemaMaster' ? 'CN=Schema' : 'CN=Partitions';
    const owner = this.remote.constructed(`${container},${this.getConfigurationNamingContext()}`, 'fSMORoleOwner');
    return /^CN=NTDS Settings,CN=([^,]+),/i.exec(owner)?.[1] ?? '';
  }

  domainModeServed(): string {
    return (functionalLevelOfRank(Number(this.remote.rootDse('domainFunctionality'))) ?? DEFAULT_AD_FUNCTIONAL_LEVEL).domainMode;
  }

  override forestMode(): string {
    return (functionalLevelOfRank(Number(this.remote.rootDse('forestFunctionality'))) ?? DEFAULT_AD_FUNCTIONAL_LEVEL).forestMode;
  }

  override enableOptionalFeature(name: string, scopeDn: string): DirOpResult {
    const feature = findOptionalFeature(name);
    if (feature === null || !this.admitsFeature(feature)) return super.enableOptionalFeature(name, scopeDn);
    this.remote.operate(ENABLE_OPTIONAL_FEATURE, `${scopeDn}:${feature.guid}`);
    return { ok: true, message: '' };
  }

  override newAttribute(definition: AttributeSchema): SchemaOpResult {
    this.schema.adoptPublished();
    return super.newAttribute(definition);
  }

  override newObjectClass(definition: ObjectClassSchema): SchemaOpResult {
    this.schema.adoptPublished();
    return super.newObjectClass(definition);
  }

  override getAcl(dn: string): AdAccessRule[] | null {
    const entry = this.resolveTargetEntry(dn);
    return entry === null ? null : accessRulesOf(this.securityDescriptorOf(entry), (sid) => this.trusteeAt(sid).trustee);
  }

  override setAcl(dn: string, rules: AdAccessRule[]): DirOpResult {
    const entry = this.resolveTargetEntry(dn);
    if (entry === null) return super.setAcl(dn, rules);
    const sidOf = (name: string): string | null => this.sidOfTrustee(name);
    if (!rules.every((rule) => describesInSddl(rule, sidOf))) return { ok: false, message: UNRESOLVED_TRUSTEE };
    const current = this.securityDescriptorOf(entry);
    const wanted = securityOfAccessRules(rules, (name) => sidOf(name) ?? name, /D:([A-Z]*)/.exec(current)?.[1] ?? '');
    if (wanted !== current) this.remote.writeSecurity(formatDN(entry.dn), wanted);
    return { ok: true, message: '' };
  }

  override securityDescriptorOf(entry: DirectoryEntry): string {
    return this.remote.securityOf(formatDN(entry.dn));
  }

  protected override gpoSecurity(entry: DirectoryEntry): string {
    return this.securityDescriptorOf(entry);
  }

  protected override joinDefaultGroup(): void {}

  protected override deletePrincipal(entry: DirectoryEntry): DirOpResult {
    return this.softOrHardDelete(entry);
  }

  protected override softOrHardDelete(entry: DirectoryEntry): DirOpResult {
    return this.remote.deleteEntry(entry.dn);
  }
}

export function reportingRefusals<T extends object>(store: T): T {
  return new Proxy(store, {
    get(target, property) {
      const member: unknown = Reflect.get(target, property, target);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]): unknown => {
        try {
          return member.apply(target, args) as unknown;
        } catch (refusal) {
          if (refusal instanceof DirectoryWriteRefusal) return { ok: false, message: refusal.message };
          throw refusal;
        }
      };
    },
  });
}
