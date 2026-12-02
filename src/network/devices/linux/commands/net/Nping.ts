import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { simulatedWait } from '@/network/core/SimulatedWait';
import { IPAddress } from '../../../../core/types';
import { PortNumber } from '@/network/core/ports/PortNumber';
import { localDeviceOf } from '../../network/HostLookup';
import { forwardAddressOfAsync } from '../../network/ReverseName';
import { runNping, type NpingHost } from '@/network/scan/nping/NpingRun';
import { makeArgCompleter } from '../completionHelpers';
import { formatLocalTime } from '../../system/SystemInfo';

function npingHost(ctx: LinuxCommandContext): NpingHost {
  return {
    device: localDeviceOf(ctx),
    privileged: ctx.executor.holdsCapability('CAP_NET_RAW'),
    localTime: (format, atMs) => formatLocalTime(format, atMs, ctx.executor.identity.timezone),
    nowMs: () => ctx.executor.simulatedDate().getTime(),
    resolveName: (name) => forwardAddressOfAsync(ctx.executor.nss, name),
    tcpConnect: (ip, port, sourcePort) =>
      ctx.net.tcpConnectOutcome(ip, port, sourcePort === null ? undefined : new PortNumber(sourcePort)),
    tcpProbe: (ip, port, flags, shape) => ctx.net.getTcpStack().scanProbeDetail(ip, port, flags, shape),
    udpProbe: (ip, port, sourcePort, options) => ctx.net.sendUdpProbe(new IPAddress(ip), port, sourcePort, options),
    echo: async (ip, options) => {
      const results = await ctx.net.pingSequence(new IPAddress(ip), 1, 1000, options.ttl, {
        dataSize: options.dataSize, ident: options.identifier, firstSeq: options.sequence,
      });
      return results.some((result) => result.success);
    },
    pause: simulatedWait,
  };
}

async function run(ctx: LinuxCommandContext, args: string[]): Promise<{ output: string; exitCode: number; stderr?: string }> {
  const outcome = await runNping(npingHost(ctx), args);
  return { output: outcome.output, exitCode: outcome.exitCode, ...(outcome.stderr === '' ? {} : { stderr: outcome.stderr }) };
}

export const npingCommand: LinuxCommand = {
  name: 'nping',
  package: 'nmap',
  needsNetworkContext: true,
  foregroundClient: true,
  manSection: 1,
  complete: makeArgCompleter({
    flags: ['--tcp-connect', '--tcp', '--udp', '--icmp', '-p', '--dest-port', '-g', '--source-port', '--seq', '--flags',
      '--ack', '--win', '--badsum', '--icmp-type', '--icmp-code', '--icmp-id', '--icmp-seq', '--ttl', '--tos', '--id',
      '--df', '--data', '--data-length', '--data-string', '--delay', '--rate', '-c', '--count', '-e', '--interface',
      '-H', '--hide-sent', '-N', '--no-capture', '-S', '--source-ip', '-v', '-q', '--quiet', '-h', '--help', '-V',
      '--version', '--privileged', '--unprivileged', '--dest-ip'],
    hostsAtBarePosition: true,
  }),
  usage: 'nping [Probe mode] [Options] {target specification}',
  help: 'Network packet generation tool / ping utility.',
  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    const outcome = await run(ctx, args);
    return [outcome.output, outcome.stderr ?? ''].filter((text) => text.length > 0).join('\n');
  },
  runWithStatus: (ctx, args) => run(ctx, args),
};
