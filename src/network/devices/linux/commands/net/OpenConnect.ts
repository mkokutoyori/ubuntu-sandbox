import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { OpenConnectClient, type OpenConnectHost } from '@/network/sslvpn/openconnect/OpenConnectClient';
import { PROGRESS, readOptions, type OpenConnectSettings } from '@/network/sslvpn/openconnect/OpenConnectOptions';
import { OPENCONNECT_JAMMY } from '@/network/sslvpn/openconnect/OpenConnectTexts';
import type { AskUser } from '@/network/sslvpn/VpnClientProcess';
import { VpncScript, type Ipv6RouteControl } from '../../openconnect/VpncScript';
import { readFileOf, resolvConfOf, routeControlOf, runVpnProgram, type VpnClientProgram, type VpnConsole } from './VpnClientRunner';

const PROGRAM = 'openconnect';
const PRIORITIES = ['err', 'info', 'debug', 'debug'];

const two = (value: number): string => String(value).padStart(2, '0');
const stampOf = (at: Date): string => `[${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}] `;

const ROOT_NEEDED = 'Failed to bind local tun device (TUNSETIFF): Operation not permitted\nTo configure local networking, openconnect must be running as root\nSee https://www.infradead.org/openconnect/nonroot.html for more information';

function ipv6RoutesOf({ net }: LinuxCommandContext): Ipv6RouteControl {
  return {
    add: ({ prefix, prefixLength, gateway, iface, metric }) => { net.addIPv6StaticRoute(prefix, prefixLength, gateway, iface, metric); },
    remove: ({ prefix, prefixLength, gateway, iface }) => { net.removeIPv6StaticRoute(prefix, prefixLength, gateway, iface); },
    towards: (destination) => {
      const [used] = net.getIPv6RoutingTable().filter((route) => destination.isInSameSubnet(route.prefix, route.prefixLength)).sort((left, right) => right.prefixLength - left.prefixLength || left.metric - right.metric);
      return used === undefined ? null : { gateway: used.nextHop, iface: used.iface };
    },
  };
}

function hostOf(ctx: LinuxCommandContext, pid: number, ask: AskUser, settings: OpenConnectSettings, console: VpnConsole, asRoot: boolean): OpenConnectHost {
  const { executor, net } = ctx;
  let detached = false;
  return {
    tcp: () => net.getTcpStack(), resolve: (name) => net.resolveHostname(name), trustAnchors: () => ctx.tlsTrustAnchors, readFile: readFileOf(ctx),
    createInterface: (wanted) => (asRoot ? ctx.createTunInterface(wanted) : null), interfaceRefusal: ROOT_NEEDED, inputEnded: 'fgets (stdin): Success',
    tunnelScript: (device, tunnel) => new VpncScript(routeControlOf(ctx), resolvConfOf(ctx), console.line, device, tunnel, ipv6RoutesOf(ctx)),
    after: (milliseconds, run) => executor.scheduleAfter(milliseconds, run),
    nowMs: () => executor.simulatedDate().getTime(), ask, print: console.line,
    progress: (level, line) => {
      if (level > settings.verbosity) return;
      if (detached && settings.syslog) console.syslog(line, PRIORITIES[level] ?? 'debug');
      else console.line(`${settings.timestamps ? stampOf(executor.simulatedDate()) : ''}${line}`);
    },
    pathMtu: (gateway) => {
      const [used] = routeControlOf(ctx).list().filter(({ network, mask }) => gateway.isInSameSubnet(network, mask)).sort((left, right) => right.mask.toCIDR() - left.mask.toCIDR() || left.metric - right.metric);
      return used === undefined ? 0 : net.getPorts().get(used.iface)?.getMTU() ?? 0;
    },
    udpConnect: (gateway, port, localPort, received) => net.udpConnect(gateway, port, {
      processName: PROGRAM, pid, ...(localPort === undefined ? {} : { localPort }), onDatagram: ({ udp }) => { if (udp.payload instanceof Uint8Array) received(udp.payload); },
    }),
    detach: () => {
      if (settings.background && settings.pidFile !== null) executor.vfs.writeFile(executor.vfs.normalizePath(settings.pidFile, executor.getCwd()), `${pid}\n`, 0, 0, 0o022);
      if (settings.background && settings.verbosity >= PROGRESS.info) console.line(`Continuing in background; pid ${pid}`);
      detached = true;
    },
  };
}

const openConnectProgram: VpnClientProgram = {
  name: PROGRAM,
  prepare: (ctx, args, console) => {
    const line = readOptions(args, readFileOf(ctx), OPENCONNECT_JAMMY);
    if (line.kind === 'version') return { output: OPENCONNECT_JAMMY.versionText, exitCode: 0 };
    if (line.kind === 'refused') return { output: line.usage ? OPENCONNECT_JAMMY.usage : '', stderr: line.complaint === null ? '' : `${line.complaint}\n`, exitCode: 1 };
    const { settings, notices } = line;
    const asRoot = ctx.executor.userMgr.currentUid === 0;
    for (const notice of notices) console.line(notice);
    let client: OpenConnectClient | null = null;
    return {
      title: [PROGRAM, ...args].join(' '), persistSeconds: 0, detaches: settings.background, mayRun: () => true, failureCode: () => client?.exitCode ?? 1,
      open: (pid, ask) => (client = new OpenConnectClient(hostOf(ctx, pid, ask, settings, console, asRoot), settings)),
    };
  },
};

export const openConnectCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'openconnect',
  needsNetworkContext: true,
  opensWireSession: true,
  ownsHelpOption: true,
  readsStdin: true,
  manSection: 8,
  binaryPath: '/usr/sbin/openconnect',
  usage: 'openconnect [options] <server>',
  help: 'Multi-protocol VPN client, for Cisco AnyConnect VPNs and others.',
  complete: makeArgCompleter({ flags: OPENCONNECT_JAMMY.longOptions.map(({ name, takesArgument }) => `--${name}${takesArgument ? '=' : ''}`) }),
  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    const result = await runVpnProgram(ctx, openConnectProgram, args, stdin);
    return `${result.output}${result.stderr ?? ''}`;
  },
  runWithStatus: (ctx: LinuxCommandContext, args: string[], stdin?: string) => runVpnProgram(ctx, openConnectProgram, args, stdin),
};
