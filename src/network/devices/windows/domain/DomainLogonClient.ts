/**
 * DomainLogonClient — real domain logon dialogue (PRD-Windows-Server.md §5
 * P6): dials the DC's LDAP listener, authenticates as the supplied domain
 * account (the same real wire path a domain controller uses to validate
 * any credential — Add-Computer, `net user /domain`, SMB/WinRM domain
 * auth all end up here), then reads back the account's group
 * memberships with a real SearchRequest. No topology-wide shortcut.
 *
 * Authentication is real Kerberos (PRD-Windows-Server-Advanced.md §5 P24):
 * an AS exchange, then a TGS exchange for the DC's own computer account
 * (discovered via `discoverDc`), then an AP-REQ presented as a
 * GSSAPI SASL bind — not the plaintext simple bind this used before. Every
 * failure point still surfaces the exact same observable message a
 * plaintext bind failure produced.
 */

import type { TcpStack } from '@/network/tcp/TcpStack';
import { discoverDc, rootDnOf } from './DcHostnameDiscovery';
import type { DomainMembership, DomainPrincipal, DomainSession, DomainTokenIdentity } from './DomainTypes';
import type { LdapFilter } from '@/network/devices/windows/server/ad/ldap/LdapFilter';
import { groupTypeParts } from '@/network/devices/windows/server/ad/adGroup';
import { isBuiltinAlias, type TokenDomainGroup } from '@/network/devices/windows/security/AccessToken';
import { bindLdapWithKerberos } from './KerberosLdapBind';
import { KrbErrorCode } from '@/network/kerberos/types';
import type { LdapClient } from '@/network/devices/windows/server/ad/ldap/LdapClient';

export type DomainLogonCause = 'unknown-user' | 'bad-password' | 'disabled';
export interface DomainLogonResult { ok: boolean; message: string; session?: DomainSession; cause?: DomainLogonCause }

/** The leaf CN of a formatted DN string, e.g. `CN=Domain Admins,CN=Users,DC=lab,DC=local` → `Domain Admins`. */
function leafCn(dn: string): string | null {
  const m = /^CN=([^,]+)/i.exec(dn);
  return m ? m[1] : null;
}

function causeOfKerberosError(code: number | undefined): DomainLogonCause | undefined {
  if (code === KrbErrorCode.KDC_ERR_C_PRINCIPAL_UNKNOWN) return 'unknown-user';
  if (code === KrbErrorCode.KDC_ERR_PREAUTH_FAILED) return 'bad-password';
  if (code === KrbErrorCode.KDC_ERR_CLIENT_REVOKED) return 'disabled';
  return undefined;
}

export interface PrimaryGroup { readonly rid: number; readonly name: string }

const DOMAIN_USERS: PrimaryGroup = { rid: 513, name: 'Domain Users' };
export const DOMAIN_COMPUTERS: PrimaryGroup = { rid: 515, name: 'Domain Computers' };
export const DOMAIN_CONTROLLERS: PrimaryGroup = { rid: 516, name: 'Domain Controllers' };

export interface DirectoryAccountView { readonly name: string; readonly sid: string; readonly memberOf: readonly string[]; readonly groupType: number }

export function logonDomainUser(tcpStack: TcpStack, membership: DomainMembership, sam: string, password: string): DomainLogonResult {
  const trustFailed: DomainLogonResult = { ok: false, message: 'The trust relationship between this workstation and the primary domain failed.' };
  const badCredential: DomainLogonResult = { ok: false, message: 'The user name or password is incorrect.' };

  const dcHostname = discoverDc(tcpStack, membership.dcAddress, membership.dnsName)?.hostname ?? null;
  if (!dcHostname) return trustFailed;

  const session = bindLdapWithKerberos({
    tcpStack, dcAddress: membership.dcAddress, domainName: membership.dnsName,
    user: sam, password,
  });
  if (session.failure === 'no-network-path') return trustFailed;
  if (session.failure !== undefined || !session.client) return { ...badCredential, cause: causeOfKerberosError(session.kerberosErrorCode) };
  const ldap = session.client;

  const found = readSession(ldap, membership, sam);
  ldap.unbind();
  return { ok: true, message: '', session: found };
}

function readSession(ldap: LdapClient, membership: DomainMembership, sam: string): DomainSession {
  const groups = readGroups(ldap, membership, sam);
  const token = readTokenIdentity(ldap, membership, sam);
  return { netbiosName: membership.netbiosName, sam, groups, ...(token ? { token } : {}) };
}

export function expandTokenIdentity(
  domainNetbiosName: string, subject: DirectoryAccountView | null, groupAt: (dn: string) => DirectoryAccountView | null,
  primaryGroup: PrimaryGroup = DOMAIN_USERS,
): DomainTokenIdentity | null {
  if (!subject || subject.sid === '') return null;
  const primary = `${subject.sid.slice(0, subject.sid.lastIndexOf('-'))}-${primaryGroup.rid}`;
  const found = new Map<string, TokenDomainGroup>([[primary, { sid: primary, name: `${domainNetbiosName}\\${primaryGroup.name}`, domainLocal: false }]]);
  const visit = (account: DirectoryAccountView): void => {
    for (const dn of account.memberOf) {
      const group = groupAt(dn);
      if (!group || group.sid === '' || found.has(group.sid)) continue;
      found.set(group.sid, {
        sid: group.sid, domainLocal: groupTypeParts(group.groupType).scope === 'DomainLocal',
        name: `${isBuiltinAlias(group.sid) ? 'BUILTIN' : domainNetbiosName}\\${group.name}`,
      });
      visit(group);
    }
  };
  visit(subject);
  return { userSid: subject.sid, groups: [...found.values()] };
}

export function tokenIdentitySids(identity: DomainTokenIdentity | null): string[] {
  return identity === null ? [] : [identity.userSid, ...identity.groups.map(group => group.sid)];
}

export function readTokenIdentity(
  ldap: LdapClient, membership: DomainMembership, sam: string, primaryGroup: PrimaryGroup = DOMAIN_USERS,
): DomainTokenIdentity | null {
  const root = rootDnOf(membership.dnsName);
  const read = (base: string, scope: 'base' | 'sub', filter: LdapFilter): DirectoryAccountView | null => {
    const entry = ldap.search(base, scope, filter, ['sAMAccountName', 'objectSid', 'memberOf', 'groupType']).entries[0];
    if (!entry) return null;
    const valuesOf = (type: string): string[] => entry.attributes.find(a => a.type.toLowerCase() === type)?.values ?? [];
    return { name: valuesOf('samaccountname')[0] ?? '', sid: valuesOf('objectsid')[0] ?? '', memberOf: valuesOf('memberof'), groupType: Number(valuesOf('grouptype')[0] ?? 0) };
  };
  return expandTokenIdentity(membership.netbiosName, read(root, 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam }),
    dn => read(dn, 'base', { kind: 'present', attr: 'objectClass' }), primaryGroup);
}

function readGroups(ldap: LdapClient, membership: DomainMembership, sam: string): string[] {
  const search = ldap.search(rootDnOf(membership.dnsName), 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam }, ['memberOf']);
  const memberOfDns = search.entries[0]?.attributes.find(a => a.type.toLowerCase() === 'memberof')?.values ?? [];
  return memberOfDns.map(leafCn).filter((g): g is string => g !== null);
}

export function lookupDomainPrincipal(
  tcpStack: TcpStack, membership: DomainMembership, bind: { user: string; password: string }, identity: string,
): DomainPrincipal | null {
  const session = bindLdapWithKerberos({
    tcpStack, dcAddress: membership.dcAddress, domainName: membership.dnsName, user: bind.user, password: bind.password,
  });
  if (session.failure !== undefined || !session.client) return null;
  const found = session.client.search(
    rootDnOf(membership.dnsName), 'sub', { kind: 'equalityMatch', attr: /^S-1-/i.test(identity) ? 'objectSid' : 'sAMAccountName', value: identity },
    ['sAMAccountName', 'objectSid', 'objectClass'],
  );
  session.client.unbind();
  const entry = found.entries[0];
  if (entry === undefined) return null;
  const valuesOf = (type: string): readonly string[] => entry.attributes.find((attribute) => attribute.type.toLowerCase() === type)?.values ?? [];
  return {
    account: `${membership.netbiosName}\\${valuesOf('samaccountname')[0] ?? identity}`,
    kind: valuesOf('objectclass').some((value) => value.toLowerCase() === 'group') ? 'Group' : 'User',
    sid: valuesOf('objectsid')[0] ?? '',
  };
}

export function lookupDomainSession(
  tcpStack: TcpStack, membership: DomainMembership, bind: { user: string; password: string }, sam: string,
): DomainSession | null {
  const session = bindLdapWithKerberos({
    tcpStack, dcAddress: membership.dcAddress, domainName: membership.dnsName, user: bind.user, password: bind.password,
  });
  if (session.failure !== undefined || !session.client) return null;
  const found = readSession(session.client, membership, sam);
  session.client.unbind();
  return found;
}
