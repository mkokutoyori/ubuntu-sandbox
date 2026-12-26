/**
 * `dnsmasq` — start the local DNS daemon by parsing a config file.
 *
 * Reads `/etc/dnsmasq.conf` (or `-C <file>`) from the virtual
 * filesystem, optionally pulls additional records from an
 * `addn-hosts=` directive, then hands the resulting config to the
 * machine's `DnsService` and starts it.
 *
 * Extracted from `LinuxPC.cmdDnsmasq`. Now usable from any
 * `LinuxMachine`, so a `LinuxServer` can finally be a DNS server —
 * which is the whole point. See `linux_gap.md` §4 and §8.4 (PR 8).
 */

import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { DNSMASQ_VERSION, type DnsmasqOutcome } from '../../dnsmasq/DnsmasqDaemon';

function runDnsmasq(ctx: LinuxCommandContext, args: string[]): DnsmasqOutcome {
  if (args.includes('--version') || args.includes('-v')) return { output: `Dnsmasq version ${DNSMASQ_VERSION}  Copyright (c) 2000-2021 Simon Kelley`, exitCode: 0 };
  const at = args.findIndex((word) => word === '-C');
  const long = args.find((word) => word.startsWith('--conf-file='));
  const configFile = long?.slice('--conf-file='.length) ?? (at >= 0 ? args[at + 1] : undefined) ?? '/etc/dnsmasq.conf';
  return ctx.dnsmasq?.run(configFile, ['dnsmasq', ...args].join(' ')) ?? { output: 'dnsmasq: not available on this machine', exitCode: 1 };
}

export const dnsmasqCommand: LinuxCommand = {
  name: 'dnsmasq',
  package: 'dnsmasq',
  needsNetworkContext: true,
  manSection: 8,
  usage: 'dnsmasq [-C config-file]',
  help:
    'A lightweight DHCP and caching DNS server.\n\n' +
    'Reads configuration from /etc/dnsmasq.conf (or the file specified\n' +
    'with -C) and starts the DNS and DHCP services.\n\n' +
    'OPTIONS\n' +
    '  -C config-file  Read configuration from the specified file\n' +
    '                  instead of /etc/dnsmasq.conf.',

  run(ctx: LinuxCommandContext, args: string[]): string {
    return runDnsmasq(ctx, args).output;
  },

  runWithStatusSync(ctx: LinuxCommandContext, args: string[]): DnsmasqOutcome {
    return runDnsmasq(ctx, args);
  },
};
