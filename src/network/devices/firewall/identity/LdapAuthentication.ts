import type { TcpStack } from '../../../tcp/TcpStack';
import type { X509Certificate } from '../../../pki/X509Certificate';
import { CertificateVerifier } from '../../../pki/CertificateVerifier';
import type { TlsClientConfig } from '../../../tls/TlsClientSession';
import {
  dialLdap, type LdapClient, type LdapSearchResultItem,
} from '../../windows/server/ad/ldap/LdapClient';
import { escapeFilterValue, parseFilter, type LdapFilter } from '../../windows/server/ad/ldap/LdapFilter';

export type LdapBindType = 'simple' | 'regular' | 'anonymous';
export type LdapSecurity = 'disable' | 'starttls' | 'ldaps';
export type GroupMemberCheck = 'user-attr' | 'group-object' | 'posix-group-object';

export interface LdapServerProfile {
  readonly port: number;
  readonly baseDn: string;
  readonly cnid: string;
  readonly bindType: LdapBindType;
  readonly username: string;
  readonly password: string;
  readonly security: LdapSecurity;
  readonly identityCheck: boolean;
  readonly caCertificate?: string;
  readonly memberAttribute: string;
  readonly groupMemberCheck: GroupMemberCheck;
  readonly groupSearchBase: string;
  readonly groupObjectFilter: string;
  readonly recursive: boolean;
  readonly oneLevel?: boolean;
  readonly alsoRead?: readonly string[];
}

export interface LdapAuthenticationDeps {
  readonly tcp: TcpStack;
  readonly authority: (name: string) => X509Certificate | undefined;
}

export interface LdapAuthenticationResult {
  readonly kind: 'accept' | 'reject' | 'unreachable';
  readonly groups: readonly string[];
  readonly attributes?: ReadonlyMap<string, readonly string[]>;
}

const REJECTED: LdapAuthenticationResult = { kind: 'reject', groups: [] };
const UNREACHABLE: LdapAuthenticationResult = { kind: 'unreachable', groups: [] };
const MAX_NESTED_GROUPS = 256;

export function authenticateOverLdap(
  deps: LdapAuthenticationDeps, address: string, serverName: string,
  profile: LdapServerProfile, user: string, password: string,
): LdapAuthenticationResult {
  const client = openChannel(deps, address, serverName, profile);
  if (client === null) return UNREACHABLE;
  try {
    return authenticateOn(client, profile, user, password);
  } finally {
    client.unbind();
  }
}

function openChannel(
  deps: LdapAuthenticationDeps, address: string, serverName: string, profile: LdapServerProfile,
): LdapClient | null {
  const dialed = dialLdap(deps.tcp, address, profile.port);
  if (!dialed.ok || !dialed.client) return null;
  const client = dialed.client;
  if (profile.security === 'disable') return client;

  const tls = tlsConfigFor(deps, serverName, profile);
  const established = tls !== null && (profile.security === 'ldaps'
    ? client.attachTls(tls).ok
    : client.startTls(tls).ok);
  if (established) return client;
  client.unbind();
  return null;
}

function tlsConfigFor(
  deps: LdapAuthenticationDeps, serverName: string, profile: LdapServerProfile,
): TlsClientConfig | null {
  if (profile.caCertificate === undefined) {
    return { verifier: new CertificateVerifier({ trustAnchors: [] }), allowUntrustedPeer: true };
  }
  const authority = deps.authority(profile.caCertificate);
  if (authority === undefined) return null;
  return {
    verifier: new CertificateVerifier({ trustAnchors: [authority] }),
    serverName,
    verifyHostname: profile.identityCheck,
  };
}

function authenticateOn(
  client: LdapClient, profile: LdapServerProfile, user: string, password: string,
): LdapAuthenticationResult {
  if (password === '' || user === '') return REJECTED;
  if (profile.bindType === 'simple') {
    const dn = `${profile.cnid}=${user},${profile.baseDn}`;
    if (!client.bind(dn, password).ok) return REJECTED;
    const entry = readEntry(client, dn, profile.memberAttribute);
    return { kind: 'accept', groups: entry === undefined ? [] : groupsOf(client, profile, entry, user) };
  }

  const bindAsReader = (): boolean => (profile.bindType === 'anonymous'
    ? client.bind('', '') : client.bind(profile.username, profile.password)).ok;
  if (!bindAsReader()) return REJECTED;
  const entry = findUser(client, profile, user);
  if (entry === undefined) return REJECTED;
  if (!client.bind(entry.dn, password).ok) return REJECTED;
  if (!bindAsReader()) return REJECTED;
  return { kind: 'accept', groups: groupsOf(client, profile, entry, user), attributes: new Map((profile.alsoRead ?? []).map((name) => [name, valuesOf(entry, name)])) };
}

function findUser(client: LdapClient, profile: LdapServerProfile, user: string): LdapSearchResultItem | undefined {
  const filter: LdapFilter = { kind: 'equalityMatch', attr: profile.cnid, value: user };
  return client.search(profile.baseDn, profile.oneLevel ? 'one' : 'sub', filter, [profile.memberAttribute, ...profile.alsoRead ?? []]).entries[0];
}

function readEntry(client: LdapClient, dn: string, attribute: string): LdapSearchResultItem | undefined {
  return client.search(dn, 'base', { kind: 'present', attr: 'objectClass' }, [attribute]).entries[0];
}

function groupsOf(
  client: LdapClient, profile: LdapServerProfile, entry: LdapSearchResultItem, user: string,
): readonly string[] {
  if (profile.groupMemberCheck === 'user-attr') {
    const direct = valuesOf(entry, profile.memberAttribute);
    return profile.recursive ? withNestedGroups(client, profile.memberAttribute, direct) : direct;
  }
  const membership = profile.groupMemberCheck === 'group-object'
    ? `(member=${escapeFilterValue(entry.dn)})` : `(memberUid=${escapeFilterValue(user)})`;
  const base = profile.groupSearchBase === '' ? profile.baseDn : profile.groupSearchBase;
  const filter = groupFilter(profile.groupObjectFilter, membership);
  return filter === null ? [] : client.search(base, 'sub', filter, ['cn']).entries.map(group => group.dn);
}

function groupFilter(declared: string, membership: string): LdapFilter | null {
  try {
    return parseFilter(declared === '' ? membership : `(&${declared}${membership})`);
  } catch {
    return null;
  }
}

function withNestedGroups(client: LdapClient, attribute: string, direct: readonly string[]): readonly string[] {
  const known = new Map(direct.map(dn => [dn.toLowerCase(), dn]));
  const waiting = [...direct];
  while (waiting.length > 0 && known.size < MAX_NESTED_GROUPS) {
    const group = readEntry(client, waiting.shift()!, attribute);
    if (group === undefined) continue;
    for (const parent of valuesOf(group, attribute)) {
      if (known.has(parent.toLowerCase())) continue;
      known.set(parent.toLowerCase(), parent);
      waiting.push(parent);
    }
  }
  return [...known.values()];
}

function valuesOf(entry: LdapSearchResultItem, attribute: string): readonly string[] {
  return entry.attributes
    .filter(held => held.type.toLowerCase() === attribute.toLowerCase())
    .flatMap(held => held.values);
}
