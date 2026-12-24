import type { TcpStack } from '@/network/tcp/TcpStack';
import { bindLdapWithKerberos } from './KerberosLdapBind';
import { rootDnOf } from './DcHostnameDiscovery';
import type { DomainMembership } from './DomainTypes';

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

export function readDomainAccount(tcpStack: TcpStack, member: MemberIdentity, sam: string): { enabled: boolean } | null {
  const ldap = bindAsMachine(tcpStack, member);
  if (ldap === null) return null;
  const search = ldap.search(rootDnOf(member.membership.dnsName), 'sub',
    { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam }, ['userAccountControl', 'objectClass']);
  ldap.unbind();
  const entry = search.entries.find((candidate) => !candidate.attributes.some((a) => a.type.toLowerCase() === 'objectclass' && a.values.some((v) => v.toLowerCase() === 'computer')));
  if (!entry) return null;
  const control = Number(valueOf(entry, 'useraccountcontrol') || '0');
  return { enabled: (control & 2) === 0 };
}
