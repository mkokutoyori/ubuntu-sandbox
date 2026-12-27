import type { TcpStack } from '@/network/tcp/TcpStack';
import type { LdapClient } from '@/network/devices/windows/server/ad/ldap/LdapClient';
import { bindLdapWithKerberos } from '@/network/devices/windows/domain/KerberosLdapBind';
import { rootDnOf } from '@/network/devices/windows/domain/DcHostnameDiscovery';
import type { DomainMembership } from '@/network/devices/windows/domain/DomainTypes';
import {
  LAPS_ENCRYPTED_HISTORY, LAPS_ENCRYPTED_PASSWORD, LAPS_EXPIRATION, LAPS_PASSWORD,
  encodeLapsSecret, protectLapsSecret,
} from './LapsAttributes';
import { fromFileTime, toFileTime } from '../fileTime';
import { LapsEvents, type LapsEvent } from './LapsEvents';
import { generateLapsPassword, readLapsPolicy, type LapsPolicy } from './LapsPolicy';

const DAY_MS = 86_400_000;
const E_ACCESSDENIED = 0x80070005;
const NO_SUCH_DOMAIN = 0x8007054b;
const NO_SUCH_USER = 0x80070525;
const PASSWORD_RESTRICTION = 0x8007052d;

export interface LapsManagedAccount { readonly name: string; readonly rid: string }

export interface LapsHost {
  readonly computerName: string;
  tcpStack(): TcpStack;
  membership(): DomainMembership | null;
  policyValues(): Record<string, string | number> | null;
  managedAccount(configuredName: string): LapsManagedAccount | null;
  storeManagedPassword(account: string, password: string): string;
  now(): Date;
  log(event: LapsEvent): void;
}

type Change = { operation: 'replace'; modification: { type: string; values: string[] } };

function replace(type: string, values: string[]): Change {
  return { operation: 'replace', modification: { type, values } };
}

function valuesOf(entry: { attributes: ReadonlyArray<{ type: string; values: string[] }> }, name: string): string[] {
  return entry.attributes.find(a => a.type.toLowerCase() === name.toLowerCase())?.values ?? [];
}

export function processLapsPolicy(host: LapsHost, opts: { forceRotation: boolean }): boolean {
  const policy = readLapsPolicy(host.policyValues());
  const membership = host.membership();
  if (!policy || !membership) return false;
  host.log(LapsEvents.starting());
  host.log(LapsEvents.policy(policy));
  const failure = rotateWhenDue(host, membership, policy, opts.forceRotation);
  host.log(failure === null ? LapsEvents.succeeded() : LapsEvents.failed(failure));
  return failure === null;
}

function rotateWhenDue(host: LapsHost, membership: DomainMembership, policy: LapsPolicy, forced: boolean): number | null {
  const account = host.managedAccount(policy.administratorAccountName);
  if (!account) return NO_SUCH_USER;
  const { client } = bindLdapWithKerberos({
    tcpStack: host.tcpStack(), dcAddress: membership.dcAddress, domainName: membership.dnsName,
    user: `${host.computerName}$`, password: membership.machineSecret,
  });
  if (!client) return NO_SUCH_DOMAIN;
  try {
    return updateDirectoryThenAccount(host, client, membership, policy, account, forced);
  } finally {
    client.unbind();
  }
}

function updateDirectoryThenAccount(
  host: LapsHost, client: LdapClient, membership: DomainMembership, policy: LapsPolicy,
  account: LapsManagedAccount, forced: boolean,
): number | null {
  const [self] = client.search(rootDnOf(membership.dnsName), 'sub',
    { kind: 'equalityMatch', attr: 'sAMAccountName', value: `${host.computerName}$` },
    [LAPS_EXPIRATION, LAPS_ENCRYPTED_PASSWORD, LAPS_ENCRYPTED_HISTORY]).entries;
  if (!self) return NO_SUCH_USER;
  const now = host.now();
  if (!forced && !isExpired(valuesOf(self, LAPS_EXPIRATION)[0], policy, now)) return null;

  const secret = { account: account.name, password: generateLapsPassword(policy), updatedAt: now };
  const expiresAt = toFileTime(new Date(now.getTime() + policy.passwordAgeDays * DAY_MS)).toString();
  const history = [...valuesOf(self, LAPS_ENCRYPTED_PASSWORD), ...valuesOf(self, LAPS_ENCRYPTED_HISTORY)]
    .slice(0, policy.encryptedHistorySize);
  const decryptor = policy.encryptionPrincipal || `${membership.netbiosName}\\Domain Admins`;
  const written = client.modify(self.dn, [
    replace(LAPS_EXPIRATION, [expiresAt]),
    replace(LAPS_PASSWORD, policy.encryption ? [] : [encodeLapsSecret(secret)]),
    replace(LAPS_ENCRYPTED_PASSWORD, policy.encryption ? [protectLapsSecret(secret, decryptor)] : []),
    replace(LAPS_ENCRYPTED_HISTORY, policy.encryption ? history : []),
  ]);
  if (!written.ok) return E_ACCESSDENIED;
  host.log(LapsEvents.directoryUpdated());
  if (host.storeManagedPassword(account.name, secret.password) !== '') return PASSWORD_RESTRICTION;
  host.log(LapsEvents.accountUpdated(account.name, account.rid));
  return null;
}

function isExpired(raw: string | undefined, policy: LapsPolicy, now: Date): boolean {
  if (!raw || !/^\d+$/.test(raw)) return true;
  const expiresAt = fromFileTime(BigInt(raw)).getTime();
  if (expiresAt <= now.getTime()) return true;
  return policy.expirationProtection && expiresAt > now.getTime() + policy.passwordAgeDays * DAY_MS;
}
