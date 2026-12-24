import type { DirectoryStore } from '@/network/devices/windows/server/ad/DirectoryStore';
import type { DirectoryEntry } from '@/network/devices/windows/server/ad/ldap/DirectoryTree';
import { LdapResultCode } from '@/network/devices/windows/server/ad/ldap/LdapMessage';
import { formatDN, parseDN, type DistinguishedName } from '@/network/devices/windows/server/ad/ldap/LdapDN';
import { DEFAULT_GROUPS } from '@/network/devices/windows/server/ad/adDefaultObjects';
import {
  LAPS_ACE_OBJECT, LAPS_ENCRYPTED_HISTORY, LAPS_ENCRYPTED_PASSWORD, LAPS_EXPIRATION, LAPS_PASSWORD,
  LAPS_SCHEMA_ATTRIBUTES, SELF_PRINCIPAL, decodeLapsSecret, isLapsAttribute, openLapsSecret,
  readProtectedLapsSecret,
} from './LapsAttributes';
import { fromFileTime, toFileTime } from '../fileTime';

export type LapsAccess = 'read' | 'write';
export type LapsGrant = 'self' | 'read' | 'reset';

const GRANT_RIGHTS: Record<LapsGrant, string> = {
  self: 'LapsSelfWrite', read: 'LapsReadPassword', reset: 'LapsResetExpiration',
};

export interface LapsPasswordView {
  readonly computerName: string;
  readonly distinguishedName: string;
  readonly account: string;
  readonly password: string | null;
  readonly updatedAt: Date | null;
  readonly expiresAt: Date | null;
  readonly source: string;
  readonly decryptionStatus: string;
  readonly authorizedDecryptor: string;
}

export interface LapsTarget { readonly name: string; readonly dn: string }
export type LapsOutcome<T> = { readonly value: T } | { readonly error: string };

const attributeOf = (entry: DirectoryEntry, name: string): string[] => entry.attributes.get(name.toLowerCase()) ?? [];

export class LapsDirectory {
  constructor(private readonly store: DirectoryStore) {}

  missingSchemaAttributes(): string[] {
    const known = new Set(this.store.listSchemaAttributes().map(a => a.ldapDisplayName.toLowerCase()));
    return LAPS_SCHEMA_ATTRIBUTES.map(a => a.ldapDisplayName).filter(name => !known.has(name.toLowerCase()));
  }

  addSchemaAttribute(name: string): void {
    const schema = LAPS_SCHEMA_ATTRIBUTES.find(a => a.ldapDisplayName === name);
    if (schema) this.store.newAttribute(schema);
  }

  accessResult(subject: string, dn: DistinguishedName, attribute: string, access: LapsAccess): number {
    if (!isLapsAttribute(attribute)) return LdapResultCode.success;
    if (access === 'write' && this.missingSchemaAttributes().some(name => name.toLowerCase() === attribute.toLowerCase())) {
      return LdapResultCode.undefinedAttributeType;
    }
    const isExpiration = attribute.toLowerCase() === LAPS_EXPIRATION.toLowerCase();
    if (access === 'read' && isExpiration) return LdapResultCode.success;
    const allowed = this.identitiesOf(subject);
    const grants = this.grantsOn(dn);
    const holds = (grant: LapsGrant): boolean =>
      grants.some(ace => ace.rights === GRANT_RIGHTS[grant] && allowed.has(ace.identity));
    const granted = allowed.has('domain admins')
      || (access === 'write' && this.isSelf(subject, dn) && grants.some(ace => ace.rights === GRANT_RIGHTS.self))
      || (access === 'write' && isExpiration && holds('reset'))
      || (access === 'read' && holds('read'));
    return granted ? LdapResultCode.success : LdapResultCode.insufficientAccessRights;
  }

  grant(kind: LapsGrant, identity: string, principals: readonly string[], cmdlet: string): LapsOutcome<LapsTarget> {
    const target = this.container(identity);
    if (!target) return { error: this.notFound(identity) };
    const names: string[] = [];
    for (const principal of principals) {
      const resolved = this.principal(principal);
      if (resolved === null) {
        return { error: `The '${principal}' account appears to be an isolated name but is not a well-known name. Please use a fully qualified name instead, such as "LAPSAdmins@contoso.com" or "contoso\\LAPSAdmins"` };
      }
      if (resolved === undefined) return { error: `${cmdlet}: ${this.notFound(principal)}` };
      names.push(resolved);
    }
    const dn = formatDN(target.dn);
    const kept = this.store.getAcl(dn) ?? [];
    const missing = names.filter(name => !kept.some(ace => ace.rights === GRANT_RIGHTS[kind] && ace.identitySam.toLowerCase() === name.toLowerCase()));
    this.store.setAcl(dn, [...kept, ...missing.map(identitySam => ({
      identitySam, rights: GRANT_RIGHTS[kind], accessControlType: 'Allow' as const,
      objectType: LAPS_ACE_OBJECT, inheritanceType: 'Descendents', inheritedObjectType: 'computer',
    }))]);
    return { value: { name: this.nameOf(target), dn } };
  }

  extendedRightHolders(identity: string): LapsOutcome<{ dn: string; holders: string[] }> {
    const target = this.container(identity);
    if (!target) return { error: this.notFound(identity) };
    const readers = this.grantsOn(target.dn)
      .filter(ace => ace.rights === GRANT_RIGHTS.read || ace.rights === 'ExtendedRight' || ace.rights === 'GenericAll')
      .map(ace => `${this.store.netbiosName}\\${ace.displayName}`);
    return {
      value: {
        dn: formatDN(target.dn),
        holders: [...new Set(['NT AUTHORITY\\SYSTEM', `${this.store.netbiosName}\\Domain Admins`, ...readers])],
      },
    };
  }

  expire(identity: string, subject: string, when: Date): LapsOutcome<string> {
    const entry = this.computer(identity);
    if (!entry) return { error: this.notFound(identity) };
    if (this.accessResult(subject, entry.dn, LAPS_EXPIRATION, 'write') !== LdapResultCode.success) return { error: 'Access is denied.' };
    this.store.getTree().modifyEntry(entry.dn, [{ op: 'replace', type: LAPS_EXPIRATION, values: [toFileTime(when).toString()] }]);
    return { value: formatDN(entry.dn) };
  }

  read(identity: string, subject: string, includeHistory: boolean): LapsOutcome<LapsPasswordView[]> {
    const entry = this.computer(identity);
    if (!entry) return { error: this.notFound(identity) };
    if (this.accessResult(subject, entry.dn, LAPS_PASSWORD, 'read') !== LdapResultCode.success) return { error: 'Access is denied.' };
    const groups = this.identitiesOf(subject);
    return { value: lapsViews(this.nameOf(entry), formatDN(entry.dn), name => attributeOf(entry, name), decryptor => groups.has(bareName(decryptor)), includeHistory) };
  }

  identitiesOf(subject: string): Set<string> {
    const out = new Set<string>();
    const sam = this.store.resolveIdentity(bareQualified(subject));
    out.add(sam.toLowerCase());
    const [entry] = this.bySam(sam);
    if (sam.toLowerCase() === 'administrator') out.add('domain admins');
    const visit = (current: DirectoryEntry): void => {
      for (const dn of attributeOf(current, 'memberOf')) {
        const group = this.store.getTree().getByDn(parseDN(dn));
        const name = group ? attributeOf(group, 'sAMAccountName')[0]?.toLowerCase() : undefined;
        if (!group || !name || out.has(name)) continue;
        out.add(name);
        visit(group);
      }
    };
    if (entry) visit(entry);
    return out;
  }

  private grantsOn(dn: DistinguishedName): Array<{ identity: string; displayName: string; rights: string }> {
    const rootLength = this.store.getTree().getRootDn().length;
    const out: Array<{ identity: string; displayName: string; rights: string }> = [];
    for (let level = dn; level.length >= rootLength; level = level.slice(1)) {
      for (const ace of this.store.getAcl(formatDN(level)) ?? []) {
        if (ace.accessControlType === 'Allow') out.push({ identity: ace.identitySam.toLowerCase(), displayName: ace.identitySam, rights: ace.rights });
      }
      if (level.length === rootLength) break;
    }
    return out;
  }

  private isSelf(subject: string, dn: DistinguishedName): boolean {
    const entry = this.store.getTree().getByDn(dn);
    const sam = entry ? attributeOf(entry, 'sAMAccountName')[0]?.toLowerCase() : undefined;
    return sam !== undefined && sam === this.store.resolveIdentity(bareQualified(subject)).toLowerCase();
  }

  private principal(raw: string): string | null | undefined {
    if (raw === SELF_PRINCIPAL) return raw;
    const isolated = !/[\\@=]/.test(raw) && !raw.startsWith('S-1-');
    if (isolated && !DEFAULT_GROUPS.some(group => group.cn.toLowerCase() === raw.toLowerCase())) return null;
    const sam = this.store.resolveIdentity(bareQualified(raw));
    if (sam.startsWith('S-1-')) {
      const [bySid] = this.search('objectSid', sam);
      return bySid ? attributeOf(bySid, 'sAMAccountName')[0] : undefined;
    }
    const [entry] = this.bySam(sam);
    return entry ? attributeOf(entry, 'sAMAccountName')[0] : undefined;
  }

  private search(attr: string, value: string): DirectoryEntry[] {
    const tree = this.store.getTree();
    return tree.search(tree.getRootDn(), 'sub', { kind: 'equalityMatch', attr, value });
  }

  private bySam(sam: string): DirectoryEntry[] { return this.search('sAMAccountName', sam); }

  private byDn(raw: string): DirectoryEntry | null {
    if (!raw.includes('=')) return null;
    try { return this.store.getTree().getByDn(parseDN(raw)); } catch { return null; }
  }

  private container(identity: string): DirectoryEntry | null {
    return this.byDn(identity) ?? this.search('ou', identity)[0] ?? null;
  }

  private computer(identity: string): DirectoryEntry | null {
    const byDn = this.byDn(identity);
    if (byDn) return byDn;
    const suffix = `.${this.store.dnsName}`.toLowerCase();
    const name = identity.toLowerCase().endsWith(suffix) ? identity.slice(0, -suffix.length) : identity.replace(/\$$/, '');
    return this.bySam(`${name}$`)[0] ?? null;
  }

  private nameOf(entry: DirectoryEntry): string { return entry.dn[0]?.[0]?.value ?? ''; }

  private notFound(identity: string): string {
    return `Cannot find an object with identity: '${identity}' under: '${formatDN(this.store.getTree().getRootDn())}'.`;
  }
}

export function bareName(account: string): string {
  return account.slice(account.lastIndexOf('\\') + 1).split('@')[0].toLowerCase();
}

function bareQualified(name: string): string {
  return name.includes('=') ? name : name.slice(name.lastIndexOf('\\') + 1);
}

export function lapsViews(
  computerName: string, distinguishedName: string, attribute: (name: string) => string[],
  mayDecrypt: (principal: string) => boolean, includeHistory: boolean,
): LapsPasswordView[] {
  const expiration = attribute(LAPS_EXPIRATION)[0];
  const expiresAt = expiration ? fromFileTime(BigInt(expiration)) : null;
  const base = { computerName, distinguishedName };
  const [clear] = attribute(LAPS_PASSWORD);
  if (clear) {
    const secret = decodeLapsSecret(clear);
    return [{
      ...base, account: secret.account, password: secret.password, updatedAt: secret.updatedAt, expiresAt,
      source: 'CleartextPassword', decryptionStatus: 'NotApplicable', authorizedDecryptor: 'NotApplicable',
    }];
  }
  const encrypted = (text: string, source: string, expires: Date | null): LapsPasswordView => {
    const guarded = readProtectedLapsSecret(text);
    const secret = mayDecrypt(guarded.decryptor) ? openLapsSecret(guarded) : null;
    return {
      ...base, account: secret?.account ?? '', password: secret?.password ?? null, updatedAt: guarded.updatedAt, expiresAt: expires,
      source, decryptionStatus: secret ? 'Success' : 'Unauthorized', authorizedDecryptor: guarded.decryptor,
    };
  };
  return [
    ...attribute(LAPS_ENCRYPTED_PASSWORD).map(text => encrypted(text, 'EncryptedPassword', expiresAt)),
    ...(includeHistory ? attribute(LAPS_ENCRYPTED_HISTORY).map(text => encrypted(text, 'EncryptedPasswordHistory', null)) : []),
  ];
}
