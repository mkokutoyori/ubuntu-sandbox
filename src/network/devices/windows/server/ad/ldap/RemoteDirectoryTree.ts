import type { LdapClient, LdapOpResult } from './LdapClient';
import { DirectoryTree, type DirectoryEntry, type Modification, type SearchScope, type SearchVisibility, type TreeOpResult } from './DirectoryTree';
import { formatDN, parseDN, type DistinguishedName } from './LdapDN';
import type { LdapFilter } from './LdapFilter';
import { ldapFailureText } from './ldapDiagnostic';
import { LdapResultCode, type LdapControl, type PartialAttribute } from './LdapMessage';
import { expiringMemberAttribute, LINK_TTL_OID, parseExpiringLink, SHOW_DEACTIVATED_LINK_OID, SHOW_DELETED_OID } from './directoryControls';

export class DirectoryRefusal extends Error {}
export class DirectoryWriteRefusal extends DirectoryRefusal {}

const EVERY_OBJECT: LdapFilter = { kind: 'present', attr: 'objectClass' };
const SECURITY = 'ntsecuritydescriptor';
const REQUESTED = ['*', 'nTSecurityDescriptor'];
const HELD_BY_THE_SERVER: ReadonlySet<string> = new Set(['objectsid', 'memberof', 'badpwdcount', 'badpasswordtime']);
const PASSWORD = 'userpassword';
const PASSWORD_LAST_SET = 'pwdlastset';
const MUST_CHANGE = '0';
const CHANGED_NOW = '-1';

const WITH_DELETED: LdapControl[] = [SHOW_DELETED_OID, SHOW_DEACTIVATED_LINK_OID].map((controlType) => ({ controlType, criticality: true }));
const DELETED_OBJECTS = 'deleted objects';

function liesAmongDeleted(dn: DistinguishedName): boolean {
  return dn.some((rdn) => rdn[0].value.toLowerCase() === DELETED_OBJECTS);
}

class RemoteEntry implements DirectoryEntry {
  readonly replMeta = null;
  private loaded: Map<string, DirectoryEntry> | null = null;

  constructor(
    readonly dn: DistinguishedName,
    readonly attributes: Map<string, string[]>,
    readonly security: string | null,
    private readonly readChildren: () => DirectoryEntry[],
  ) {}

  get children(): Map<string, DirectoryEntry> {
    this.loaded ??= new Map(this.readChildren().map((child) => [formatDN([child.dn[0]]).toLowerCase(), child]));
    return this.loaded;
  }
}

export class RemoteDirectoryTree extends DirectoryTree {
  private readonly entries = new Map<string, RemoteEntry | null>();
  private readonly searches = new Map<string, DirectoryEntry[]>();
  private rootAttributes: Map<string, string[]> | null = null;

  constructor(private readonly client: LdapClient, namingContext: string) {
    super(namingContext);
  }

  rootDse(attribute: string): string {
    this.rootAttributes ??= new Map(
      (this.client.search('', 'base', EVERY_OBJECT).entries[0]?.attributes ?? []).map((held) => [held.type.toLowerCase(), held.values]),
    );
    return this.rootAttributes.get(attribute.toLowerCase())?.[0] ?? '';
  }

  constructed(dn: string, attribute: string): string {
    return this.client.search(dn, 'base', EVERY_OBJECT, [attribute]).entries[0]?.attributes[0]?.values[0] ?? '';
  }

  operate(attribute: string, value: string): void {
    this.settled(this.client.modify('', [{ operation: 'add', modification: { type: attribute, values: [value] } }]));
  }

  securityOf(dn: string): string {
    return this.read(dn)?.security ?? '';
  }

  writeSecurity(dn: string, descriptor: string): void {
    this.settled(this.client.modify(dn, [{ operation: 'replace', modification: { type: 'nTSecurityDescriptor', values: [descriptor] } }]));
  }

  override getByDn(dn: DistinguishedName): DirectoryEntry | null {
    return this.read(formatDN(dn));
  }

  override search(baseDn: DistinguishedName, scope: SearchScope, filter: LdapFilter, visibility: SearchVisibility = {}): DirectoryEntry[] {
    const base = formatDN(baseDn);
    const showsDeleted = visibility.deleted === true;
    const key = JSON.stringify([base.toLowerCase(), scope, filter, showsDeleted]);
    const known = this.searches.get(key);
    if (known !== undefined) return known;
    const outcome = this.client.search(base, scope, filter, REQUESTED, undefined, showsDeleted ? WITH_DELETED : []);
    const code = outcome.result.resultCode;
    if (!outcome.ok && code !== LdapResultCode.noSuchObject && code !== LdapResultCode.referral) {
      throw new DirectoryRefusal(ldapFailureText(outcome.result, 'Unable to contact the server.'));
    }
    const found = outcome.entries.map((item) => this.remember(item.dn, item.attributes));
    this.searches.set(key, found);
    return found;
  }

  override allDescendants(dn: DistinguishedName, visibility: SearchVisibility = {}): DirectoryEntry[] {
    return this.search(dn, 'sub', EVERY_OBJECT, visibility);
  }

  undelete(dn: DistinguishedName, target: DistinguishedName): void {
    this.settled(this.client.modify(formatDN(dn), [
      { operation: 'delete', modification: { type: 'isDeleted', values: [] } },
      { operation: 'replace', modification: { type: 'distinguishedName', values: [formatDN(target)] } },
    ], WITH_DELETED));
  }

  override addEntry(dn: DistinguishedName, attributes: Record<string, string[]>): TreeOpResult {
    const sent = Object.entries(attributes).filter(([type, values]) => values.length > 0 && !HELD_BY_THE_SERVER.has(type.toLowerCase())
      && (type.toLowerCase() !== PASSWORD_LAST_SET || values[0] === MUST_CHANGE));
    return this.settled(this.client.add(formatDN(dn), sent.map(([type, values]) => ({ type, values }))));
  }

  override modifyEntry(dn: DistinguishedName, changes: readonly Modification[]): TreeOpResult {
    const setsPassword = changes.some((change) => change.type.toLowerCase() === PASSWORD);
    const sent = changes.flatMap((change) => this.expressed(change, setsPassword));
    if (sent.length === 0) return { ok: true, message: '' };
    return this.settled(this.client.modify(formatDN(dn), sent.map(({ op, type, values }) => ({ operation: op, modification: { type, values } }))));
  }

  override deleteEntry(dn: DistinguishedName): TreeOpResult {
    return this.settled(this.client.delete(formatDN(dn), liesAmongDeleted(dn) ? WITH_DELETED : undefined));
  }

  override renameEntry(dn: DistinguishedName, newRdn: string, deleteOldRdn: boolean, newSuperior?: DistinguishedName): TreeOpResult {
    return this.settled(this.client.modifyDN(formatDN(dn), newRdn, deleteOldRdn, newSuperior === undefined ? undefined : formatDN(newSuperior)));
  }

  override addMember(groupDn: DistinguishedName, memberDn: string, ttlSeconds?: number): TreeOpResult {
    const type = ttlSeconds === undefined ? 'member' : expiringMemberAttribute(ttlSeconds);
    return this.modifyEntry(groupDn, [{ op: 'add', type, values: [memberDn] }]);
  }

  override linkTtls(groupDn: DistinguishedName): Map<string, number> {
    const outcome = this.client.search(formatDN(groupDn), 'base', EVERY_OBJECT, ['member'], undefined, [{ controlType: LINK_TTL_OID, criticality: false }]);
    const members = outcome.entries[0]?.attributes.find((attribute) => attribute.type.toLowerCase() === 'member')?.values ?? [];
    return new Map(members.map(parseExpiringLink).filter((link) => link !== null).map((link) => [link.dn.toLowerCase(), link.seconds]));
  }

  override expireLinks(): void {}

  override recordLocally(): void {}

  private read(dn: string): RemoteEntry | null {
    const key = dn.toLowerCase();
    if (!this.entries.has(key)) {
      this.entries.set(key, null);
      const wanted = parseDN(dn);
      this.search(wanted, 'base', EVERY_OBJECT, { deleted: liesAmongDeleted(wanted) });
    }
    return this.entries.get(key) ?? null;
  }

  private remember(dn: string, attributes: readonly PartialAttribute[]): RemoteEntry {
    const key = dn.toLowerCase();
    const known = this.entries.get(key);
    if (known) return known;
    this.rememberAttributeNames(attributes.map((attribute) => attribute.type));
    const held = new Map(attributes.map((attribute) => [attribute.type.toLowerCase(), [...attribute.values]]));
    const security = held.get(SECURITY)?.[0] ?? null;
    held.delete(SECURITY);
    const parsed = parseDN(dn);
    const entry = new RemoteEntry(parsed, held, security, () => this.search(parsed, 'one', EVERY_OBJECT));
    this.entries.set(key, entry);
    return entry;
  }

  private expressed(change: Modification, setsPassword: boolean): Modification[] {
    const type = change.type.toLowerCase();
    if (HELD_BY_THE_SERVER.has(type)) return [];
    if (type === 'lockouttime' && change.values.length === 0) return [{ ...change, values: ['0'] }];
    if (type !== PASSWORD_LAST_SET || change.values[0] === MUST_CHANGE) return [change];
    return setsPassword ? [] : [{ ...change, values: [CHANGED_NOW] }];
  }

  private settled(outcome: LdapOpResult): TreeOpResult {
    this.entries.clear();
    this.searches.clear();
    if (outcome.ok) return { ok: true, message: '' };
    if (outcome.result.resultCode === LdapResultCode.entryAlreadyExists) return { ok: false, message: 'entryAlreadyExists' };
    if (outcome.result.resultCode === LdapResultCode.noSuchObject) return { ok: false, message: 'noSuchObject' };
    throw new DirectoryWriteRefusal(ldapFailureText(outcome.result, 'The server is unwilling to process the request.'));
  }
}
