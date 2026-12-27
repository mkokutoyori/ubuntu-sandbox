/**
 * `dig` — Linux DNS lookup utility.
 *
 * Thin wrapper around `executeDig` from `LinuxDnsService`. Reads the
 * configured resolver from `/etc/resolv.conf` via `ctx.executor`.
 *
 * See `linux_gap.md` §8.4 (PR 8).
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { executeDig, type DigHost } from './DigRunner';
import { addressFamilies } from './host/LinuxHostPort';
import { makeArgCompleter } from '../completionHelpers';

const DNS_RECORD_TYPES = ['A', 'AAAA', 'ANY', 'CNAME', 'MX', 'NS', 'PTR', 'SOA', 'SRV', 'TXT'];

export const digCommand: LinuxCommand = {
  name: 'dig',
  needsNetworkContext: true,
  foregroundClient: true,
  complete(ctx, args) {
    const partial = args[args.length - 1] ?? '';
    if (args.length >= 2 && partial === partial.toUpperCase() && partial.length > 0) {
      const types = DNS_RECORD_TYPES.filter(t => t.startsWith(partial.toUpperCase()));
      if (types.length > 0) return types;
    }
    return makeArgCompleter({ hostsAtBarePosition: true })(ctx, args);
  },
  manSection: 1,
  usage: 'dig [@server] [name] [type]',
  help:
    'DNS lookup utility.\n\n' +
    'Performs DNS lookups and displays the answers returned by the name\n' +
    'server(s). The default query is for an A record.\n\n' +
    'OPTIONS\n' +
    '  @server       Query this specific DNS server.\n' +
    '  name          The domain name to look up.\n' +
    '  type          The query type (A, AAAA, MX, NS, etc.).',

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    const { output, stderr } = await executeDig(args, digHost(ctx));
    return [stderr, output].filter(Boolean).join('\n');
  },
  runWithStatus: async (ctx: LinuxCommandContext, args: string[]) => {
    const result = await executeDig(args, digHost(ctx));
    return result.output === '' ? result : { ...result, output: `${result.output}\n` };
  },
};

function digHost(ctx: LinuxCommandContext): DigHost {
  return {
    query: (server, name, type, timeoutMs, options) => ctx.net.queryDns(server, name, type, timeoutMs, options),
    families: addressFamilies(ctx.net),
    readFile: (path) => ctx.executor.readFile(path),
    systemAnchors: () => ctx.tlsTrustAnchors,
    resolveServer: async (name) => (await ctx.net.resolveHostname(name))?.toString() ?? null,
  };
}
