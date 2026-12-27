import type { Ticket } from '@/network/kerberos/types';
import type { TcpStack } from '@/network/tcp/TcpStack';
import { RemoteDirectoryStore, type RemoteDomain } from '@/network/devices/windows/server/ad/RemoteDirectoryStore';
import { dialLdap, type LdapClient } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { parseDN } from '@/network/devices/windows/server/ad/ldap/LdapDN';
import { DirectoryRefusal } from '@/network/devices/windows/server/ad/ldap/RemoteDirectoryTree';
import { bindLdapWithKerberos } from '@/network/devices/windows/domain/KerberosLdapBind';

export interface DirectoryTarget {
  readonly server?: string;
  readonly credential?: { readonly username: string; readonly password: string };
  readonly authType?: string;
}

interface RemoteDirectoryHost {
  readonly tcpStack: TcpStack;
  readonly now: () => Date;
}

export interface DirectoryIdentity {
  readonly username: string;
  readonly password: string;
  readonly ticketGranting?: { readonly domain: string; readonly ticket: Ticket; readonly sessionKey: Uint8Array };
}

export interface DirectoryServer {
  readonly address: string;
  readonly port: number;
}

const BASIC = 'basic';
export const UNREACHABLE = 'Unable to contact the server. This may be because this server does not exist, it is currently down, or it does not have the Active Directory Web Services running.';
const BAD_CREDENTIAL = 'The supplied credential is invalid.';

export function withRemoteDirectory<T>(
  host: RemoteDirectoryHost, server: DirectoryServer,
  identity: DirectoryIdentity, authType: string | undefined,
  work: (store: RemoteDirectoryStore) => T,
): T {
  const conn = dialLdap(host.tcpStack, server.address, server.port);
  if (!conn.ok || !conn.client) throw new DirectoryRefusal(UNREACHABLE);
  const domain = domainServedBy(conn.client);
  const client = authenticated(host, server, conn.client, domain, identity, authType);
  try {
    return work(new RemoteDirectoryStore(client, domain, host.now));
  } finally {
    client.unbind();
  }
}

function domainServedBy(client: LdapClient): RemoteDomain {
  const naming = client.search('', 'base', { kind: 'present', attr: 'objectClass' }, ['defaultNamingContext']).entries[0]?.attributes[0]?.values[0];
  if (naming === undefined) throw new DirectoryRefusal(UNREACHABLE);
  return { dnsName: parseDN(naming).map((rdn) => rdn[0].value).join('.') };
}

function authenticated(
  host: RemoteDirectoryHost, server: DirectoryServer, client: LdapClient, domain: RemoteDomain,
  identity: DirectoryIdentity, authType: string | undefined,
): LdapClient {
  if (authType?.toLowerCase() === BASIC) {
    if (client.bind(identity.username, identity.password).ok) return client;
    client.unbind();
    throw new DirectoryRefusal(BAD_CREDENTIAL);
  }
  client.unbind();
  const ticketGranting = identity.ticketGranting?.domain.toLowerCase() === domain.dnsName.toLowerCase() ? identity.ticketGranting : undefined;
  const session = bindLdapWithKerberos({
    tcpStack: host.tcpStack, dcAddress: server.address, ldapPort: server.port,
    domainName: domain.dnsName, user: identity.username, password: identity.password, ticketGranting,
  });
  if (session.client) return session.client;
  throw new DirectoryRefusal(session.failure === 'bad-credential' ? BAD_CREDENTIAL : UNREACHABLE);
}
