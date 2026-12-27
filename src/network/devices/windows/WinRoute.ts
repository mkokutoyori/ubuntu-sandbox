/**
 * Windows ROUTE command — routing table management.
 *
 * Supported:
 *   route print                                       — display routing table
 *   route add <dest> mask <mask> <gw> [metric <n>]    — add route
 *   route add default <gw>                            — add default route
 *   route delete <dest>                               — remove route
 *   route /?                                          — usage help
 */

import type { WinCommandContext } from './WinCommandExecutor';
import { IPAddress, SubnetMask } from '../../core/types';
import { WINDOWS_LOOPBACK_ROUTES, WINDOWS_LOOPBACK_ROUTES_V6, LOOPBACK_IPV4 } from './WindowsLoopbackRoutes';
import { LOOPBACK_IFINDEX } from './WindowsInterfaceNaming';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

const ROUTE_HELP = `
Manipulates network routing tables.

ROUTE [-f] [-p] [-4|-6] command [destination]
                  [MASK netmask]  [gateway] [METRIC metric]  [IF interface]

  -f           Clears the routing tables of all gateway entries.  If this is
               used in conjunction with one of the commands, the tables are
               cleared prior to running the command.

  -p           When used with the ADD command, makes a route persistent across
               boots of the system. By default, routes are not preserved
               when the system is restarted. Ignored for all other commands,
               which always affect the appropriate persistent routes.

  -4           Force using IPv4.

  -6           Force using IPv6.

  command      One of these:
                 PRINT     Prints  a route
                 ADD       Adds    a route
                 DELETE    Deletes a route
                 CHANGE    Modifies an existing route
  destination  Specifies the host.
  MASK         Specifies that the next parameter is the 'netmask' value.
  netmask      Specifies a subnet mask value for this route entry.
               If not specified, it defaults to 255.255.255.255.
  gateway      Specifies gateway.
  interface    the interface number for the specified route.
  METRIC       specifies the metric, ie. the cost for the destination.

All symbolic names used for destination are looked up in the network database
file NETWORKS. The symbolic names for gateway are looked up in the host name
database file HOSTS.

If the command is PRINT or DELETE. Destination or gateway can be a wildcard,
(wildcard is specified as a star '*'), or the gateway argument may be omitted.

Examples:

    > route PRINT
    > route PRINT -4
    > route PRINT 157*          .... Only prints those matching 157*

    > route ADD 157.0.0.0 MASK 255.0.0.0  157.55.80.1 METRIC 3 IF 2
                             destination^      mask^      gateway^     metric^    Interface^
    > route ADD 3ffe::/32 3ffe::1

    > route CHANGE 157.0.0.0 MASK 255.0.0.0  157.55.80.5 METRIC 2 IF 2

    > route DELETE 157.0.0.0
    > route DELETE 3ffe::/32`.trim();

export function cmdRoute(ctx: WinCommandContext, args: string[]): string {
  if (args.includes('/?') || args.includes('/help')) {
    return ROUTE_HELP;
  }

  // Strip leading switches: -f (flush), -p (persistent), -4/-6.
  const flags = new Set<string>();
  while (args.length > 0 && args[0].startsWith('-')) {
    flags.add(args[0].toLowerCase());
    args = args.slice(1);
  }

  if (args.length === 0 || args[0].toLowerCase() === 'print') {
    for (const later of args.slice(1)) {
      if (later.startsWith('-')) flags.add(later.toLowerCase());
    }
    return showRoutePrint(ctx, {
      ipv4: !flags.has('-6'),
      ipv6: !flags.has('-4'),
    });
  }

  const command = args[0].toLowerCase();
  if (command === 'add' && args.length >= 2) return routeAdd(ctx, args.slice(1));
  if (command === 'delete' && args.length >= 2) return routeDelete(ctx, args.slice(1));
  if (command === 'change' && args.length >= 2) return routeChange(ctx, args.slice(1));

  return ROUTE_HELP;
}

function routeAdd(ctx: WinCommandContext, args: string[]): string {
  if (args[0] === 'default' && args[1]) {
    try {
      ctx.setDefaultGateway(new IPAddress(args[1]));
      return '';
    } catch (e: any) {
      return `The route addition failed: ${e.message}`;
    }
  }

  const maskIdx = args.findIndex(a => a.toLowerCase() === 'mask');
  if (maskIdx === -1 || maskIdx + 2 >= args.length) {
    return 'The route addition failed: The parameter is incorrect, invalid syntax.';
  }

  try {
    const destStr = args[maskIdx - 1] || args[0];
    const maskStr = args[maskIdx + 1];
    const gwStr = args[maskIdx + 2];

    const dest = new IPAddress(destStr);
    const mask = new SubnetMask(maskStr);
    const gw = new IPAddress(gwStr);

    let metric = 1;
    const metricIdx = args.findIndex(a => a.toLowerCase() === 'metric');
    if (metricIdx !== -1 && args[metricIdx + 1]) {
      metric = parseInt(args[metricIdx + 1], 10);
    }

    if (destStr === '0.0.0.0' && maskStr === '0.0.0.0') {
      ctx.setDefaultGateway(gw);
      return '';
    }

    if (!dest.networkAddress(mask).equals(dest)) {
      return 'The route addition failed: The specified mask parameter is invalid. (Destination & Mask) != Destination.';
    }

    if (!ctx.addStaticRoute(dest, mask, gw, metric)) {
      return 'The route addition failed: the gateway is not reachable.';
    }
    return '';
  } catch (e: any) {
    return `The route addition failed: ${e.message}`;
  }
}

function routeChange(ctx: WinCommandContext, args: string[]): string {
  const maskIdx = args.findIndex(a => a.toLowerCase() === 'mask');
  if (maskIdx === -1 || maskIdx + 2 >= args.length) {
    return 'The route change failed: The parameter is incorrect, invalid syntax.';
  }
  try {
    const dest = new IPAddress(args[maskIdx - 1] || args[0]);
    const mask = new SubnetMask(args[maskIdx + 1]);
    const gw = new IPAddress(args[maskIdx + 2]);
    let metric = 1;
    const metricIdx = args.findIndex(a => a.toLowerCase() === 'metric');
    if (metricIdx !== -1 && args[metricIdx + 1]) metric = parseInt(args[metricIdx + 1], 10);
    ctx.removeRoute(dest, mask);
    ctx.addStaticRoute(dest, mask, gw, metric);
    return '';
  } catch (e: any) {
    return `The route change failed: ${e.message}`;
  }
}

function routeDelete(ctx: WinCommandContext, args: string[]): string {
  if (args[0] === 'default' || args[0] === '0.0.0.0') {
    ctx.clearDefaultGateway();
    return '';
  }

  // Wildcard match (e.g. "route delete 10.*").
  if (args[0].includes('*')) {
    const prefix = args[0].slice(0, args[0].indexOf('*'));
    let removed = 0;
    for (const r of ctx.getRoutingTable()) {
      if (r.network.toString().startsWith(prefix)) {
        if (ctx.removeRoute(r.network, r.mask)) removed++;
      }
    }
    return removed > 0 ? '' : 'The route deletion failed: Element not found.';
  }

  try {
    const dest = new IPAddress(args[0]);
    let mask = new SubnetMask('255.255.255.0');
    const maskIdx = args.findIndex(a => a.toLowerCase() === 'mask');
    if (maskIdx !== -1 && args[maskIdx + 1]) {
      mask = new SubnetMask(args[maskIdx + 1]);
    } else {
      const match = ctx.getRoutingTable().find(r => r.network.toString() === args[0]);
      if (match) mask = match.mask;
    }

    const gateway = maskIdx === -1 ? null : IPAddress.tryParse(args[maskIdx + 2] ?? '');
    if (!ctx.removeRoute(dest, mask, gateway === null ? {} : { nextHop: gateway })) {
      return 'The route deletion failed: Element not found.';
    }
    return '';
  } catch (e: any) {
    return `The route deletion failed: ${e.message}`;
  }
}

export function showRoutePrint(
  ctx: WinCommandContext,
  families: { ipv4: boolean; ipv6: boolean } = { ipv4: true, ipv6: true },
): string {
  const table = ctx.getRoutingTable();
  const lines = [
    '===========================================================================',
    'Interface List',
  ];

  // List interfaces
  for (const [name, port] of ctx.ports) {
    const mac = port.getMAC().toString().replace(/:/g, ' ');
    const card = ctx.adapterIdentityOf(name);
    lines.push(`  ${padToWidth(card.ifIndex.toString(), 2, 'right')}...${mac} ......${card.description}`);
  }
  lines.push(`  ${padToWidth(String(LOOPBACK_IFINDEX), 2, 'right')}...........................Software Loopback Interface 1`);
  lines.push('===========================================================================');
  lines.push('');
  if (families.ipv4) {
    lines.push('IPv4 Route Table');
    lines.push('===========================================================================');
    lines.push('Active Routes:');
    lines.push('Network Destination        Netmask          Gateway         Interface  Metric');

  // Les routes de bouclage sont permanentes et viennent en tete, comme
  // sur une vraie machine : `Active Routes:` sortait vide sur un poste
  // fraichement demarre, alors que Windows en montre toujours trois.
  for (const lo of WINDOWS_LOOPBACK_ROUTES) {
    lines.push(`  ${padToWidth(lo.network, 24)} ${padToWidth(lo.mask, 16)} `
      + `${'On-link        '} ${padToWidth(LOOPBACK_IPV4, 14)} ${lo.metric}`);
  }

  for (const route of table) {
    const dest = padToWidth(route.network.toString(), 24);
    const mask = padToWidth(route.mask.toString(), 16);
    const gw = route.nextHop ? padToWidth(route.nextHop.toString(), 15) : 'On-link        ';
    const port = ctx.ports.get(route.iface);
    const iface = padToWidth(port?.getIPAddress()?.toString(), 14) || padToWidth(route.iface, 14);
    lines.push(`  ${dest} ${mask} ${gw} ${iface} ${route.metric}`);
  }

    lines.push('===========================================================================');
    lines.push('Persistent Routes:');
    lines.push('  None');
  }

  if (families.ipv6) {
    if (families.ipv4) lines.push('');
    lines.push('IPv6 Route Table');
    lines.push('===========================================================================');
    lines.push('Active Routes:');
    lines.push(' If Metric Network Destination      Gateway');
    for (const lo of WINDOWS_LOOPBACK_ROUTES_V6) {
      lines.push(`  ${padToWidth(String(LOOPBACK_IFINDEX), 2, 'right')} ${padToWidth(String(lo.metric), 6, 'right')} `
        + `${padToWidth(`${lo.prefix}/${lo.prefixLength}`, 24)} On-link`);
    }
    for (const route of ctx.getIPv6RoutingTable()) {
      const card = ctx.adapterIdentityOf(route.iface);
      const destination = `${route.prefix.toString()}/${route.prefixLength}`;
      const gateway = route.nextHop ? route.nextHop.toString() : 'On-link';
      lines.push(`  ${padToWidth(String(card.ifIndex), 2, 'right')} ${padToWidth(String(route.metric), 6, 'right')} `
        + `${padToWidth(destination, 24)} ${gateway}`);
    }
    lines.push('===========================================================================');
    lines.push('Persistent Routes:');
    lines.push('  None');
  }
  return lines.join('\n');
}
