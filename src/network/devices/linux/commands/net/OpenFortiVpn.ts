import { SubnetMask } from '@/network/core/types';
import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { listenForInterruption } from '../CommandInterruption';
import { OpenFortiVpnClient, type VpnClientHost } from '../../openfortivpn/OpenFortiVpnClient';
import { mergeConfig, parseCommandLine, readConfigFile, type VpnConfig } from '../../openfortivpn/OpenFortiVpnConfig';
import { OpenFortiVpnLog } from '../../openfortivpn/OpenFortiVpnLog';
import { HELP, OPENFORTIVPN_VERSION, USAGE } from '../../openfortivpn/OpenFortiVpnTexts';
import { RESOLV_CONF_PATH } from '../../openfortivpn/VpnResolvConf';
import type { KernelRoute, RouteControl } from '../../openfortivpn/VpnRoutes';
import type { VpnClientHandoff } from '../../InteractiveHandoff';

const PROGRAM = 'openfortivpn';
const MAIN_TABLE = 254;
const PASSWORD_PROMPT = 'VPN account password: ';

interface Result {
  readonly output: string;
  readonly exitCode: number;
  readonly stderr?: string;
}

const isDefault = (route: KernelRoute): boolean => route.mask.toCIDR() === 0;

function routeControlOf(ctx: LinuxCommandContext): RouteControl {
  const { net } = ctx;
  return {
    list: () => net.getRoutingTable().map(({ network, mask, nextHop, iface, metric }) => ({ network, mask, gateway: nextHop, iface, metric })),
    add: ({ network, mask, gateway, iface, metric }) => {
      const added = gateway === null ? net.addDeviceRoute(network, mask, iface, metric)
        : isDefault({ network, mask, gateway, iface, metric }) ? net.addDefaultRouteEntry(gateway, metric, 'add')
          : net.addStaticRoute(network, mask, gateway, metric);
      if (added) net.stampRoute(MAIN_TABLE, network, mask, { protocol: 'boot' });
      return added;
    },
    remove: (route) => (isDefault(route) && route.gateway !== null
      ? net.removeDefaultRouteEntry({ metric: route.metric })
      : net.removeRoute(route.network, new SubnetMask(route.mask.toString()), { iface: route.iface })),
  };
}

function freePseudoTerminal(ctx: LinuxCommandContext): string {
  let index = 0;
  while (ctx.executor.vfs.exists(`/dev/pts/${index}`)) index++;
  return `/dev/pts/${index}`;
}

type DaemonHost = Omit<VpnClientHost, 'pppd'> & { readonly pppd: (owner: number) => VpnClientHost['pppd'] };

function hostOf(ctx: LinuxCommandContext, askSecret: VpnClientHost['askSecret']): DaemonHost {
  const { executor, net } = ctx;
  const { vfs, processMgr, logMgr } = executor;
  const read = (path: string): string | null => vfs.readFile(vfs.normalizePath(path, executor.getCwd()));
  return {
    tcp: () => net.getTcpStack(),
    resolve: (name) => net.resolveHostname(name),
    trustAnchors: () => ctx.tlsTrustAnchors,
    readFile: read,
    routes: routeControlOf(ctx),
    resolvConf: { read: () => read(RESOLV_CONF_PATH), write: (content) => { vfs.writeFile(RESOLV_CONF_PATH, content, 0, 0, 0o022); } },
    pppd: (owner) => ({
      createInterface: ctx.createPppInterface,
      spawn: (command) => {
        const { pid } = processMgr.spawn({ command, user: 'root', uid: 0, gid: 0, ppid: owner });
        return { pid, exit: (status) => { if (processMgr.get(pid)) processMgr.exit(pid, status); } };
      },
      terminal: freePseudoTerminal(ctx),
      syslog: (message, priority, pid) => logMgr.logDaemon('pppd', message, pid, undefined, priority),
      nowMs: () => executor.simulatedDate().getTime(),
    }),
    wait: (seconds) => new Promise((resolve) => { executor.scheduleAfter(seconds * 1000, resolve); }),
    askSecret,
  };
}

interface Prepared {
  readonly config: VpnConfig;
  readonly log: OpenFortiVpnLog;
}

function gatewayInto(config: VpnConfig, gateway: string, log: OpenFortiVpnLog): boolean {
  const [host, port] = gateway.split(':');
  config.host = host;
  if (port === undefined) return true;
  config.port = Number.parseInt(port, 10) || 0;
  if (config.port > 0 && config.port <= 65535) return true;
  log.error('Specify a valid port.');
  return false;
}

function prepare(ctx: LinuxCommandContext, args: readonly string[], log: OpenFortiVpnLog): Prepared | Result {
  const parsed = parseCommandLine(PROGRAM, args, log);
  const misused: Result = { output: '', exitCode: 1, stderr: USAGE };
  if ('complaint' in parsed) return { ...misused, stderr: `${parsed.complaint === null ? '' : `${parsed.complaint}\n`}${USAGE}` };
  if (!('options' in parsed)) return { output: parsed.kind === 'help' ? HELP : `${OPENFORTIVPN_VERSION}\n`, exitCode: 0 };
  if ((parsed.options.password ?? '') !== '') {
    log.warn('You should not pass the password on the command line. Type it interactively or use a configuration file instead.');
  }
  log.debugAll('ATTENTION: the output contains sensitive information such as the THE CLEAR TEXT PASSWORD.');
  log.debug(`openfortivpn ${OPENFORTIVPN_VERSION}`);
  const { vfs } = ctx.executor;
  const file = readConfigFile(parsed.configFile === '' ? '#' : vfs.readFile(vfs.normalizePath(parsed.configFile, ctx.executor.getCwd())), log);
  if (file.problem === null) log.debug(`Loaded configuration file "${parsed.configFile}".`);
  else log.warn(`Could not load configuration file "${parsed.configFile}" (${file.problem}).`);
  const config = mergeConfig(file.settings, parsed.options);
  if (config.useSyslog) log.useSyslog();
  if (parsed.gateway !== null && !gatewayInto(config, parsed.gateway, log)) return misused;
  if (config.host === '' || config.port === 0) {
    log.error('Specify a valid host:port couple.');
    return misused;
  }
  if (config.username === '' && config.userCertificate === null) {
    log.error('Specify a username.');
    return misused;
  }
  return { config, log };
}

function describeConfiguration({ config, log }: Prepared): void {
  log.debug(`Configuration host = "${config.host}"`);
  log.debug(`Configuration realm = "${config.realm}"`);
  log.debug(`Configuration port = "${config.port}"`);
  if (config.username !== '') log.debug(`Configuration username = "${config.username}"`);
  log.debugAll(`Configuration password = "${config.password ?? ''}"`);
  if (config.otp !== '') log.debug(`One-time password = "${config.otp}"`);
}

function mayRun(asRoot: boolean, prepared: Prepared): boolean {
  describeConfiguration(prepared);
  if (asRoot) return true;
  prepared.log.error('This process was not spawned with root privileges, which are required.');
  return false;
}

const needsPassword = (config: VpnConfig): boolean => config.password === null && config.username !== '';

function withPasswordHidden(args: readonly string[], password: string | null): readonly string[] {
  return password === null || password === '' ? args : args.map((word) => (word.endsWith(password) && /^(?:-p|--p[a-z]*=|)$/.test(word.slice(0, -password.length))
    ? word.slice(0, -password.length) + '*'.repeat(password.length) : word));
}

class VpnDaemon {
  private readonly pid: number;
  private readonly releaseSignals: () => void;
  private readonly endListeners = new Set<(exitCode: number) => void>();
  private current: OpenFortiVpnClient | null = null;
  private signalled = false;
  private hasEnded = false;

  constructor(
    private readonly ctx: LinuxCommandContext, private readonly prepared: Prepared, args: readonly string[],
    private readonly host: DaemonHost, private readonly own: number | null,
  ) {
    const { processMgr } = ctx.executor;
    this.pid = own ?? processMgr.spawn({ command: [PROGRAM, ...withPasswordHidden(args, prepared.config.password)].join(' '), user: 'root', uid: 0, gid: 0, ppid: ctx.executor.currentPid() }).pid;
    this.releaseSignals = processMgr.whenKilled(this.pid, () => this.stop());
  }

  onEnd(listener: (exitCode: number) => void): void { this.endListeners.add(listener); }

  async start(): Promise<boolean> {
    const client = new OpenFortiVpnClient({ ...this.host, pppd: this.host.pppd(this.pid) }, this.prepared.config, this.prepared.log);
    this.current = client;
    client.onEnd((exitCode) => this.ended(exitCode));
    const established = await client.run();
    if (!established) this.ended(1);
    return established;
  }

  stop(): void {
    this.signalled = true;
    this.current?.stop(true);
  }

  private ended(exitCode: number): void {
    if (this.hasEnded) return;
    const { persistent } = this.prepared.config;
    if (persistent > 0 && !this.signalled) {
      this.ctx.executor.scheduleAfter(persistent * 1000, () => { if (!this.signalled) void this.start(); });
      return;
    }
    this.hasEnded = true;
    this.releaseSignals();
    const { processMgr } = this.ctx.executor;
    if (this.own === null && processMgr.get(this.pid)) processMgr.exit(this.pid, exitCode);
    for (const listener of this.endListeners) listener(exitCode);
  }
}

function terminalSession(ctx: LinuxCommandContext, args: readonly string[]): Result {
  const lineListeners = new Set<(line: string) => void>();
  const endListeners = new Set<(exitCode: number) => void>();
  const early: string[] = [];
  const log = logOf(ctx, true, (line) => {
    if (lineListeners.size === 0) early.push(line);
    for (const listener of lineListeners) listener(line);
  });
  const prepared = prepare(ctx, args, log);
  if (!('config' in prepared)) return { ...prepared, output: prepared.output + early.map((line) => `${line}\n`).join('') };
  const questionListeners = new Set<(prompt: string) => void>();
  let settle: ((secret: string) => void) | null = null;
  let daemon: VpnDaemon | null = null;
  const finish = (exitCode: number): void => { for (const listener of endListeners) listener(exitCode); };
  const ask = (prompt: string): Promise<string> => new Promise((resolve) => {
    settle = resolve;
    for (const listener of questionListeners) listener(prompt);
  });
  const host = hostOf(ctx, ask);
  const asRoot = ctx.executor.userMgr.currentUid === 0;
  const connect = (): void => {
    if (!mayRun(asRoot, prepared)) { finish(1); return; }
    daemon = new VpnDaemon(ctx, prepared, args, host, null);
    daemon.onEnd(finish);
    void daemon.start();
  };
  const handoff: VpnClientHandoff = {
    kind: 'vpn-client',
    onQuestion: (listener) => { questionListeners.add(listener); },
    onLine: (listener) => { lineListeners.add(listener); },
    onEnd: (listener) => { endListeners.add(listener); },
    start: () => {
      if (!needsPassword(prepared.config)) { connect(); return; }
      void ask(PASSWORD_PROMPT).then((secret) => {
        prepared.config.password = secret;
        connect();
      });
    },
    answer: (typed) => {
      const resolve = settle;
      settle = null;
      resolve?.(typed);
    },
    interrupt: () => {
      if (daemon === null) finish(130);
      else daemon.stop();
    },
  };
  ctx.executor.offerInteractive(handoff);
  return { output: early.map((line) => `${line}\n`).join(''), exitCode: 0 };
}

function logOf(ctx: LinuxCommandContext, terminal: boolean, line: (text: string) => void): OpenFortiVpnLog {
  return new OpenFortiVpnLog({
    terminal, line,
    syslog: (message, priority) => ctx.executor.logMgr.logDaemon(PROGRAM, message, ctx.executor.currentPid(), undefined, priority),
  });
}

async function run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<Result> {
  const { executor } = ctx;
  if (executor.interactiveTerminal && stdin === undefined && ctx.outputPiped !== true) return terminalSession(ctx, args);
  const pid = executor.currentPid();
  const held = executor.isBackgroundJob(pid) || ctx.supervised === true;
  const asRoot = executor.userMgr.currentUid === 0;
  const lines: string[] = [];
  let live = false;
  const unit = executor.processMgr.get(pid)?.serviceName;
  const log = logOf(ctx, false, (line) => {
    if (!live) lines.push(line);
    else if (unit !== undefined) executor.logMgr.logDaemon(PROGRAM, line, pid, unit);
    else if (held) executor.emitLateStdout(pid, `${line}\n`);
  });
  const prepared = prepare(ctx, args, log);
  const printed = (): string => lines.map((line) => `${line}\n`).join('');
  if (!('config' in prepared)) return { ...prepared, output: prepared.output + printed() };
  const typed = (stdin ?? '').split('\n');
  const askSecret = async (prompt: string): Promise<string> => {
    lines.push(prompt);
    return typed.shift() ?? '';
  };
  if (needsPassword(prepared.config)) prepared.config.password = await askSecret(PASSWORD_PROMPT);
  if (!mayRun(asRoot, prepared)) return { output: printed(), exitCode: 1 };
  const daemon = new VpnDaemon(ctx, prepared, args, hostOf(ctx, askSecret), held || unit !== undefined ? pid : null);
  const established = await daemon.start();
  if (established && unit !== undefined) {
    executor.holdUnitProgram(pid, new Promise((resolve) => daemon.onEnd((exitCode) => resolve({ output: '', exitCode }))));
  }
  if (!established || !held) {
    live = true;
    return { output: printed(), exitCode: established ? 0 : 1 };
  }
  const interruption = listenForInterruption(ctx);
  return new Promise((resolve) => {
    if (executor.isBackgroundJob(pid)) {
      executor.emitLateStdout(pid, printed());
      lines.length = 0;
      live = true;
      executor.announceBackgroundRunning(pid);
    }
    daemon.onEnd((exitCode) => {
      interruption.release();
      resolve({ output: live ? '' : printed(), exitCode });
    });
  });
}

export const openFortiVpnCommand: LinuxCommand = {
  name: PROGRAM,
  package: 'openfortivpn',
  needsNetworkContext: true,
  opensWireSession: true,
  ownsHelpOption: true,
  readsStdin: true,
  manSection: 1,
  binaryPath: '/usr/bin/openfortivpn',
  usage: 'openfortivpn [<host>:<port>] [-u <user>] [-p <pass>] [--trusted-cert=<digest>] [-c <file>]',
  help: 'Client for PPP+SSL VPN tunnel services.',
  complete: makeArgCompleter({
    flags: ['--config=', '--username=', '--password=', '--otp=', '--realm=', '--set-routes=', '--no-routes', '--half-internet-routes=', '--set-dns=',
      '--no-dns', '--ca-file=', '--user-cert=', '--user-key=', '--trusted-cert=', '--use-syslog', '--persistent=', '--min-tls=', '--pppd-ifname=',
      '--pppd-use-peerdns=', '--help', '--version'],
  }),
  async run(ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<string> {
    const result = await run(ctx, args, stdin);
    return `${result.output}${result.stderr ?? ''}`;
  },
  runWithStatus: run,
};
