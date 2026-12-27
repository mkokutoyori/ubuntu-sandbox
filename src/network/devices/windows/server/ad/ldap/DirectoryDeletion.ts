import { WIN32_MESSAGES } from '../../../Win32Messages';
import { isDeletedEntry, isRecycledEntry, type DirectoryEntry, type DirectoryTree, type Modification } from './DirectoryTree';
import { formatDN, parentOf, type AttributeTypeAndValue, type DistinguishedName } from './LdapDN';
import {
  ERROR_DS_ATT_IS_NOT_ON_OBJ, ERROR_DS_CANT_DELETE, ERROR_DS_CHILDREN_EXIST, ERROR_DS_ILLEGAL_MOD_OPERATION,
  ERROR_DS_NO_PARENT_OBJECT, ERROR_DS_OBJ_NOT_FOUND, ERROR_DS_OBJ_STRING_NAME_EXISTS,
} from './ldapDiagnostic';
import { LdapResultCode } from './LdapMessage';

export interface DirectoryLifetimes {
  readonly deletedObjectDays: number;
  readonly tombstoneDays: number;
}

export interface DirectoryDeletionHost {
  readonly tree: DirectoryTree;
  readonly container: DistinguishedName;
  recycleBinEnabled(): boolean;
  now(): Date;
}

export interface DeletionRefusal {
  readonly resultCode: number;
  readonly win32: number;
}

const DELETED_MARK = '\nDEL:';
const MAX_MANGLED_NAME = 255;
const DAY_MS = 86_400_000;
const NEVER_KEPT: readonly string[] = ['objectCategory', 'sAMAccountType'];
const KEPT_ON_A_TOMBSTONE: ReadonlySet<string> = new Set([
  'ntsecuritydescriptor', 'attributeid', 'attributesyntax', 'dnreferenceupdate', 'dnshostname', 'flatname', 'governsid', 'grouptype',
  'instancetype', 'ldapdisplayname', 'legacyexchangedn', 'ms-ds-creatorsid', 'msmqownerid', 'ncname', 'objectclass', 'distinguishedname',
  'objectguid', 'objectsid', 'omsyntax', 'proxiedobjectname', 'name', 'replpropertymetadata', 'samaccountname', 'securityidentifier',
  'sidhistory', 'subclassof', 'systemflags', 'trustpartner', 'trustdirection', 'trusttype', 'trustattributes', 'useraccountcontrol',
  'usnchanged', 'usncreated', 'whencreated', 'msds-portldap', 'isdeleted', 'isrecycled', 'lastknownparent', 'msds-lastknownrdn', 'whenchanged',
]);

const refused = (resultCode: number, win32: number): DeletionRefusal => ({ resultCode, win32 });
const replacing = (type: string, value: string): Modification => ({ op: 'replace', type, values: [value] });

function isSecurityAccount(entry: DirectoryEntry): boolean {
  return entry.attributes.has('samaccountname');
}

export function deletionRefusalText(refusal: DeletionRefusal): string {
  return WIN32_MESSAGES.get(refusal.win32) ?? '';
}

export function nameBeforeDeletion(entry: DirectoryEntry): string {
  return entry.attributes.get('msds-lastknownrdn')?.[0] ?? entry.dn[0][0].value.split(DELETED_MARK)[0];
}

export class DirectoryDeletion {
  constructor(private readonly host: DirectoryDeletionHost) {}

  remove(dn: DistinguishedName): DeletionRefusal | null {
    const { tree, container } = this.host;
    const entry = tree.getByDn(dn);
    if (entry === null) return refused(LdapResultCode.noSuchObject, ERROR_DS_OBJ_NOT_FOUND);
    if (entry.children.size > 0) return refused(LdapResultCode.notAllowedOnNonLeaf, ERROR_DS_CHILDREN_EXIST);
    if (entry === tree.getByDn(container) || isRecycledEntry(entry)) return refused(LdapResultCode.unwillingToPerform, ERROR_DS_CANT_DELETE);
    if (isDeletedEntry(entry)) return this.removeDeleted(entry);
    this.markDeleted(entry);
    return null;
  }

  undelete(dn: DistinguishedName, target: DistinguishedName): DeletionRefusal | null {
    const { tree, container } = this.host;
    const entry = tree.getByDn(dn);
    if (entry === null) return refused(LdapResultCode.noSuchObject, ERROR_DS_OBJ_NOT_FOUND);
    if (entry === tree.getByDn(container)) return refused(LdapResultCode.unwillingToPerform, ERROR_DS_ILLEGAL_MOD_OPERATION);
    if (!isDeletedEntry(entry) || isRecycledEntry(entry)) return refused(LdapResultCode.noSuchAttribute, ERROR_DS_ATT_IS_NOT_ON_OBJ);
    if (!tree.isWithinTree(target)) return refused(LdapResultCode.unwillingToPerform, ERROR_DS_ILLEGAL_MOD_OPERATION);
    const parent = parentOf(target);
    const holder = parent === null ? null : tree.getByDn(parent);
    if (parent === null || holder === null || isDeletedEntry(holder)) return refused(LdapResultCode.other, ERROR_DS_NO_PARENT_OBJECT);
    if (tree.getByDn(target) !== null) return refused(LdapResultCode.entryAlreadyExists, ERROR_DS_OBJ_STRING_NAME_EXISTS);
    this.rename(entry, target[0][0], parent);
    tree.modifyEntry(entry.dn, [{ op: 'delete', type: 'isDeleted', values: [] }, replacing('whenChanged', this.stamp())]);
    tree.reactivateLinks(entry);
    return null;
  }

  retireTombstones(): void {
    for (const entry of this.deleted()) this.host.tree.modifyEntry(entry.dn, [replacing('isRecycled', 'TRUE')]);
  }

  collectGarbage(lifetimes: DirectoryLifetimes): void {
    const { tree } = this.host;
    for (const entry of this.deleted()) {
      const age = this.host.now().getTime() - Date.parse(entry.attributes.get('whenchanged')?.[0] ?? '');
      const recyclable = this.host.recycleBinEnabled() && !isRecycledEntry(entry);
      if (recyclable && age >= lifetimes.deletedObjectDays * DAY_MS) this.recycle(entry);
      else if (!recyclable && age >= lifetimes.tombstoneDays * DAY_MS) tree.deleteEntry(entry.dn);
    }
  }

  private removeDeleted(entry: DirectoryEntry): DeletionRefusal | null {
    if (!this.host.recycleBinEnabled()) {
      return isSecurityAccount(entry)
        ? refused(LdapResultCode.noSuchObject, ERROR_DS_OBJ_NOT_FOUND) : refused(LdapResultCode.unwillingToPerform, ERROR_DS_CANT_DELETE);
    }
    this.recycle(entry);
    return null;
  }

  private markDeleted(entry: DirectoryEntry): void {
    const { tree, container } = this.host;
    const keepsAttributes = this.host.recycleBinEnabled();
    const { type, value } = entry.dn[0][0];
    const changes = [
      replacing('isDeleted', 'TRUE'), replacing('lastKnownParent', formatDN(entry.dn.slice(1))), replacing('whenChanged', this.stamp()),
      ...(keepsAttributes ? [replacing('msDS-LastKnownRDN', value)] : []),
    ];
    tree.deactivateLinks(entry);
    const suffix = `${DELETED_MARK}${entry.attributes.get('objectguid')?.[0] ?? ''}`;
    this.rename(entry, { type, value: `${value.slice(0, MAX_MANGLED_NAME - suffix.length)}${suffix}` }, container);
    tree.modifyEntry(entry.dn, [...(keepsAttributes ? NEVER_KEPT.map((name): Modification => ({ op: 'delete', type: name, values: [] })) : this.stripping(entry)), ...changes]);
  }

  private recycle(entry: DirectoryEntry): void {
    this.host.tree.modifyEntry(entry.dn, [...this.stripping(entry), replacing('isRecycled', 'TRUE'), replacing('whenChanged', this.stamp())]);
  }

  private stripping(entry: DirectoryEntry): Modification[] {
    const rdnAttribute = entry.dn[0][0].type.toLowerCase();
    return [...entry.attributes.keys()].filter((name) => name !== rdnAttribute && !KEPT_ON_A_TOMBSTONE.has(name))
      .map((name) => ({ op: 'delete', type: name, values: [] }));
  }

  private rename(entry: DirectoryEntry, rdn: AttributeTypeAndValue, parent: DistinguishedName): void {
    const { tree } = this.host;
    const known = formatDN(entry.dn);
    tree.renameEntry(entry.dn, formatDN([[rdn]]), true, parent);
    if (entry.attributes.has('name')) tree.modifyEntry(entry.dn, [replacing('name', rdn.value)]);
    for (const orphan of this.deleted()) {
      if (orphan.attributes.get('lastknownparent')?.[0]?.toLowerCase() !== known.toLowerCase()) continue;
      tree.modifyEntry(orphan.dn, [replacing('lastKnownParent', formatDN(entry.dn))]);
    }
  }

  private deleted(): DirectoryEntry[] {
    const { tree, container } = this.host;
    return [...tree.getByDn(container)?.children.values() ?? []].filter(isDeletedEntry);
  }

  private stamp(): string {
    return this.host.now().toISOString();
  }
}
