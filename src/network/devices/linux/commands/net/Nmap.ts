import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { simulatedWait } from '@/network/core/SimulatedWait';
import { IPAddress, IPv6Address } from '../../../../core/types';
import { localDeviceOf } from '../../network/HostLookup';
import { forwardAddressOfAsync, reverseNameOfAsync } from '../../network/ReverseName';
import { detectServiceFromBanner } from '@/network/scan/nmap/BannerAnalyzer';
import { linkNeighbourOf, type ScanHost } from '@/network/scan/nmap/NmapProbes';
import { runNmap } from '@/network/scan/nmap/NmapRun';
import { makeArgCompleter } from '../completionHelpers';
import { formatLocalTime } from '../../system/SystemInfo';

export { detectServiceFromBanner };

function scanHost(ctx: LinuxCommandContext): ScanHost {
  const absolute = (path: string): string => ctx.executor.vfs.normalizePath(path, ctx.executor.getCwd());
  return {
    device: localDeviceOf(ctx),
    privileged: ctx.executor.holdsCapability('CAP_NET_RAW'),
    localTime: (format, atMs) => formatLocalTime(format, atMs, ctx.executor.localZone()),
    nowMs: () => ctx.executor.simulatedDate().getTime(),
    readFile: (p) => ctx.executor.fileAccess().readFile(absolute(p)),
    readFailure: (p) => ctx.executor.fileAccess().readRefusal(absolute(p)) ?? ctx.executor.fileAccess().absenceOf(absolute(p)),
    ping: (ip, timeoutMs) => (ip.includes(':')
      ? ctx.net.ping6Sequence(new IPv6Address(ip), 1, timeoutMs)
      : ctx.net.pingSequence(new IPAddress(ip), 1, timeoutMs)),
    tcpOutcome: (ip, port) => ctx.net.tcpConnectOutcome(ip, port),
    probeService: (ip, port, payload) => ctx.net.probeService(ip, port, payload),
    routes: () => ctx.net.getRoutingTable().map((r) => ({
      dest: r.network.toString(), maskBits: r.mask.toCIDR(),
      dev: r.iface, metric: r.metric,
      gateway: r.nextHop?.toString(),
    })),
    sendUdpProbe: (ip, port, sourcePort, options) =>
      ctx.net.sendUdpProbe(new IPAddress(ip), port, sourcePort, options),
    scanProbe: (ip, port, flags, shape) =>
      ctx.net.getTcpStack().scanProbeDetail(ip, port, flags, shape),
    sendRawIpProbe: (ip, protocol) =>
      ctx.net.sendRawIpPacket(new IPAddress(ip), protocol),
    pause: simulatedWait,
    sendIcmpTimestamp: (ip) => ctx.net.sendCraftedIcmpTimestamp(new IPAddress(ip)),
    linkNeighbour: (ip) => linkNeighbourOf(localDeviceOf(ctx), ip),
    reverseName: (ip) => reverseNameOfAsync(ctx.executor.nss, ip),
    resolveName: (name) => forwardAddressOfAsync(ctx.executor.nss, name),
    tracePath: async (ip) => (await ctx.net.traceroute(new IPAddress(ip)))
      .map((h) => ({ ttl: h.hop, ip: h.ip, rttMs: h.rttMs })),
  };
}

export const nmapCommand: LinuxCommand = {
  name: 'nmap',
  package: 'nmap',
  needsNetworkContext: true,
  foregroundClient: true,
  complete: makeArgCompleter({
    flags: ['-6', '-A', '-D', '-F', '-O', '-P0', '-Pn', '-R', '-S', '-T', '-d', '-iL', '-iR', '-n',
      '-e', '-f', '-ff', '-g', '-oA', '-oG', '-oN', '-oX', '-p', '-p-', '-sP', '-sS', '-sT', '-sU',
      '-sV', '-sA', '-sF', '-sM', '-sN', '-sW', '-sX', '-sn', '-v', '-vv',
      '--badsum', '--data', '--data-length', '--data-string', '--disable-arp-ping',
      '--allports', '--exclude', '--exclude-ports', '--excludefile', '--iflist',
      '--mtu',
      '--no-stylesheet', '--open',
      '--packet-trace', '--reason', '--send-ip', '--source-port', '--stylesheet',
      '--top-ports', '--traceroute', '--ttl', '--version-all', '--version-intensity',
      '--version-light', '--webxml'],
    hostsAtBarePosition: true,
  }),
  usage: 'nmap [-iL file] [-iR n] [--exclude spec] [-sT|-sS|-sU|-sA|-sF|-sN|-sX|-sM|-sW] [-sV] [-O] [-A] [-p SPEC] [-F] [--top-ports N] [-sn] [-Pn] [--open] [--reason] [-n] [-oN file] [-oG file] [-oX file] [-oA base] <target...>',
  help: 'Discover hosts and services on a network.',

  async run(ctx: LinuxCommandContext, args: string[]): Promise<string> {
    const result = await runNmap(scanHost(ctx), args);

    const vfs = ctx.executor.vfs;
    const uid = ctx.executor.userMgr.currentUid;
    const gid = ctx.executor.userMgr.currentGid;
    const cwd = ctx.executor.getCwd();
    if (result.outputNormalPath) {
      vfs.writeFile(vfs.normalizePath(result.outputNormalPath, cwd), result.normal + '\n', uid, gid, 0o022);
    }
    if (result.outputGreppablePath && result.greppable !== null) {
      vfs.writeFile(vfs.normalizePath(result.outputGreppablePath, cwd), result.greppable + '\n', uid, gid, 0o022);
    }
    if (result.outputXmlPath && result.xml !== null) {
      vfs.writeFile(vfs.normalizePath(result.outputXmlPath, cwd), result.xml + '\n', uid, gid, 0o022);
    }

    return result.output;
  },
};
