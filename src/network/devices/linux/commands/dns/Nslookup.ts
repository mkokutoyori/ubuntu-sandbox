/**
 * `nslookup` — cross-platform DNS lookup utility.
 *
 * Thin wrapper around `executeNslookup` from `LinuxDnsService`.
 *
 * See `linux_gap.md` §8.4 (PR 8).
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { parseResolvConf } from '../../nss/ResolvConf';
import { executeNslookup, type BindNslookupHost } from './BindNslookup';
import { addressFamilies } from './host/LinuxHostPort';

export const nslookupCommand: LinuxCommand = {
  name: 'nslookup',
  needsNetworkContext: true,
  foregroundClient: true,
  manSection: 1,
  usage: 'nslookup [name] [server]',
  help:
    'Query Internet name servers interactively.\n\n' +
    'Queries the specified DNS server (or the system default) for\n' +
    'information about the given hostname.\n\n' +
    'OPTIONS\n' +
    '  name          The domain name to look up.\n' +
    '  server        The DNS server to query.',

  readsStdin: true,
  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    const { output, stderr } = await executeNslookup(args, nslookupHost(ctx), stdin);
    return [stderr, output].filter(Boolean).join('\n');
  },
  runWithStatus: (ctx: LinuxCommandContext, args: string[], stdin?: string) => executeNslookup(args, nslookupHost(ctx), stdin),
};

export function nslookupHost(ctx: Pick<LinuxCommandContext, 'net' | 'executor'>): BindNslookupHost {
  const { nameservers, search, ndots } = parseResolvConf(ctx.executor.readFile('/etc/resolv.conf') ?? '');
  return {
    query: (server, name, type, timeoutMs, options) => ctx.net.queryDns(server, name, type, timeoutMs, options),
    nameservers, families: addressFamilies(ctx.net), search, ndots,
    resolveServer: async (name) => (await ctx.net.resolveHostname(name))?.toString() ?? null,
  };
}
