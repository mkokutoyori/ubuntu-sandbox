/**
 * Domain diagnostic commands: `nltest /dsgetdc:` and `dcdiag` (basic
 * checks) from PRD-Windows-Server.md §5 P6; `klist` now reflects the real
 * `KerberosTicketCache` populated by a genuine AS/TGS exchange
 * (PRD-Windows-Server-Advanced.md §5 P2) rather than a cosmetic canned
 * string.
 */

import type { DomainMembership } from './domain/DomainTypes';
import type { KerberosTicketCache } from '@/network/kerberos/KerberosTicketCache';
import { ticketFlagsToHex } from '@/network/kerberos/codec';
import type { TicketFlags } from '@/network/kerberos/types';

// ─── nltest ───────────────────────────────────────────────────────────────

const NO_SUCH_DOMAIN = 'Status = 1355 0x54b ERROR_NO_SUCH_DOMAIN';

export interface NltestContext {
  domainMembership: DomainMembership | null;
  /** Real TCP/389 reachability probe against the DC address. */
  probeDc: (address: string) => boolean;
  /** The DC's own name and site, read from its computer object over a real LDAP round trip. */
  discoverDc: (address: string, dnsName: string) => { hostname: string; site: string | null } | null;
  /** The DC this machine would use now (the one of its own site when there is one) and the site its address belongs to. */
  locateDc: () => { hostname: string; address: string; site: string | null; clientSite: string | null } | null;
  /** Every domain controller of the domain with its site and whether it holds the PDC emulator role, from the directory itself (a DC) or over a real LDAP round trip (a member). */
  listDomainControllers: () => { dnsName: string; source: string; controllers: Array<{ hostname: string; site: string | null; pdc: boolean }> } | null;
}

function dcList(ctx: NltestContext, domain: string): string {
  const listing = ctx.listDomainControllers();
  if (!listing || listing.dnsName.toLowerCase() !== domain.toLowerCase()) return `Getting DC list failed: ${NO_SUCH_DOMAIN}`;
  const width = Math.max(...listing.controllers.map((dc) => `${dc.hostname}.${listing.dnsName}`.length));
  return [
    `Get list of DCs in domain '${listing.dnsName}' from '\\\\${listing.source}'.`,
    ...listing.controllers.map((dc) => `    ${`${dc.hostname}.${listing.dnsName}`.padEnd(width)}  ${dc.pdc ? '[PDC]' : '     '}  [DS] Site: ${dc.site ?? 'Default-First-Site-Name'}`),
    'The command completed successfully',
  ].join('\n');
}

function secureChannel(ctx: NltestContext, domain: string): string {
  const membership = ctx.domainMembership;
  if (!membership || membership.dnsName.toLowerCase() !== domain.toLowerCase()) return `I_NetLogonControl failed: ${NO_SUCH_DOMAIN}`;
  if (!ctx.probeDc(membership.dcAddress)) return 'Flags: 0\nTrusted DC Name \nTrusted DC Connection Status Status = 1722 0x6ba RPC_S_SERVER_UNAVAILABLE\nThe command completed successfully';
  const discovered = ctx.discoverDc(membership.dcAddress, membership.dnsName);
  return [
    'Flags: 30 HAS_IP  HAS_TIMESERV',
    `Trusted DC Name \\\\${discovered ? `${discovered.hostname}.${membership.dnsName}` : membership.dcAddress}`,
    'Trusted DC Connection Status Status = 0 0x0 NERR_Success',
    'The command completed successfully',
  ].join('\n');
}

export function cmdNltest(ctx: NltestContext, args: string[]): string {
  const scQuery = args.find(a => a.toLowerCase().startsWith('/sc_query:'));
  if (scQuery) return secureChannel(ctx, scQuery.slice('/sc_query:'.length));
  const dclist = args.find(a => a.toLowerCase().startsWith('/dclist:'));
  if (dclist) return dcList(ctx, dclist.slice('/dclist:'.length));
  const dsgetdc = args.find(a => a.toLowerCase().startsWith('/dsgetdc:'));
  if (!dsgetdc) {
    return 'NLTEST usage: NLTEST [/DSGETDC:domain [/FORCE]] [/DCLIST:domain] [/SC_QUERY:domain]';
  }
  const domain = dsgetdc.slice('/dsgetdc:'.length);
  if (!ctx.domainMembership || ctx.domainMembership.dnsName.toLowerCase() !== domain.toLowerCase()) {
    return `Getting DC name failed: ${NO_SUCH_DOMAIN}`;
  }
  const rediscover = args.some(a => a.toLowerCase() === '/force');
  if (!rediscover && !ctx.probeDc(ctx.domainMembership.dcAddress)) {
    return `Getting DC name failed: Status = 1722 0x6ba RPC_S_SERVER_UNAVAILABLE`;
  }
  const located = ctx.locateDc();
  if (rediscover && located === null) return `Getting DC name failed: ${NO_SUCH_DOMAIN}`;
  const discovered = located ?? ctx.discoverDc(ctx.domainMembership.dcAddress, ctx.domainMembership.dnsName);
  const dcName = discovered ? `${discovered.hostname}.${ctx.domainMembership.dnsName}` : ctx.domainMembership.dcAddress;
  return [
    `           DC: \\\\${dcName}`,
    `      Address: \\\\${located?.address ?? ctx.domainMembership.dcAddress}`,
    `     Dom Name: ${ctx.domainMembership.dnsName}`,
    ...(discovered?.site ? [` Dc Site Name: ${discovered.site}`] : []),
    ...(located?.clientSite ? [`Our Site Name: ${located.clientSite}`] : []),
    `The command completed successfully`,
  ].join('\n');
}

// ─── dcdiag ───────────────────────────────────────────────────────────────

export interface DcdiagContext {
  hostname: string;
  dnsName: string;
  isDc: boolean;
  servicesRunning: { ntds: boolean; netlogon: boolean; kdc: boolean };
  sysvolShareExists: boolean;
  /** No replication attempt on record counts as healthy (a lone forest-root DC has nothing to replicate yet), matching real dcdiag's Replications test only failing on an actual recorded failure. */
  replicationHealthy: boolean;
}

export function cmdDcdiag(ctx: DcdiagContext): string {
  if (!ctx.isDc) {
    return 'Directory Server Diagnosis\n\nDcdiag can only be run on a domain controller.';
  }
  const test = (name: string, ok: boolean, server = ctx.hostname): string =>
    `      Starting test: ${name}\n         ${'.'.repeat(25)} ${server} ${ok ? 'passed' : 'failed'} test ${name}`;

  return [
    'Directory Server Diagnosis',
    '',
    'Performing initial setup:',
    `   * Verifying that the local machine ${ctx.hostname}, is a DC.`,
    `   * Connecting to directory service on server ${ctx.hostname}.`,
    '   Done gathering initial info.',
    '',
    'Doing initial required tests',
    '',
    `   Testing server: Default-First-Site-Name\\${ctx.hostname}`,
    test('Connectivity', true),
    '',
    'Doing primary tests',
    '',
    `   Testing server: Default-First-Site-Name\\${ctx.hostname}`,
    test('Advertising', ctx.servicesRunning.netlogon),
    test('NetLogons', ctx.servicesRunning.netlogon),
    test('Replications', ctx.replicationHealthy),
    test('SysVolCheck', ctx.sysvolShareExists),
    test('KdcEvent', ctx.servicesRunning.kdc),
    '',
    `Running enterprise tests on : ${ctx.dnsName}`,
    test('LocatorCheck', ctx.servicesRunning.netlogon, ctx.dnsName),
  ].join('\n');
}

// ─── klist ────────────────────────────────────────────────────────────────

export interface KlistContext {
  ticketCache: KerberosTicketCache;
}

const FLAG_NAMES: ReadonlyArray<[keyof TicketFlags, string]> = [
  ['forwardable', 'forwardable'], ['forwarded', 'forwarded'],
  ['proxiable', 'proxiable'], ['proxy', 'proxy'],
  ['renewable', 'renewable'], ['initial', 'initial'],
  ['preAuthent', 'pre_authent'], ['hwAuthent', 'hw_authent'],
];

function formatFlags(flags: TicketFlags): string {
  const names = FLAG_NAMES.filter(([key]) => flags[key]).map(([, name]) => name);
  return `${ticketFlagsToHex(flags)} -> ${names.join(' ')}`;
}

function formatTime(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toUTCString();
}

/** `klist` — real ticket cache state (PRD-Windows-Server-Advanced.md §5 P2), populated by an actual AS/TGS exchange rather than a canned string. */
export function cmdKlist(ctx: KlistContext): string {
  const tickets = ctx.ticketCache.list();
  if (tickets.length === 0) {
    return 'Current LogonId is 0:0x3e7\n\nCached Tickets: (0)\n';
  }
  const lines = ['Current LogonId is 0:0x186a5', '', `Cached Tickets: (${tickets.length})`, ''];
  tickets.forEach((t, i) => {
    const e = t.encKdcRepPart;
    lines.push(
      `#${i}>     Client: ${t.clientPrincipal}`,
      `        Server: ${t.serverPrincipal}`,
      `        KerbTicket Encryption Type: AES-256-CTS-HMAC-SHA1-96`,
      `        Ticket Flags ${formatFlags(e.flags)}`,
      `        Start Time: ${formatTime(e.starttime ?? e.authtime)}`,
      `        End Time:   ${formatTime(e.endtime)}`,
      `        Renew Time: ${e.renewTill !== undefined ? formatTime(e.renewTill) : 'none'}`,
      '        Session Key Type: AES-256-CTS-HMAC-SHA1-96',
      '',
    );
  });
  return lines.join('\n').trimEnd() + '\n';
}
