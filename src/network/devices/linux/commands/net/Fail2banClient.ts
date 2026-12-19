import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import type { Fail2banAgent } from '@/network/protocols/ssh/security/Fail2banAgent';
import { simulationNowMs } from '@/network/core/SystemClock';

const FAIL2BAN_VERSION = '0.11.2';
const SOCKET_PATH = '/var/run/fail2ban/fail2ban.sock';

const USAGE = [
  'Usage: fail2ban-client [OPTIONS] <COMMAND>',
  '',
  `Fail2Ban v${FAIL2BAN_VERSION} reads log file that contains password failure report`,
  'and bans the corresponding IP addresses using firewall rules.',
  '',
  'Options:',
  '    -c, --conf <DIR>        configuration directory',
  '    -s, --socket <FILE>     socket path',
  '    -p, --pidfile <FILE>    pidfile path',
  '    --pname <NAME>          name of the process (main thread) to identify instance (default fail2ban-server)',
  '    --loglevel <LEVEL>      logging level',
  '    --logtarget <TARGET>    logging target, use file-name or stdout, stderr, syslog or sysout.',
  '    --syslogsocket auto|<FILE>',
  '    -d                      dump configuration. For debugging',
  '    --dp, --dump-pretty     dump the configuration using more human readable representation',
  '    -t, --test              test configuration (can be also specified with start parameters)',
  '    -i                      interactive mode',
  '    -v                      increase verbosity',
  '    -q                      decrease verbosity',
  '    -x                      force execution of the server (remove socket file)',
  '    -b                      start server in background (default)',
  '    -f                      start server in foreground',
  "    --async                 start server in async mode (for internal usage only, don't read configuration)",
  "    --timeout               timeout to wait for the server (for internal usage only, don't read configuration)",
  '    --str2sec <STRING>      convert time abbreviation format to seconds',
  '    -h, --help              display this help message',
  '    -V, --version           print the version (-V returns machine-readable short format)',
  '',
  'Report bugs to https://github.com/fail2ban/fail2ban/issues',
].join('\n');

interface ClientResult {
  readonly output: string;
  readonly exitCode: number;
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0');
}

function clientLogLine(ctx: LinuxCommandContext, message: string): string {
  const d = new Date(simulationNowMs());
  const stamp = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())},${pad(d.getUTCMilliseconds(), 3)}`;
  return `${stamp} ${'fail2ban'.padEnd(24)}[${ctx.executor.logMgr.allocatePid()}]: ${'ERROR'.padEnd(7)} ${message}`;
}

function nok(ctx: LinuxCommandContext, args: string, shown: string | null): ClientResult {
  const lines = [clientLogLine(ctx, `NOK: (${args},)`)];
  if (shown !== null) lines.push(shown);
  return { output: lines.join('\n'), exitCode: 255 };
}

function quoted(value: string): string {
  return `'${value}'`;
}

function treeLines(title: string, entries: ReadonlyArray<readonly [string, string | number]>): string[] {
  return entries.map(([label, value], index) => `${title}${index === entries.length - 1 ? '`-' : '|-'} ${label}:\t${value}`);
}

function jailStatus(jail: Fail2banAgent, name: string): string {
  const filter: Array<readonly [string, string | number]> = [
    ['Currently failed', jail.currentlyFailed()],
    ['Total failed', jail.totalFailed()],
    ['File list', jail.logFiles().join(' ')],
  ];
  const actions: Array<readonly [string, string | number]> = [
    ['Currently banned', jail.bannedIps().length],
    ['Total banned', jail.totalBanned()],
    ['Banned IP list', jail.bannedIps().join(' ')],
  ];
  return [
    `Status for the jail: ${name}`,
    '|- Filter',
    ...treeLines('|  ', filter),
    '`- Actions',
    ...treeLines('   ', actions),
  ].join('\n');
}

function ignoreList(entries: readonly string[]): string {
  if (entries.length === 0) return 'No IP address/network is ignored';
  return ['These IP addresses/networks are ignored:', ...entries.map((entry, index) => `${index === entries.length - 1 ? '`-' : '|-'} ${entry}`)].join('\n');
}

function monitoredFiles(paths: readonly string[]): string {
  if (paths.length === 0) return 'No file is currently monitored';
  return ['Current monitored log file(s):', ...paths.map((path, index) => `${index === paths.length - 1 ? '`-' : '|-'} ${path}`)].join('\n');
}

function jailCommand(ctx: LinuxCommandContext, jail: Fail2banAgent, verb: string, args: readonly string[]): ClientResult | null {
  const [name, option, ...values] = args;
  if (name !== jail.jailName) return nok(ctx, quoted(name ?? ''), `Sorry but the jail '${name ?? ''}' does not exist`);
  if (verb === 'set' && option === 'banip') {
    return { output: String(values.filter((ip) => jail.banIp(ip)).length), exitCode: 0 };
  }
  if (verb === 'set' && option === 'unbanip') {
    const reportAbsent = values[0] === '--report-absent';
    const ips = reportAbsent ? values.slice(1) : values;
    const missing = ips.find((ip) => !jail.bannedIps().includes(ip));
    if (reportAbsent && missing !== undefined) return nok(ctx, quoted(`${missing} is not banned`), `${missing} is not banned`);
    return { output: String(ips.filter((ip) => jail.forceUnban(ip)).length), exitCode: 0 };
  }
  if (verb === 'get') {
    if (option === 'bantime') return { output: String(jail.bantimeSeconds()), exitCode: 0 };
    if (option === 'findtime') return { output: String(jail.findtimeSeconds()), exitCode: 0 };
    if (option === 'maxretry') return { output: String(jail.maxretry()), exitCode: 0 };
    if (option === 'ignoreip') return { output: ignoreList(jail.ignoredAddresses()), exitCode: 0 };
    if (option === 'logpath') return { output: monitoredFiles(jail.logFiles()), exitCode: 0 };
    if (option === 'banip') return { output: jail.bannedIps().join(values[0] ?? ' '), exitCode: 0 };
  }
  return null;
}

function run(ctx: LinuxCommandContext, args: readonly string[]): ClientResult {
  const [command, ...rest] = args;
  if (command === undefined || command === '-h' || command === '--help') return { output: USAGE, exitCode: 0 };
  if (command === '-V') return { output: FAIL2BAN_VERSION, exitCode: 0 };
  if (command === '--version') return { output: `Fail2Ban v${FAIL2BAN_VERSION}`, exitCode: 0 };
  if (!ctx.executor.serviceMgr.isActive('fail2ban')) {
    return { output: clientLogLine(ctx, `Failed to access socket path: ${SOCKET_PATH}. Is fail2ban running?`), exitCode: 255 };
  }
  const jail = ctx.executor.fail2banJail?.() ?? null;
  const jailName = jail?.jailName ?? null;
  if (command === 'ping') return { output: 'Server replied: pong', exitCode: 0 };
  if (command === 'version') return { output: FAIL2BAN_VERSION, exitCode: 0 };
  if (command === 'status' && rest.length === 0) {
    return { output: ['Status', ...treeLines('', [['Number of jail', jailName === null ? 0 : 1], ['Jail list', jailName ?? '']])].join('\n'), exitCode: 0 };
  }
  if (command === 'status') {
    if (jail === null || rest[0] !== jailName) return nok(ctx, quoted(rest[0]), `Sorry but the jail '${rest[0]}' does not exist`);
    return { output: jailStatus(jail, jailName), exitCode: 0 };
  }
  if (command === 'unban' && rest.length > 0 && jail !== null) {
    const ips = rest[0] === '--all' ? [...jail.bannedIps()] : rest;
    return { output: String(ips.filter((ip) => jail.forceUnban(ip)).length), exitCode: 0 };
  }
  if ((command === 'set' || command === 'get') && rest.length >= 2) {
    if (jail === null) return nok(ctx, quoted(rest[0]), `Sorry but the jail '${rest[0]}' does not exist`);
    const answer = jailCommand(ctx, jail, command, rest);
    if (answer !== null) return answer;
  }
  return nok(ctx, quoted('Invalid command'), 'Invalid command');
}

export const fail2banClientCommand: LinuxCommand = {
  name: 'fail2ban-client',
  package: 'fail2ban',
  needsNetworkContext: true,
  usage: 'fail2ban-client [OPTIONS] <COMMAND>',
  run(ctx: LinuxCommandContext, args: string[]): string {
    return run(ctx, args).output;
  },
  runWithStatusSync(ctx: LinuxCommandContext, args: string[]): ClientResult {
    return run(ctx, args);
  },
  runWithStatus(ctx: LinuxCommandContext, args: string[]): Promise<ClientResult> {
    return Promise.resolve(run(ctx, args));
  },
};
