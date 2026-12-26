import type { TcpStack } from '@/network/tcp/TcpStack';
import { bindLdapWithKerberos } from './KerberosLdapBind';
import { rootDnOf } from './DcHostnameDiscovery';
import type { DomainMembership } from './DomainTypes';
import { readDomainUser, type DomainDirectory } from './DomainAccountQueries';

export interface MemberIdentity {
  readonly computerName: string;
  readonly membership: DomainMembership;
}

export interface ListedDomainController {
  readonly hostname: string;
  readonly site: string | null;
}

type Entry = { attributes: ReadonlyArray<{ type: string; values: string[] }> };

const valueOf = (entry: Entry, name: string): string => entry.attributes.find((a) => a.type.toLowerCase() === name)?.values[0] ?? '';

function bindAsMachine(tcpStack: TcpStack, member: MemberIdentity) {
  const session = bindLdapWithKerberos({
    tcpStack, dcAddress: member.membership.dcAddress, domainName: member.membership.dnsName,
    user: `${member.computerName}$`, password: member.membership.machineSecret,
  });
  return session.client ?? null;
}

export function listDomainControllers(tcpStack: TcpStack, member: MemberIdentity): ListedDomainController[] | null {
  const ldap = bindAsMachine(tcpStack, member);
  if (ldap === null) return null;
  const search = ldap.search(`OU=Domain Controllers,${rootDnOf(member.membership.dnsName)}`, 'sub',
    { kind: 'equalityMatch', attr: 'objectClass', value: 'computer' }, ['sAMAccountName', 'site']);
  ldap.unbind();
  return search.entries.flatMap((entry) => {
    const sam = valueOf(entry, 'samaccountname');
    return sam ? [{ hostname: sam.endsWith('$') ? sam.slice(0, -1) : sam, site: valueOf(entry, 'site') || null }] : [];
  });
}

export function openMemberDirectory(tcpStack: TcpStack, member: MemberIdentity): DomainDirectory | null {
  const ldap = bindAsMachine(tcpStack, member);
  if (ldap === null) return null;
  const rootDse = ldap.search('', 'base', { kind: 'present', attr: 'objectClass' }, ['dnsHostName']);
  return {
    rootDn: rootDnOf(member.membership.dnsName),
    controllerName: rootDse.entries[0] ? valueOf(rootDse.entries[0], 'dnshostname') : member.membership.dcAddress,
    search: (base, scope, filter, attributes) => ldap.search(base, scope, filter, attributes).entries,
    close: () => ldap.unbind(),
  };
}

export function readDomainAccount(tcpStack: TcpStack, member: MemberIdentity, sam: string): { enabled: boolean } | null {
  const directory = openMemberDirectory(tcpStack, member);
  if (directory === null) return null;
  const account = readDomainUser(directory, sam);
  directory.close();
  return account === null ? null : { enabled: account.enabled };
}
