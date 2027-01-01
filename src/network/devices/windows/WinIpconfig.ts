/**
 * Windows IPCONFIG command — IP configuration display and DHCP management.
 *
 * Supported:
 *   ipconfig                          — basic IP info per adapter
 *   ipconfig /all                     — detailed info (MAC, DHCP, lease, DNS)
 *   ipconfig /release [adapter]       — release DHCPv4 lease
 *   ipconfig /renew [adapter]         — renew DHCPv4 lease
 *   ipconfig /release6 [adapter]      — release dynamic (SLAAC/DHCPv6) IPv6
 *   ipconfig /renew6 [adapter]        — re-solicit the router for SLAAC
 *   ipconfig /flushdns                — flush DNS resolver cache
 *   ipconfig /displaydns              — display DNS cache
 *   ipconfig /registerdns             — refresh DHCP leases and re-register DNS
 *   ipconfig /showclassid adapter     — show the DHCPv4 vendor class id
 *   ipconfig /setclassid adapter [id] — set/clear the DHCPv4 vendor class id
 *   ipconfig /showclassid6 adapter    — show the DHCPv6 vendor class id
 *   ipconfig /setclassid6 adapter [id]— set/clear the DHCPv6 vendor class id
 *   ipconfig /allcompartments         — accepted, no-op (single compartment)
 *   ipconfig /?                       — full usage help
 *
 * Adapter arguments accept the same `*`/`?` wildcards as real ipconfig;
 * omitting the adapter targets every interface.
 */

import { ZonedDate } from '@/network/core/time/ZonedDate';
import { formatDotNetDate } from '@/powershell/runtime/dotnetDateFormat';
import type { WinCommandContext } from './WinCommandExecutor';
import { dhcpEnabledFor } from './WinAdapterFacts';
import { requireWindowsService } from './WinFeatureGate';
import { dnsCacheRowsOf, renderDisplayDns } from './dnsClientCache';
import { adapterDisplayName, adapterNameMatches } from './netAdapter';
import { adapterIfIndex, withWindowsZone } from './WindowsInterfaceNaming';

const IPCONFIG_HELP = `
USAGE:
    ipconfig [/allcompartments] [/? | /all |
                                 /renew [adapter] | /release [adapter] |
                                 /renew6 [adapter] | /release6 [adapter] |
                                 /flushdns | /displaydns | /registerdns |
                                 /showclassid adapter |
                                 /setclassid adapter [classid] |
                                 /showclassid6 adapter |
                                 /setclassid6 adapter [classid] ]

where
    adapter             Connection name
                       (wildcard characters * and ? allowed, see examples)

    Options:
       /?               Display this help message
       /all             Display full configuration information.
       /release         Release the IPv4 address for the specified adapter.
       /release6        Release the IPv6 address for the specified adapter.
       /renew           Renew the IPv4 address for the specified adapter.
       /renew6          Renew the IPv6 address for the specified adapter.
       /flushdns        Purges the DNS Resolver cache.
       /registerdns     Refreshes all DHCP leases and re-registers DNS names
       /displaydns      Display the contents of the DNS Resolver Cache.
       /showclassid     Displays all the dhcp class IDs allowed for adapter.
       /setclassid      Modifies the dhcp class id.
       /showclassid6    Displays all the IPv6 DHCP class IDs allowed for adapter.
       /setclassid6     Modifies the IPv6 DHCP class id.

The default is to display only the IP address, subnet mask and
default gateway for each adapter bound to TCP/IP.

For Release and Renew, if no adapter name is specified, then the IP address
leases for all adapters bound to TCP/IP will be released or renewed.

For Setclassid and Setclassid6, if no ClassId is specified, then the ClassId is removed.

Examples:
    > ipconfig                       ... Show information
    > ipconfig /all                  ... Show detailed information
    > ipconfig /renew                ... renew all adapters
    > ipconfig /renew EL*            ... renew any connection that has its
                                         name starting with EL
    > ipconfig /release *Con*        ... release all matching connections,
                                         eg. "Wired Ethernet Connection 1" or
                                             "Wired Ethernet Connection 2"
    > ipconfig /allcompartments      ... Show information about all
                                         compartments
    > ipconfig /allcompartments /all ... Show detailed information about all
                                         compartments`.trim();

const IPCONFIG_SWITCHES_WITHOUT_OPERANDS = ['/all', '/flushdns', '/displaydns', '/registerdns'];
const IPCONFIG_SWITCHES_WITH_OPERANDS = [
  '/renew', '/release', '/renew6', '/release6',
  '/showclassid', '/setclassid', '/showclassid6', '/setclassid6',
];

function ipconfigSyntaxFault(words: readonly string[]): boolean {
  if (words.length === 0) return false;
  if (IPCONFIG_SWITCHES_WITHOUT_OPERANDS.includes(words[0])) return words.length > 1;
  return !IPCONFIG_SWITCHES_WITH_OPERANDS.includes(words[0]);
}

export function cmdIpconfig(ctx: WinCommandContext, args: string[]): string {
  const lower = args.map(a => a.toLowerCase());
  // /allcompartments has no visible effect: this simulator, like a real
  // non-RRAS Windows host, only ever has a single (default) compartment.
  const rest = args.filter((_, i) => lower[i] !== '/allcompartments');
  const restLower = rest.map(a => a.toLowerCase());

  if (restLower.includes('/?') || restLower.includes('/help') || restLower.includes('-?')) {
    return IPCONFIG_HELP;
  }

  if (ipconfigSyntaxFault(restLower)) {
    return `error: unrecognized or incomplete command line.\n${IPCONFIG_HELP}`;
  }

  if (restLower.includes('/release6')) {
    const gate = requireWindowsService(ctx, 'Dhcp');
    return gate.ok ? ipconfigRelease6(ctx, rest) : gate.error;
  }
  if (restLower.includes('/renew6')) {
    const gate = requireWindowsService(ctx, 'Dhcp');
    return gate.ok ? ipconfigRenew6(ctx, rest) : gate.error;
  }
  if (restLower.includes('/release')) {
    const gate = requireWindowsService(ctx, 'Dhcp');
    return gate.ok ? ipconfigRelease(ctx, rest) : gate.error;
  }
  if (restLower.includes('/renew')) {
    const gate = requireWindowsService(ctx, 'Dhcp');
    return gate.ok ? ipconfigRenew(ctx, rest) : gate.error;
  }
  if (restLower.includes('/flushdns')) {
    ctx.dnsCache.flush();
    return '\nWindows IP Configuration\n\nSuccessfully flushed the DNS Resolver Cache.';
  }
  if (restLower.includes('/displaydns')) {
    return renderDisplayDns(dnsCacheRowsOf(ctx.dnsCache.entries()));
  }
  if (restLower.includes('/registerdns')) {
    // Frame delivery is synchronous here, so the update reaches the zone
    // during this call; only the promise that reports the server's rcode
    // settles later, and `ipconfig` never printed that rcode anyway.
    void ctx.registerHostInDomainDns?.();
    return '\nWindows IP Configuration\n\nRegistration of the DNS resource records for all adapters of this computer\nhas been initiated. Any errors will be reported in the Event Viewer in 15 minutes.';
  }
  if (restLower.includes('/showclassid6')) return ipconfigShowClassId(ctx, rest, '/showclassid6', true);
  if (restLower.includes('/setclassid6')) return ipconfigSetClassId(ctx, rest, '/setclassid6', true);
  if (restLower.includes('/showclassid')) return ipconfigShowClassId(ctx, rest, '/showclassid', false);
  if (restLower.includes('/setclassid')) return ipconfigSetClassId(ctx, rest, '/setclassid', false);
  if (restLower.includes('/all')) return ipconfigAll(ctx);

  return ipconfigBasic(ctx);
}

// ─── Basic output ─────────────────────────────────────────────────

function isPointToPoint(ctx: WinCommandContext, portName: string): boolean {
  return ctx.adapterIdentityOf(portName).adapterKind !== undefined;
}

function adapterHeading(ctx: WinCommandContext, portName: string): string {
  const kind = ctx.adapterIdentityOf(portName).adapterKind ?? 'Ethernet';
  return `${kind} adapter ${adapterDisplayName(portName, ctx.ports)}:`;
}

function pushAdapterGatewayLines(lines: string[], ctx: WinCommandContext, portName: string): void {
  if (isPointToPoint(ctx, portName)) lines.push('   Default Gateway . . . . . . . . . :');
  else pushDefaultGatewayLines(lines, ctx, windowsZoneOf(ctx, portName));
}

function windowsZoneOf(ctx: WinCommandContext, portName: string): number {
  return adapterIfIndex([...ctx.ports.keys()].indexOf(portName));
}

function ipconfigBasic(ctx: WinCommandContext): string {
  const lines: string[] = ['', 'Windows IP Configuration', '', ''];
  for (const [name, port] of ctx.ports) {
    const suffix = ctx.getConnectionDnsSuffix(name);
    const ip = port.getIPAddress();
    const mask = port.getSubnetMask();
    const global6 = port.getGlobalIPv6();
    const linkLocal6 = port.getLinkLocalIPv6();
    const hasAddress = !!ip || !!global6 || !!linkLocal6;
    const adapterUp = port.getIsUp() && !port.isAdminDown() && (port.isConnected() || hasAddress);

    lines.push(adapterHeading(ctx, name), '');
    lines.push(`   Connection-specific DNS Suffix  . : ${suffix}`);

    if (!adapterUp) {
      lines.push(`   Media State . . . . . . . . . . . : Media disconnected`);
    } else {
      if (global6) lines.push(`   IPv6 Address. . . . . . . . . . . : ${global6}`);
      if (linkLocal6) lines.push(`   Link-local IPv6 Address. . . . . . : ${withWindowsZone(linkLocal6, windowsZoneOf(ctx, name))}`);

      if (ip) {
        lines.push(`   IPv4 Address. . . . . . . . . . . : ${ip}`);
        lines.push(`   Subnet Mask . . . . . . . . . . . : ${mask || '255.255.255.0'}`);
      }
      pushAdapterGatewayLines(lines, ctx, name);
    }
    lines.push('');
  }
  return lines.slice(0, -1).join('\n');
}

// ─── /all output ──────────────────────────────────────────────────

const SEARCH_LIST_CONTINUATION = ' '.repeat(39);

function searchListLines(suffixes: readonly string[]): string[] {
  return suffixes.map((suffix, index) =>
    index === 0 ? `   DNS Suffix Search List. . . . . . : ${suffix}` : `${SEARCH_LIST_CONTINUATION}${suffix}`);
}

function pushWinsServers(lines: string[], servers: readonly string[]): void {
  if (servers.length === 0) return;
  lines.push(`   Primary WINS Server . . . . . . . : ${servers[0]}`);
  if (servers.length > 1) lines.push(`   Secondary WINS Server . . . . . . : ${servers[1]}`);
}

function ipconfigAll(ctx: WinCommandContext): string {
  const suffix = ctx.getDnsSuffix();
  const lines: string[] = [
    '',
    'Windows IP Configuration',
    '',
    `   Host Name . . . . . . . . . . . . : ${ctx.hostname}`,
    `   Primary Dns Suffix  . . . . . . . : ${suffix}`,
    `   Node Type . . . . . . . . . . . . : Hybrid`,
    `   IP Routing Enabled. . . . . . . . : No`,
    `   WINS Proxy Enabled. . . . . . . . : No`,
    ...searchListLines(ctx.getDnsSuffixSearchList()),
    '',
  ];

  for (const [name, port] of ctx.ports) {
    const ip = port.getIPAddress();
    const mask = port.getSubnetMask();
    const mac = port.getMAC().toWindowsString();
    const isDHCP = ctx.isDHCPConfigured(name);
    const global6 = port.getGlobalIPv6();
    const linkLocal6 = port.getLinkLocalIPv6();
    const hasAddress = !!ip || !!global6 || !!linkLocal6;
    const adapterUp = port.getIsUp() && !port.isAdminDown() && (port.isConnected() || hasAddress);

    lines.push(adapterHeading(ctx, name), '');

    if (!adapterUp) {
      lines.push(`   Media State . . . . . . . . . . . : Media disconnected`);
      lines.push(`   Connection-specific DNS Suffix  . :`);
      lines.push(`   Description . . . . . . . . . . . : ${ctx.adapterIdentityOf(name).description}`);
      lines.push(`   Physical Address. . . . . . . . . : ${mac}`);
      lines.push(`   DHCP Enabled. . . . . . . . . . . : ${dhcpEnabledFor(port, isDHCP) ? 'Yes' : 'No'}`);
      lines.push(`   Autoconfiguration Enabled . . . . : Yes`);
    } else {
      lines.push(`   Connection-specific DNS Suffix  . : ${ctx.getConnectionDnsSuffix(name)}`.trimEnd());
      lines.push(`   Description . . . . . . . . . . . : ${ctx.adapterIdentityOf(name).description}`);
      lines.push(`   Physical Address. . . . . . . . . : ${isPointToPoint(ctx, name) ? '' : mac}`.trimEnd());
      lines.push(`   DHCP Enabled. . . . . . . . . . . : ${dhcpEnabledFor(port, isDHCP) ? 'Yes' : 'No'}`);
      lines.push(`   Autoconfiguration Enabled . . . . : Yes`);

      if (global6) lines.push(`   IPv6 Address. . . . . . . . . . . : ${global6}(Preferred)`);
      if (linkLocal6) lines.push(`   Link-local IPv6 Address. . . . . . : ${withWindowsZone(linkLocal6, windowsZoneOf(ctx, name))}(Preferred)`);

      if (ip) {
        lines.push(`   IPv4 Address. . . . . . . . . . . : ${ip}(Preferred)`);
        lines.push(`   Subnet Mask . . . . . . . . . . . : ${mask || '255.255.255.0'}`);

        if (isDHCP) {
          const dhcpState = ctx.getDHCPState(name);
          if (dhcpState?.lease) {
            const lease = dhcpState.lease;
            lines.push(`   Lease Obtained. . . . . . . . . . : ${formatWindowsDate(lease.leaseStart, ctx.timezone)}`);
            lines.push(`   Lease Expires . . . . . . . . . . : ${formatWindowsDate(lease.expiration, ctx.timezone)}`);
          }
        }

        pushAdapterGatewayLines(lines, ctx, name);

        if (isDHCP) {
          const dhcpState = ctx.getDHCPState(name);
          if (dhcpState?.lease) {
            lines.push(`   DHCP Server . . . . . . . . . . . : ${dhcpState.lease.serverIdentifier}`);
            pushDnsServers(lines, dhcpState.lease.dnsServers ?? []);
          }
        } else {
          // Static DNS servers configured via netsh
          pushDnsServers(lines, ctx.getDnsServers(name));
        }
        pushWinsServers(lines, ctx.getWinsServers(name));

        lines.push(`   NetBIOS over Tcpip. . . . . . . . : Enabled`);
      } else if (global6 || linkLocal6) {
        pushDefaultGatewayLines(lines, ctx, windowsZoneOf(ctx, name));
        lines.push(`   NetBIOS over Tcpip. . . . . . . . : Enabled`);
      }
    }
    lines.push('');
  }
  return lines.slice(0, -1).join('\n');
}

// ─── /release ─────────────────────────────────────────────────────

function ipconfigRelease(ctx: WinCommandContext, args: string[]): string {
  const lines: string[] = ['', 'Windows IP Configuration', ''];
  const adapterFilter = parseAdapterArg(args, '/release');

  let released = false;
  for (const [name] of ctx.ports) {
    if (adapterFilter && !adapterFilterMatches(ctx, name, adapterFilter)) continue;

    const state = ctx.getDHCPState(name);
    if (state?.lease) {
      const oldIP = state.lease.ipAddress;
      ctx.releaseLease(name);
      ctx.addDHCPEvent('RELEASE', `Released IP ${oldIP} on ${name}`);
      released = true;
    }
    if (state) state.state = 'INIT';
  }

  if (adapterFilter && !released) {
    lines.push(`No adapter matched "${adapterFilter}".`);
    return lines.join('\n');
  }

  const shown = [...ctx.ports.keys()].filter(name => !adapterFilter || adapterFilterMatches(ctx, name, adapterFilter));
  const connected = (name: string): boolean => {
    const port = ctx.ports.get(name)!;
    return port.getIsUp() && !port.isAdminDown() && port.isConnected();
  };
  const disconnected = shown.filter(name => !connected(name));
  for (const name of disconnected) {
    lines.push(`No operation can be performed on ${adapterDisplayName(name, ctx.ports)} while it has its media disconnected.`);
  }
  if (disconnected.length > 0) lines.push('');

  for (const name of shown.filter(connected)) {
    lines.push(adapterHeading(ctx, name), '');
    lines.push(`   Connection-specific DNS Suffix  . :`);
    lines.push(`   Default Gateway . . . . . . . . . :`);
    lines.push('');
  }

  return lines.join('\n');
}

// ─── /renew ───────────────────────────────────────────────────────

function adapterFilterMatches(ctx: WinCommandContext, portName: string, filter: string): boolean {
  const port = ctx.ports.get(portName);
  return port !== undefined && adapterNameMatches(port, filter);
}

function matchingPortNames(ctx: WinCommandContext, adapterFilter: string | null): string[] {
  const out: string[] = [];
  for (const [name] of ctx.ports) {
    if (adapterFilter && !adapterFilterMatches(ctx, name, adapterFilter)) continue;
    out.push(name);
  }
  return out;
}

function ipconfigRenew(ctx: WinCommandContext, args: string[]): string {
  const adapterFilter = parseAdapterArg(args, '/renew');
  // Without an explicit adapter, this simulator treats the primary
  // interface (eth0) as "all adapters bound to TCP/IP" — an explicit
  // name/wildcard targets exactly the matching adapter(s) instead.
  const targets = adapterFilter ? matchingPortNames(ctx, adapterFilter) : ['eth0'].filter(n => ctx.ports.has(n));

  if (adapterFilter && targets.length === 0) {
    return `\nWindows IP Configuration\n\nNo adapter matched "${adapterFilter}".`;
  }

  ctx.autoDiscoverDHCPServers();

  const lines: string[] = ['', 'Windows IP Configuration', ''];
  const failed = new Set<string>();

  for (const name of targets) {
    const displayName = adapterDisplayName(name, ctx.ports);
    const port = ctx.ports.get(name)!;
    if (!(port.getIsUp() && !port.isAdminDown() && port.isConnected())) {
      failed.add(name);
      lines.push(`No operation can be performed on ${displayName} while it has its media disconnected.`, '');
      continue;
    }
    if (ctx.getDHCPState(name)?.state === 'BOUND') ctx.renewLease(name);
    if (ctx.getDHCPState(name)?.state !== 'BOUND') ctx.requestLease(name, { verbose: false });
    const state = ctx.getDHCPState(name);

    if (state?.lease && state.lease.serverIdentifier === '0.0.0.0') {
      failed.add(name);
      lines.push(`An error occurred while renewing interface ${displayName} : unable to contact your DHCP server. Request has timed out.`, '');
    } else if (state?.lease) {
      ctx.addDHCPEvent('RENEW', `Renewed IP ${state.lease.ipAddress} on ${name}`);
    } else {
      failed.add(name);
      lines.push(`An error occurred while renewing interface ${displayName} : unable to contact your DHCP server. Request has timed out.`, '');
    }
  }

  // Re-show ipconfig for every matched adapter that still has addressing
  // (real ipconfig re-displays the whole adapter it just touched, IPv6
  // included); a hard-failure adapter already got its error line above.
  for (const name of targets) {
    if (failed.has(name)) continue;
    const port = ctx.ports.get(name)!;
    const ip = port.getIPAddress();
    const mask = port.getSubnetMask();
    const global6 = port.getGlobalIPv6();
    const linkLocal6 = port.getLinkLocalIPv6();
    lines.push(adapterHeading(ctx, name));
    lines.push(`   Connection-specific DNS Suffix  . : ${ctx.getConnectionDnsSuffix(name)}`.trimEnd());
    if (global6) lines.push(`   IPv6 Address. . . . . . . . . . . : ${global6}`);
    if (linkLocal6) lines.push(`   Link-local IPv6 Address. . . . . . : ${withWindowsZone(linkLocal6, windowsZoneOf(ctx, name))}`);
    if (ip) {
      lines.push(`   IPv4 Address. . . . . . . . . . . : ${ip}`);
      lines.push(`   Subnet Mask . . . . . . . . . . . : ${mask || '255.255.255.0'}`);
      pushDefaultGatewayLines(lines, ctx, windowsZoneOf(ctx, name));
    }
    lines.push('');
  }

  return lines.join('\n');
}

// ─── /release6 and /renew6 ──────────────────────────────────────────

function ipconfigRelease6(ctx: WinCommandContext, args: string[]): string {
  const adapterFilter = parseAdapterArg(args, '/release6');
  const targets = matchingPortNames(ctx, adapterFilter);

  if (adapterFilter && targets.length === 0) {
    return `\nWindows IP Configuration\n\nNo adapter matched "${adapterFilter}".`;
  }

  const lines: string[] = ['', 'Windows IP Configuration', ''];
  for (const name of targets) {
    const port = ctx.ports.get(name)!;
    const released = port.releaseDynamicIPv6Addresses();
    if (released.length > 0) {
      ctx.addDHCPEvent('RELEASE', `Released IPv6 address(es) ${released.map(e => e.address.toString()).join(', ')} on ${name}`);
    }
  }

  for (const name of targets) {
    const port = ctx.ports.get(name)!;
    if (!(port.getIsUp() && !port.isAdminDown() && port.isConnected())) {
      lines.push(`No operation can be performed on ${adapterDisplayName(name, ctx.ports)} while it has its media disconnected.`, '');
      continue;
    }
    const linkLocal6 = port.getLinkLocalIPv6();
    lines.push(adapterHeading(ctx, name), '');
    lines.push(`   Connection-specific DNS Suffix  . : ${ctx.getConnectionDnsSuffix(name)}`.trimEnd());
    if (linkLocal6) lines.push(`   Link-local IPv6 Address. . . . . . : ${withWindowsZone(linkLocal6, windowsZoneOf(ctx, name))}`);
    lines.push('');
  }
  return lines.join('\n');
}

function ipconfigRenew6(ctx: WinCommandContext, args: string[]): string {
  const adapterFilter = parseAdapterArg(args, '/renew6');
  const targets = matchingPortNames(ctx, adapterFilter);

  if (adapterFilter && targets.length === 0) {
    return `\nWindows IP Configuration\n\nNo adapter matched "${adapterFilter}".`;
  }

  const lines: string[] = ['', 'Windows IP Configuration', ''];
  for (const name of targets) {
    ctx.sendRouterSolicitation(name);
    const port = ctx.ports.get(name)!;
    const global6 = port.getGlobalIPv6();
    lines.push(adapterHeading(ctx, name));
    lines.push(`   Connection-specific DNS Suffix  . : ${ctx.getConnectionDnsSuffix(name)}`.trimEnd());
    if (global6) lines.push(`   IPv6 Address. . . . . . . . . . . : ${global6}`);
    lines.push('');
  }
  return lines.join('\n');
}

// ─── /showclassid and /setclassid ────────────────────────────────────

function ipconfigShowClassId(ctx: WinCommandContext, args: string[], switchName: string, isV6: boolean): string {
  const adapterFilter = parseAdapterArg(args, switchName);
  const lines: string[] = ['', 'Windows IP Configuration', ''];
  const targets = adapterFilter ? matchingPortNames(ctx, adapterFilter) : [...ctx.ports.keys()];

  if (adapterFilter && targets.length === 0) {
    lines.push(`No adapter matched "${adapterFilter}".`);
    return lines.join('\n');
  }

  for (const name of targets) {
    const classId = isV6 ? ctx.getClassId6(name) : ctx.getClassId(name);
    lines.push(adapterHeading(ctx, name), '');
    lines.push(classId
      ? `   DHCP Class ID . . . . . . . . . . : ${classId}`
      : `   no class id currently set`);
    lines.push('');
  }
  return lines.join('\n');
}

function ipconfigSetClassId(ctx: WinCommandContext, args: string[], switchName: string, isV6: boolean): string {
  const switchIdx = args.findIndex(a => a.toLowerCase() === switchName.toLowerCase());
  const rest = args.slice(switchIdx + 1).filter(a => !a.startsWith('/'));
  if (rest.length === 0) {
    return `Usage: ipconfig ${switchName} adapter [classid]`;
  }
  const adapterArg = rest[0].replace(/^["']|["']$/g, '');
  const classId = rest.length > 1 ? rest.slice(1).join(' ').replace(/^["']|["']$/g, '') : null;

  const targets = matchingPortNames(ctx, adapterArg);
  if (targets.length === 0) {
    return `\nWindows IP Configuration\n\nNo adapter matched "${adapterArg}".`;
  }

  for (const name of targets) {
    if (isV6) ctx.setClassId6(name, classId);
    else ctx.setClassId(name, classId);
  }

  return `\nWindows IP Configuration\n\nDHCP ClassId successfully set on adapter "${adapterArg}".`;
}

// ─── Helpers ──────────────────────────────────────────────────────

/** Real ipconfig lists the IPv6 gateway first, the IPv4 one on a continuation line. */
const VALUE_COLUMN = 39;

function pushDnsServers(lines: string[], servers: readonly string[]): void {
  servers.forEach((server, index) => {
    lines.push(index === 0 ? `   DNS Servers . . . . . . . . . . . : ${server}` : `${' '.repeat(VALUE_COLUMN)}${server}`);
  });
}

function pushDefaultGatewayLines(lines: string[], ctx: WinCommandContext, zone: number): void {
  if (ctx.defaultGateway6) {
    lines.push(`   Default Gateway . . . . . . . . . : ${withWindowsZone(ctx.defaultGateway6, zone)}`);
    if (ctx.defaultGateway) lines.push(`                                       ${ctx.defaultGateway}`);
    return;
  }
  lines.push(`   Default Gateway . . . . . . . . . : ${ctx.defaultGateway ?? ''}`);
}



function parseAdapterArg(args: string[], switchName: string): string | null {
  const switchIdx = args.findIndex(a => a.toLowerCase() === switchName.toLowerCase());
  if (switchIdx === -1) return null;
  const remaining = args.slice(switchIdx + 1).filter(a => !a.startsWith('/'));
  if (remaining.length === 0) return null;
  return remaining.join(' ').replace(/^["']|["']$/g, '');
}



function formatWindowsDate(ts: number, zone?: string): string {
  return formatDotNetDate(ZonedDate.in(ts, zone), 'dddd, MMMM d, yyyy h:mm:ss tt');
}
