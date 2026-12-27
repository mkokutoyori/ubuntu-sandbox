import type { DirectoryAuditPort, DirectoryGroupScope } from '../../../DirectoryAuditPort';
import { groupTypeParts } from '../adGroup';
import { isEnabledFromUac } from '../adUser';
import type { DirectoryTree, TreeOpResult } from './DirectoryTree';
import { parseDN, type DistinguishedName } from './LdapDN';

type AuditedKind = 'computer' | 'user' | 'group';

interface AuditedObject {
  readonly kind: AuditedKind;
  readonly sam: string;
  readonly scope: DirectoryGroupScope;
  readonly attributes: ReadonlyMap<string, readonly string[]>;
}

interface Changes {
  has(attribute: string): boolean;
  readonly size: number;
}

const PASSWORD_ATTRIBUTES = ['userpassword', 'pwdlastset'] as const;
const SEPARATELY_AUDITED: ReadonlySet<string> = new Set([...PASSWORD_ATTRIBUTES, 'memberof', 'lockouttime', 'badpwdcount', 'badpasswordtime']);
const GROUP_ATTRIBUTES_NOT_AUDITED: ReadonlySet<string> = new Set(['member', 'memberof', 'managedby']);

const firstOf = (object: AuditedObject, attribute: string): string => object.attributes.get(attribute)?.[0] ?? '';

function kindOf(attributes: ReadonlyMap<string, readonly string[]>): AuditedKind | null {
  const classes = (attributes.get('objectclass') ?? []).map((name) => name.toLowerCase());
  if (classes.includes('computer')) return 'computer';
  if (classes.includes('user')) return 'user';
  const securityGroup = classes.includes('group') && groupTypeParts(Number(attributes.get('grouptype')?.[0] ?? 0)).category === 'Security';
  return securityGroup ? 'group' : null;
}

function auditedObject(tree: DirectoryTree, dn: DistinguishedName): AuditedObject | null {
  const entry = tree.getByDn(dn);
  const kind = entry === null ? null : kindOf(entry.attributes);
  if (entry === null || kind === null) return null;
  const { scope } = groupTypeParts(Number(entry.attributes.get('grouptype')?.[0] ?? 0));
  return {
    kind, sam: entry.attributes.get('samaccountname')?.[0] ?? '', scope: scope === 'DomainLocal' ? 'Local' : scope,
    attributes: new Map([...entry.attributes].map(([name, values]) => [name, [...values]])),
  };
}

function changesBetween(before: AuditedObject, after: AuditedObject): Changes {
  const text = (object: AuditedObject, name: string): string => (object.attributes.get(name) ?? []).join('\n');
  return new Set([...before.attributes.keys(), ...after.attributes.keys()].filter((name) => text(before, name) !== text(after, name)));
}

export class DirectoryWriteAudit {
  constructor(private readonly tree: DirectoryTree, private readonly port: DirectoryAuditPort) {}

  recording(subject: string, dn: DistinguishedName, write: () => TreeOpResult): TreeOpResult {
    const before = auditedObject(this.tree, dn);
    const outcome = write();
    if (!outcome.ok) return outcome;
    const after = auditedObject(this.tree, dn);
    if (before === null && after !== null) this.created(after, subject);
    else if (before !== null && after === null) this.deleted(before, subject);
    else if (before !== null && after !== null) this.changed(before, after, subject);
    return outcome;
  }

  private created(object: AuditedObject, subject: string): void {
    if (object.kind === 'group') this.port.groupCreated(object.sam, object.scope, subject);
    else if (object.kind === 'computer') this.port.computerCreated(object.sam, subject, this.computerAttributes(object));
    else this.port.accountCreated(object.sam, subject);
  }

  private deleted(object: AuditedObject, subject: string): void {
    if (object.kind === 'group') this.port.groupDeleted(object.sam, object.scope, subject);
    else if (object.kind === 'computer') this.port.computerDeleted(object.sam, subject);
    else this.port.accountDeleted(object.sam, subject);
  }

  private changed(before: AuditedObject, after: AuditedObject, subject: string): void {
    const changes = changesBetween(before, after);
    if (changes.size === 0) return;
    const renamed = before.sam.toLowerCase() !== after.sam.toLowerCase();
    if (after.kind === 'group') this.groupChanged(before, after, subject, renamed ? after.sam : undefined);
    else this.accountChanged(before, after, changes, subject);
    if (renamed) this.port.accountRenamed(before.sam, after.sam, subject);
  }

  private accountChanged(before: AuditedObject, after: AuditedObject, changes: Changes, subject: string): void {
    if (changes.has('userpassword')) this.port.passwordReset(after.sam, subject);
    const wasEnabled = isEnabledFromUac([firstOf(before, 'useraccountcontrol')]);
    const isEnabled = isEnabledFromUac([firstOf(after, 'useraccountcontrol')]);
    if (after.kind === 'user' && wasEnabled !== isEnabled) {
      if (isEnabled) this.port.accountEnabled(after.sam, subject);
      else this.port.accountDisabled(after.sam, subject);
    }
    if (after.kind === 'user' && Number(firstOf(before, 'lockouttime')) > 0 && Number(firstOf(after, 'lockouttime')) === 0) {
      this.port.accountUnlocked(after.sam, subject);
    }
    const others = [...before.attributes.keys(), ...after.attributes.keys()].some((name) => changes.has(name) && !SEPARATELY_AUDITED.has(name));
    if (after.kind === 'computer') {
      if (others || changes.has('userpassword')) this.port.computerChanged(after.sam, subject, this.computerAttributes(after, changes));
    } else if (others) this.port.accountChanged(after.sam, subject);
  }

  private groupChanged(before: AuditedObject, after: AuditedObject, subject: string, renamedTo: string | undefined): void {
    const membersOf = (object: AuditedObject): readonly string[] => object.attributes.get('member') ?? [];
    const missingFrom = (list: readonly string[], other: readonly string[]): string[] =>
      list.filter((dn) => !other.some((candidate) => candidate.toLowerCase() === dn.toLowerCase()));
    for (const dn of missingFrom(membersOf(after), membersOf(before))) this.port.groupMemberAdded(after.sam, this.samAt(dn), after.scope, subject);
    for (const dn of missingFrom(membersOf(before), membersOf(after))) this.port.groupMemberRemoved(after.sam, this.samAt(dn), after.scope, subject);
    const changes = changesBetween(before, after);
    const others = [...before.attributes.keys(), ...after.attributes.keys()].some((name) => changes.has(name) && !GROUP_ATTRIBUTES_NOT_AUDITED.has(name));
    if (others) this.port.groupChanged(after.sam, after.scope, subject, renamedTo);
  }

  private samAt(dn: string): string {
    return this.tree.getByDn(parseDN(dn))?.attributes.get('samaccountname')?.[0] ?? dn;
  }

  private computerAttributes(object: AuditedObject, only?: Changes): Record<string, string> {
    const shown = (attribute: string): string | null => (only === undefined || only.has(attribute) ? object.attributes.get(attribute)?.join(' ') ?? null : null);
    const fields: ReadonlyArray<readonly [string, string | null]> = [
      ['SamAccountName', shown('samaccountname')], ['DisplayName', shown('displayname')],
      ['DnsHostName', shown('dnshostname')], ['ServicePrincipalNames', shown('serviceprincipalname')],
    ];
    return Object.fromEntries(fields.filter((entry): entry is readonly [string, string] => entry[1] !== null));
  }
}
