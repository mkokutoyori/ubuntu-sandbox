import type { WindowsPC } from '@/network/devices/WindowsPC';
import { bindLdapWithKerberos } from '@/network/devices/windows/domain/KerberosLdapBind';
import { rootDnOf } from '@/network/devices/windows/domain/DcHostnameDiscovery';
import {
  LapsDirectory, bareName, lapsViews,
  type LapsGrant, type LapsOutcome, type LapsPasswordView, type LapsTarget,
} from '@/network/devices/windows/laps/LapsDirectory';
import type { LdapClient } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { LAPS_EXPIRATION } from '@/network/devices/windows/laps/LapsAttributes';
import { toFileTime } from '@/network/devices/windows/fileTime';
import type { ILapsProvider } from './PSProviders';

interface LapsCredential { readonly username: string; readonly password: string }

const ACCESS_DENIED: { readonly error: string } = { error: 'Access is denied.' };
const NO_DOMAIN: { readonly error: string } = { error: 'The specified domain either does not exist or could not be contacted.' };

export class WindowsLapsAdapter implements ILapsProvider {
  constructor(private readonly pc: WindowsPC) {}

  processPolicy(forceRotation: boolean): string {
    if (!this.pc.getUserManager().isCurrentUserAdmin()) return 'Access is denied.';
    return this.pc.processLapsPolicy(forceRotation) ? '' : 'LAPS policy processing failed. Check the Microsoft-Windows-LAPS/Operational event log for details.';
  }

  missingSchemaAttributes(): LapsOutcome<string[]> {
    return this.onDirectory(directory => ({ value: directory.missingSchemaAttributes() }));
  }

  addSchemaAttribute(name: string): void {
    const store = this.pc.getDirectoryStore();
    if (store) new LapsDirectory(store).addSchemaAttribute(name);
  }

  grant(kind: LapsGrant, identity: string, principals: readonly string[], cmdlet: string): LapsOutcome<LapsTarget> {
    const wanted = kind === 'self' ? ['NT AUTHORITY\\SELF'] : principals;
    return this.onDirectory(directory => directory.grant(kind, identity, wanted, cmdlet));
  }

  extendedRightHolders(identity: string): LapsOutcome<{ dn: string; holders: string[] }> {
    return this.onDirectory(directory => directory.extendedRightHolders(identity));
  }

  expire(identity: string, when: Date): LapsOutcome<string> {
    if (this.pc.getDirectoryStore()) return this.onDirectory(directory => directory.expire(identity, this.subject(), when), false);
    return this.overLdap(undefined, (client, root) => {
      const computer = findComputer(client, root, identity);
      if (!computer) return notFound(identity, root);
      const written = client.modify(computer.dn, [{
        operation: 'replace', modification: { type: LAPS_EXPIRATION, values: [toFileTime(when).toString()] },
      }]);
      return written.ok ? { value: computer.dn } : ACCESS_DENIED;
    });
  }

  readPassword(identity: string, opts: { includeHistory: boolean; credential?: LapsCredential }): LapsOutcome<LapsPasswordView[]> {
    const store = this.pc.getDirectoryStore();
    if (store) return new LapsDirectory(store).read(identity, opts.credential?.username ?? this.subject(), opts.includeHistory);
    return this.readOverLdap(identity, opts);
  }

  private subject(): string {
    return this.pc.getDomainSession()?.sam ?? this.pc.getUserManager().currentUser;
  }

  private onDirectory<T>(work: (directory: LapsDirectory) => LapsOutcome<T>, administratorsOnly = true): LapsOutcome<T> {
    const store = this.pc.getDirectoryStore();
    if (!store) return NO_DOMAIN;
    if (administratorsOnly && !this.pc.getUserManager().isCurrentUserAdmin()) return ACCESS_DENIED;
    return work(new LapsDirectory(store));
  }

  private overLdap<T>(credential: LapsCredential | undefined, work: (client: LdapClient, root: string, user: string) => LapsOutcome<T>): LapsOutcome<T> {
    const membership = this.pc.servedDomainMembership();
    if (!membership) return NO_DOMAIN;
    const session = this.pc.getDomainSession();
    const ticketGranting = credential ? undefined : this.pc.getKerberosTicketCache().getTgt() ?? undefined;
    if (!credential && (!session || !ticketGranting)) return ACCESS_DENIED;
    const user = credential?.username ?? session!.sam;
    const { client } = bindLdapWithKerberos({
      tcpStack: this.pc.getTcpStack(), dcAddress: membership.dcAddress, domainName: membership.dnsName, user,
      ...(credential ? { password: credential.password } : { ticketGranting }),
    });
    if (!client) return { error: 'The user name or password is incorrect.' };
    try {
      return work(client, rootDnOf(membership.dnsName), user);
    } finally {
      client.unbind();
    }
  }

  private readOverLdap(identity: string, opts: { includeHistory: boolean; credential?: LapsCredential }): LapsOutcome<LapsPasswordView[]> {
    return this.overLdap(opts.credential, (client, root, user) => {
      const computer = findComputer(client, root, identity);
      if (!computer) return notFound(identity, root);
      const reader = findBySam(client, root, bareName(user));
      const groups = new Set((reader ? valuesOf(reader, 'memberOf') : []).map(dn => /^CN=([^,]+)/i.exec(dn)?.[1].toLowerCase()));
      const views = lapsViews(valuesOf(computer, 'cn')[0] ?? identity, computer.dn, name => valuesOf(computer, name), decryptor => groups.has(bareName(decryptor)), opts.includeHistory);
      return views.length === 0 ? ACCESS_DENIED : { value: views };
    });
  }
}

type FoundEntry = ReturnType<LdapClient['search']>['entries'][number];

function valuesOf(entry: FoundEntry, name: string): string[] {
  return entry.attributes.find(a => a.type.toLowerCase() === name.toLowerCase())?.values ?? [];
}

function findBySam(client: LdapClient, root: string, sam: string): FoundEntry | undefined {
  return client.search(root, 'sub', { kind: 'equalityMatch', attr: 'sAMAccountName', value: sam }, []).entries[0];
}

function findComputer(client: LdapClient, root: string, identity: string): FoundEntry | undefined {
  return findBySam(client, root, `${identity.split('.')[0].replace(/\$$/, '')}$`);
}

function notFound(identity: string, root: string): { readonly error: string } {
  return { error: `Cannot find an object with identity: '${identity}' under: '${root}'.` };
}
