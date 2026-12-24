/**
 * `dhclient` — ISC DHCP client.
 *
 * Supports:
 *   dhclient <iface>                — request a lease
 *   dhclient -v|-d|-w|-1 <iface>    — verbose / foreground / persist / one try
 *   dhclient -s <ip> <iface>        — target a specific server
 *   dhclient -r [<iface>]           — release lease(s)
 *   dhclient -x [<iface>]           — stop dhclient process(es)
 *
 * Drives the real DHCP client of the underlying `EndHost` through
 * `ctx.net.getDhcpClient()` + `ctx.net.autoDiscoverDHCPServers()`.
 *
 * Extracted from `LinuxPC.cmdDhclient`. See `linux_gap.md` §8.4 (PR 9).
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { DHCLIENT_HELP_TEXT, dhclientFatalText, isDhclientFailure, parseDhclientArguments } from './DhclientArguments';
import { dhclientCommandLine, dhclientPidFor } from '../../dhcp/DhclientProcess';

export const dhclientCommand: LinuxCommand = {
  name: 'dhclient',
  package: 'isc-dhcp-client',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'dhclient [-4|-6] [-SNTPRI1dvrxi] [-nw] [-p <port>] [-s server-addr] [-cf config-file] [interface]*',
  helpText: DHCLIENT_HELP_TEXT,
  help:
    'Dynamic Host Configuration Protocol Client.\n\n' +
    'Requests an IP address lease from a DHCP server for the specified\n' +
    'network interface.',
  options: [
    { flag: '-v', description: 'Enable verbose log messages.', takesArg: false },
    { flag: '-d', description: 'Force dhclient to run as a foreground process.', takesArg: false },
    { flag: '-r', description: 'Release the current lease and stop the running DHCP client.', takesArg: false },
    { flag: '-x', description: 'Stop the running DHCP client without releasing the current lease.', takesArg: false },
    { flag: '-w', description: 'Continue running even if no broadcast interfaces were found.', takesArg: false },
    { flag: '-1', description: 'Try to get a lease once.', takesArg: false },
    { flag: '-nw', description: 'Become a daemon immediately rather than waiting for an IP address.', takesArg: false },
    { flag: '-s', description: 'Server to send the first DHCPDISCOVER to.', takesArg: true, argName: 'server-addr' },
    { flag: '-cf', description: 'Path to the client configuration file.', takesArg: true, argName: 'config-file' },
    { flag: '-4', description: 'Use DHCPv4 (the default).', takesArg: false },
    { flag: '-6', description: 'Use DHCPv6 (RFC 8415) instead of DHCPv4.', takesArg: false },
    { flag: '-S', description: 'Stateless DHCPv6: ask for configuration only, no address.', takesArg: false },
  ],

  complete(ctx: LinuxCommandContext, args: string[]): string[] {
    const partial = args[args.length - 1] ?? '';
    if (partial.startsWith('-')) {
      return ['-v', '-d', '-r', '-x', '-w', '-1', '-nw', '-s', '-cf', '-S', '-4', '-6'].filter(f => f.startsWith(partial));
    }
    return Array.from(ctx.net.getPorts().keys());
  },

  runWithStatus: async (ctx, args) => statusOf(ctx, args),
  runWithStatusSync: (ctx, args) => statusOf(ctx, args),
  run(ctx: LinuxCommandContext, args: string[]): string {
    const invocation = parseDhclientArguments(args);
    if (invocation.kind === 'text') return invocation.text;
    const { verbose, release, exitWithoutRelease: exit, v6, stateless, server: specificServer } = invocation;
    const ports = ctx.net.getPorts();
    const unknown = invocation.interfaces.find(name => !ports.has(name));
    if (unknown !== undefined) return dhclientFatalText(`${unknown}: not found`);
    if (!ctx.executor.holdsCapability('CAP_NET_ADMIN')) return `RTNETLINK answers: Operation not permitted\n${dhclientFatalText('Open a socket for LPF: Operation not permitted')}`;
    const requested = invocation.interfaces.length > 0 ? [...invocation.interfaces] : [...ports.keys()].filter(name => name !== 'lo');

    if (v6) {
      return requested.map(name => (stateless
        ? ctx.net.requestDhcpv6Information(name, verbose)
        : ctx.net.requestDhcpv6Lease(name, verbose))).filter(text => text !== '').join('\n');
    }

    const dhcp = ctx.net.getDhcpClient();

    if (exit) {
      const targets = invocation.interfaces.length > 0 ? invocation.interfaces : [...ports.keys()];
      for (const name of targets) {
        dhcp.stopProcess(name);
        dhcp.releaseLease(name);
      }
      syncDhclientProcesses(ctx);
      return '';
    }

    if (release) {
      const targets = invocation.interfaces.length > 0 ? invocation.interfaces : [...ports.keys()];
      const outputs = targets.map(name => dhcp.releaseLease(name, verbose)).filter(text => text !== '' && text !== undefined);
      writeLeaseFiles(ctx);
      syncDhclientProcesses(ctx);
      return outputs.join('\n');
    }

    ctx.net.autoDiscoverDHCPServers();
    if (specificServer) {
      const dhcpAny = dhcp as unknown as { connectedServers: Array<{ server: unknown; serverIP: string }> };
      const servers = dhcpAny.connectedServers;
      const filtered = servers.filter(s => s.serverIP === specificServer);
      dhcpAny.connectedServers = filtered.length > 0 ? filtered : servers;
    }

    const timeout = configuredTimeout(ctx, invocation.configFile);
    for (const name of requested) startDhclientProcess(ctx, name);
    const outputs = requested.map(name => dhcp.requestLease(name, { verbose, ...(timeout === undefined ? {} : { timeout }) }));
    writeLeaseFiles(ctx);
    syncDhclientProcesses(ctx);
    return outputs.filter(text => text !== '').join('\n');
  },
};

function statusOf(ctx: LinuxCommandContext, args: string[]): { output: string; exitCode: number } {
  const output = String(dhclientCommand.run(ctx, args));
  return { output, exitCode: isDhclientFailure(output) ? 1 : 0 };
}

function configuredTimeout(ctx: LinuxCommandContext, configFile: string | undefined): number | undefined {
  const text = ctx.executor.vfs.readFile(configFile ?? '/etc/dhcp/dhclient.conf');
  const match = text === null ? null : /^\s*timeout\s+(\d+)\s*;/m.exec(text);
  return match === null ? undefined : Number(match[1]);
}

function startDhclientProcess(ctx: LinuxCommandContext, iface: string): void {
  if (dhclientPidFor(ctx.executor.processMgr, iface) !== undefined) return;
  ctx.executor.processMgr.spawn({ command: dhclientCommandLine(iface), comm: 'dhclient', user: 'root', uid: 0, gid: 0, ppid: 1, tty: '?' });
}

function syncDhclientProcesses(ctx: LinuxCommandContext): void {
  const dhcp = ctx.net.getDhcpClient();
  const pm = ctx.executor.processMgr;
  for (const [name] of ctx.net.getPorts()) {
    const existing = dhclientPidFor(pm, name);
    if (dhcp.isProcessRunning(name) && existing === undefined) startDhclientProcess(ctx, name);
    else if (!dhcp.isProcessRunning(name) && existing !== undefined) pm.kill(existing, 'SIGTERM', { silent: true });
  }
}

function writeLeaseFiles(ctx: LinuxCommandContext): void {
  const dhcp = ctx.net.getDhcpClient();
  const vfs = ctx.executor.vfs;
  if (!vfs.exists('/var/lib/dhcp')) vfs.mkdirp('/var/lib/dhcp', 0o755, 0, 0);
  const all: string[] = [];
  for (const [name] of ctx.net.getPorts()) {
    const content = dhcp.formatLeaseFile(name);
    if (!content) continue;
    all.push(content);
    vfs.writeFile(`/var/lib/dhcp/dhclient.${name}.leases`, `${content}\n`, 0, 0, 0o022);
  }
  if (all.length > 0) {
    vfs.writeFile('/var/lib/dhcp/dhclient.leases', `${all.join('\n\n')}\n`, 0, 0, 0o022);
  }
}
