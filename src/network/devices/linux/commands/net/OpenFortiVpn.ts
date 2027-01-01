import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { makeArgCompleter } from '../completionHelpers';
import { OpenFortiVpnClient, type VpnClientHost } from '../../openfortivpn/OpenFortiVpnClient';
import { mergeConfig, parseCommandLine, readConfigFile, type VpnConfig } from '../../openfortivpn/OpenFortiVpnConfig';
import { OpenFortiVpnLog } from '../../openfortivpn/OpenFortiVpnLog';
import type { AskUser } from '@/network/sslvpn/VpnClientProcess';
import { readFileOf, resolvConfOf, routeControlOf, runVpnProgram, type VpnClientProgram, type VpnCommandResult } from './VpnClientRunner';
import { HELP, OPENFORTIVPN_VERSION, USAGE } from '../../openfortivpn/OpenFortiVpnTexts';

const PROGRAM = 'openfortivpn';
const PASSWORD_PROMPT = 'VPN account password: ';

function freePseudoTerminal(ctx: LinuxCommandContext): string {
  let index = 0;
  while (ctx.executor.vfs.exists(`/dev/pts/${index}`)) index++;
  return `/dev/pts/${index}`;
}

function hostOf(ctx: LinuxCommandContext, pid: number, ask: AskUser): VpnClientHost {
  const { executor, net } = ctx;
  const { processMgr, logMgr } = executor;
  return {
    tcp: () => net.getTcpStack(),
    resolve: (name) => net.resolveHostname(name),
    trustAnchors: () => ctx.tlsTrustAnchors,
    readFile: readFileOf(ctx),
    routes: routeControlOf(ctx),
    resolvConf: resolvConfOf(ctx),
    pppd: {
      createInterface: ctx.createPppInterface,
      spawn: (command) => {
        const { pid: child } = processMgr.spawn({ command, user: 'root', uid: 0, gid: 0, ppid: pid });
        return { pid: child, exit: (status) => { if (processMgr.get(child)) processMgr.exit(child, status); } };
      },
      terminal: freePseudoTerminal(ctx),
      syslog: (message, priority, child) => logMgr.logDaemon('pppd', message, child, undefined, priority),
      nowMs: () => executor.simulatedDate().getTime(),
    },
    wait: (seconds) => new Promise((resolve) => { executor.scheduleAfter(seconds * 1000, resolve); }),
    askSecret: (prompt) => ask(prompt, true),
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

function prepare(ctx: LinuxCommandContext, args: readonly string[], log: OpenFortiVpnLog): Prepared | VpnCommandResult {
  const parsed = parseCommandLine(PROGRAM, args, log);
  const misused: VpnCommandResult = { output: '', exitCode: 1, stderr: USAGE };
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

const openFortiVpnProgram: VpnClientProgram = {
  name: PROGRAM,
  prepare: (ctx, args, console) => {
    const prepared = prepare(ctx, args, new OpenFortiVpnLog(console));
    if (!('config' in prepared)) return prepared;
    const { config, log } = prepared;
    return {
      title: [PROGRAM, ...withPasswordHidden(args, config.password)].join(' '),
      persistSeconds: config.persistent,
      ...(needsPassword(config) ? { secret: { prompt: PASSWORD_PROMPT, keep: (secret: string) => { config.password = secret; } } } : {}),
      mayRun: (asRoot) => mayRun(asRoot, prepared),
      open: (pid, ask) => new OpenFortiVpnClient(hostOf(ctx, pid, ask), config, log),
    };
  },
};

const run = (ctx: LinuxCommandContext, args: string[], stdin?: string): Promise<VpnCommandResult> => runVpnProgram(ctx, openFortiVpnProgram, args, stdin);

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
