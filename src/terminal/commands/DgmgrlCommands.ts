import { ORACLE_HOME_VERSION_LINE, ORACLE_TOOLS_COPYRIGHT_LINE } from '@/database/oracle/commands/OracleRelease';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import { DEFAULT_HOST_CLOCK, hostBannerTime, hostOffsetLabel, hostWallDate } from '@/database/oracle/time/OracleHostClock';
import type { HostCapableDevice } from '@/network';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import type { OracleInstance } from '@/database/oracle/OracleInstance';
import { oracleNetClientIdentity } from '@/network/oracle-net/wire/OracleNetCall';
import { ORACLE_ERRORS, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { DGMGRL_MESSAGES, brokerMessage, undetermined } from '@/database/oracle/dataguard/broker/BrokerMessages';
import { commandForm, readCommand, type CommandForm } from '@/database/oracle/dataguard/broker/BrokerGrammar';
import { askBroker, brokerIdentifierOf, complaintAbout, runBrokerCommand } from './dgmgrl/BrokerEngine';
import { answerLines, brokerStatement, type BrokerRequest, type ObservedConfiguration } from './dgmgrl/BrokerRequest';
import { dgmgrlHelp } from './dgmgrl/DgmgrlHelp';
import { startObserver, type BrokerAnswer } from './dgmgrl/FailoverObserver';
import { remoteExecute, type RemoteLogon } from './dgmgrl/RemoteStatements';
import { createSQLPlusSession, getOracleDatabase, hostClockOf } from './database';

export const DGMGRL_PROMPT = 'DGMGRL> ';

const RELEASE_LINE = 'DGMGRL for Linux: Release 19.0.0.0.0 - Production';
const WELCOME = 'Welcome to DGMGRL, type "help" for information.';
const NOT_LOGGED_ON = 'not logged on';
const IDLE = 'Connected to an idle instance.';
const USAGE = [
  'Usage: dgmgrl [<options>] [<logon> [<command>]]',
  '  <options> ::= -silent | -echo',
  '  <logon>   ::= <usename>/<password>[@<connect_identifier>] [AS {SYSDBA|SYSDG}]',
  '  <command> ::= <one DGMGRL command>',
  '',
  '  Or: dgmgrl [<options>] @script_file_name ',
  '',
];
const FIRST_ORACLE_NET_ERROR = 12150;
const FIRST_NLS_ERROR = 12700;
const LINES_OF_INSTANCE_LIFE = /^(Database (closed|dismounted|mounted|opened)\.|ORACLE instance (started|shut down)\.|ORA-\d+.*)$/;
const SCRIPT_EXTENSION = '.dg';

export interface DgmgrlEnvironment {
  readonly files?: ClientFiles;
  readonly host?: (command: string) => string;
}

interface DgmgrlLink {
  readonly instance: OracleInstance | null;
  readonly remote: string | null;
  readonly logon?: RemoteLogon;
  readonly connectedTo: string;
  readonly byOperatingSystem: boolean;
  readonly role: string;
}

export interface DgmgrlReply {
  readonly lines: string[];
  readonly exit?: boolean;
  readonly failed?: boolean;
  readonly observing?: string;
}

function isOracleNetFailure(line: string): boolean {
  const code = oracleErrorCode(line);
  return code >= FIRST_ORACLE_NET_ERROR && code < FIRST_NLS_ERROR;
}

const unquote = (text: string): string => text.trim().replace(/^['"]|['"]$/g, '');

type ClientHandler = (client: DgmgrlClient, given: Readonly<Record<string, string | undefined>>) => DgmgrlReply;

const CLIENT_FORMS: readonly CommandForm<ClientHandler>[] = [
  commandForm('EXIT', () => ({ lines: [], exit: true })),
  commandForm('QUIT', () => ({ lines: [], exit: true })),
  commandForm('HELP [<command>] [<rest>]', (_client, { command }) => {
    const topic = dgmgrlHelp(command === undefined ? undefined : unquote(command));
    return topic === null ? { lines: [brokerMessage(DGMGRL_MESSAGES.UNRECOGNIZED, command ?? '')], failed: true } : { lines: topic };
  }),
  commandForm('CONNECT <logon> [AS SYSDBA]', (client, { logon }) => client.connect(unquote(logon ?? '/'))),
  commandForm('CONNECT <logon> AS SYSDG', (client, { logon }) => client.connect(unquote(logon ?? '/'))),
  commandForm('SHOW ALL', (client) => ({ lines: client.settings() })),
  commandForm('SET ECHO ON', (client) => client.setEcho(true)),
  commandForm('SET ECHO OFF', (client) => client.setEcho(false)),
  commandForm('SET TIME ON', (client) => client.setTiming(true)),
  commandForm('SET TIME OFF', (client) => client.setTiming(false)),
  commandForm('SQL <statement>', (client, { statement }) => client.sql(unquote(statement ?? ''))),
  commandForm('SHUTDOWN', (client) => client.shutdown('NORMAL')),
  ...['NORMAL', 'IMMEDIATE', 'ABORT'].map((mode) => commandForm<ClientHandler>(`SHUTDOWN ${mode}`, (client) => client.shutdown(mode))),
  ...['', ' MOUNT', ' NOMOUNT', ' FORCE', ' RESTRICT', ' OPEN'].map((option) => commandForm<ClientHandler>(`STARTUP${option}`, (client) => client.startup(option))),
  commandForm('START OBSERVER [<observer>] IN BACKGROUND [FILE IS <file>] [LOGFILE IS <log>] CONNECT IDENTIFIER IS <identifier>', (client, { observer, identifier }) => client.observe(observer, unquote(identifier ?? ''))),
  commandForm('START OBSERVER', (client) => client.observe(undefined, null)),
  commandForm('START OBSERVER <observer> [FILE IS <file>] [LOGFILE IS <log>]', (client, { observer }) => client.observe(observer, null)),
];

const CLIENT_COMMAND = /^(EXIT|QUIT|HELP|CONNECT|SET|SQL|SHUTDOWN|STARTUP|START)\b|^SHOW\s+ALL\s*;?$/i;
const COMMENT = /^(--(\s|$)|REM(\s|$))/i;
const EDITS_STATE_OR_PROTECTION = /^EDIT\b/i;
const HOST = /^(?:!\s+|HOST\s+)(.*?);?$/i;
const SCRIPT = /^@\s*(\S+?)\s*;?$/;

export class DgmgrlClient {
  private link: DgmgrlLink | null = null;
  private echo = false;
  private timing = false;

  constructor(
    private readonly device: HostCapableDevice,
    private readonly osContext: OsSecurityContext,
    private readonly silent: boolean,
    private readonly environment: DgmgrlEnvironment = {},
  ) {}

  get prompt(): string {
    return this.silent ? '' : DGMGRL_PROMPT;
  }

  banner(): string[] {
    if (this.silent) return [];
    return [`${RELEASE_LINE} on ${hostBannerTime(this.clock)}`, ORACLE_HOME_VERSION_LINE, '', ORACLE_TOOLS_COPYRIGHT_LINE, '', WELCOME];
  }

  private get clock() {
    return hostClockOf(this.device) ?? DEFAULT_HOST_CLOCK;
  }

  connect(identifier: string): DgmgrlReply {
    const lines: string[] = [];
    const walletless = identifier.startsWith('/@') ? '/' : identifier;
    const byOperatingSystem = walletless === '/';
    const role = byOperatingSystem ? 'SYSDG' : 'SYSDBA';
    const probe = createSQLPlusSession(this.device.getId(), [walletless, 'as', role.toLowerCase()], this.osContext);
    const admitted = probe.session.isConnected();
    const refusal = probe.loginOutput.find((line) => oracleErrorCode(line) !== 0) ?? ORACLE_ERRORS.ORA_01017;
    probe.session.disconnect();
    this.link = null;
    if (!admitted) {
      if (isOracleNetFailure(refusal)) lines.push(`Unable to connect to database using ${identifier.slice(identifier.indexOf('@') + 1)}`, refusal.trim(), '', DGMGRL_MESSAGES.FAILED);
      else lines.push(refusal.trim(), '');
      return { lines, failed: true };
    }
    const local = byOperatingSystem || !identifier.includes('@');
    const instance = local ? getOracleDatabase(this.device.getId()).instance : null;
    const remote = local ? null : identifier.slice(identifier.indexOf('@') + 1);
    const logon = remote === null ? undefined : this.logonOf(identifier);
    const connectedTo = instance?.dbUniqueName ?? this.nameBehind(remote!, logon);
    this.link = { instance, remote, logon, connectedTo, byOperatingSystem, role };
    if (instance?.state === 'SHUTDOWN') return { lines: [IDLE] };
    return { lines: [brokerMessage(DGMGRL_MESSAGES.CONNECTED_TO, connectedTo), ...(this.silent ? [] : [`Connected as ${role}.`])] };
  }

  private logonOf(identifier: string): RemoteLogon {
    const credentials = identifier.slice(0, identifier.indexOf('@'));
    const slash = credentials.indexOf('/');
    return {
      username: slash < 0 ? credentials : credentials.slice(0, slash),
      password: slash < 0 ? '' : credentials.slice(slash + 1),
      identity: oracleNetClientIdentity(this.osContext),
    };
  }

  private nameBehind(remote: string, logon: RemoteLogon | undefined): string {
    const [answer] = askBroker(this.device, remote, { kind: 'facts' }, logon);
    try { return (JSON.parse(answer) as { dbUniqueName: string }).dbUniqueName; } catch { return (remote.split('/').pop() ?? '').toUpperCase(); }
  }

  settings(): string[] {
    const setting = (name: string, value: string): string => `${name.padEnd(20)}${value}`;
    return [setting('trace_level', 'USER'), setting('echo', this.echo ? 'ON' : 'OFF'), setting('time', this.timing ? 'ON' : 'OFF'), 'observerconfigfile = observer.ora'];
  }

  private isSilenced(typed: string, line: string): boolean {
    return line === DGMGRL_MESSAGES.ENABLED || line === DGMGRL_MESSAGES.DISABLED || (line === DGMGRL_MESSAGES.SUCCEEDED && EDITS_STATE_OR_PROTECTION.test(typed));
  }

  setEcho(on: boolean): DgmgrlReply {
    this.echo = on;
    return { lines: [] };
  }

  setTiming(on: boolean): DgmgrlReply {
    this.timing = on;
    return { lines: [] };
  }

  sql(statement: string): DgmgrlReply {
    if (this.link === null) return { lines: [NOT_LOGGED_ON], failed: true };
    const refusedWith = (error: string): DgmgrlReply => ({ lines: [error, '', DGMGRL_MESSAGES.FAILED], failed: true });
    if (/^\s*(SELECT|WITH)\b/i.test(statement)) return refusedWith(ORACLE_ERRORS.ORA_24374);
    const answer = remoteExecute(this.device, this.identifier(this.link), [statement], this.link.logon);
    if (answer.ok === false) return refusedWith(answer.error);
    const problem = answer.outputs[0].split('\n').find((line) => /^ORA-\d+/.test(line.trim()));
    return problem === undefined ? { lines: [DGMGRL_MESSAGES.SUCCEEDED] } : refusedWith(problem.trim());
  }

  private identifier({ instance, remote }: DgmgrlLink): string {
    return remote ?? brokerIdentifierOf(this.device, instance!);
  }

  private administer(statement: string): string[] {
    const own = createSQLPlusSession(this.device.getId(), ['/', 'as', 'sysdba'], this.osContext);
    const lines = own.session.processLine(statement).output.filter((line) => LINES_OF_INSTANCE_LIFE.test(line));
    own.session.disconnect();
    return lines;
  }

  shutdown(mode: string): DgmgrlReply {
    if (this.link?.instance == null) return { lines: [NOT_LOGGED_ON], failed: true };
    return { lines: [...this.administer(`SHUTDOWN ${mode}`), IDLE] };
  }

  startup(option: string): DgmgrlReply {
    if (this.link?.instance == null) return { lines: [NOT_LOGGED_ON], failed: true };
    const connected = brokerMessage(DGMGRL_MESSAGES.CONNECTED_TO, this.link.connectedTo);
    const lines = this.administer(`STARTUP${option}`);
    const failed = lines.some((line) => /^ORA-/.test(line));
    return failed ? { lines: [...lines, '', connected], failed } : { lines: [connected, ...lines] };
  }

  observe(name: string | undefined, backgroundIdentifier: string | null): DgmgrlReply {
    if (this.link === null) return { lines: [NOT_LOGGED_ON], failed: true };
    const host = (this.device as { getHostname?: () => string }).getHostname?.() ?? this.device.getId();
    const observer = name === undefined ? host : unquote(name);
    const ask = (identifier: string, request: BrokerRequest): BrokerAnswer => {
      const sent = remoteExecute(this.device, identifier, [brokerStatement(request)]);
      return sent.ok === true ? { reached: true, lines: answerLines(sent.outputs[0]) } : { reached: false, error: sent.error };
    };
    const identifier = this.identifier(this.link);
    const observed = ask(identifier, { kind: 'observed' });
    if (observed.reached === false) return { lines: [`Error: ${observed.error}`, '', DGMGRL_MESSAGES.OBSERVER_NOT_STARTED], failed: true };
    if (!observed.lines[0].startsWith('{')) return { lines: undetermined(observed.lines[0]), failed: true };
    const view = JSON.parse(observed.lines[0]) as ObservedConfiguration;
    const registered = ask(view.primaryIdentifier, { kind: 'register', observer, host });
    const refusal = registered.reached === true ? registered.lines : [`Error: ${registered.error}`, '', DGMGRL_MESSAGES.OBSERVER_NOT_STARTED];
    if (refusal.length > 0) return { lines: refusal, failed: true };
    const wallTime = (): string => `${hostWallDate(this.clock).toISOString().slice(0, -1)}${hostOffsetLabel(this.clock)}`;
    const opening = startObserver(this.device.getId(), observer, view, { ask, wallTime });
    if (backgroundIdentifier === null) return { lines: opening, observing: observer };
    return { lines: [`Submitted command "START OBSERVER" using connect identifier "${backgroundIdentifier}"`] };
  }

  run(typed: string): DgmgrlReply {
    const text = typed.trim();
    const reply = this.answer(text);
    return this.echo && text !== '' ? { ...reply, lines: [text, ...reply.lines] } : reply;
  }

  private answer(text: string): DgmgrlReply {
    if (text === '' || COMMENT.test(text)) return { lines: [] };
    const host = HOST.exec(text);
    if (host !== null) return { lines: [`Executing operating system command(s):" ${host[1]}"`, ...this.onHost(host[1])] };
    const script = SCRIPT.exec(text);
    if (script !== null) return this.script(script[1]);
    if (CLIENT_COMMAND.test(text)) {
      const reading = readCommand(text, CLIENT_FORMS);
      return reading.understood === false ? { lines: reading.complaint, failed: true } : reading.handler(this, reading.given);
    }
    const complaint = complaintAbout(text);
    if (complaint !== null) return { lines: complaint, failed: true };
    if (this.link === null) return { lines: [NOT_LOGGED_ON], failed: true };
    const { instance, remote, logon, connectedTo, byOperatingSystem, role } = this.link;
    const link = { connectedTo, byOperatingSystem, role };
    if (instance?.state === 'SHUTDOWN') return { lines: undetermined(ORACLE_ERRORS.ORA_01034), failed: true };
    const spoken = instance !== null ? runBrokerCommand(this.device, instance, text, link) : askBroker(this.device, remote!, { kind: 'command', typed: text, link }, logon);
    const lines = this.silent ? spoken.filter((line) => !this.isSilenced(text, line)) : spoken;
    if (lines.includes(DGMGRL_MESSAGES.NO_LONGER_CONNECTED)) this.link = null;
    return { lines, failed: lines.some((line) => /^(Error:|ORA-\d+)/.test(line)) };
  }

  private onHost(command: string): string[] {
    const output = this.environment.host?.(command) ?? '';
    return output === '' ? [] : output.replace(/\n$/, '').split('\n');
  }

  private script(name: string): DgmgrlReply {
    const files = this.environment.files;
    const content = files?.read(name) ?? (name.includes('.') ? null : files?.read(`${name}${SCRIPT_EXTENSION}`)) ?? null;
    if (content === null) return { lines: [`Target file "${name}" does not exist or cannot be accessed`], failed: true };
    const lines: string[] = [];
    for (const statement of content.match(/[^;]+;?/g) ?? []) {
      const command = statement.split('\n').map((line) => line.trim()).filter((line) => line !== '').join(' ');
      if (command === '') continue;
      const reply = this.run(command);
      lines.push(...reply.lines);
      if (reply.exit === true || reply.observing !== undefined) return { ...reply, lines };
    }
    return { lines };
  }
}

interface Invocation {
  readonly silent: boolean;
  readonly echo: boolean;
  readonly logon: string | null;
  readonly command: string | null;
}

function readInvocation(args: readonly string[]): Invocation | { readonly unknown: string } {
  const flags = args.filter((arg) => arg.startsWith('-'));
  const unknown = flags.find((flag) => !['-silent', '-echo'].includes(flag.toLowerCase()));
  if (unknown !== undefined) return { unknown };
  const [first, ...others] = args.filter((arg) => !arg.startsWith('-'));
  const rest = /^AS$/i.test(others[0] ?? '') && /^(SYSDBA|SYSDG)$/i.test(others[1] ?? '') ? others.slice(2) : others;
  if (rest.length > 1) return { unknown: rest[1] };
  const scripted = first?.startsWith('@') === true;
  return { silent: flags.some((flag) => /^-silent$/i.test(flag)), echo: flags.some((flag) => /^-echo$/i.test(flag)), logon: scripted ? null : first ?? null, command: scripted ? first : rest[0] ?? null };
}

export interface DgmgrlConversation {
  readonly logon: string | null;
  readonly silent: boolean;
}

export function dgmgrlConversation(args: readonly string[]): DgmgrlConversation | null {
  const invocation = readInvocation(args);
  return 'unknown' in invocation || invocation.command !== null ? null : { logon: invocation.logon, silent: invocation.silent };
}

export interface DgmgrlRun {
  readonly output: string;
  readonly exitCode: number;
}

export function runDgmgrl(device: HostCapableDevice, args: readonly string[], stdin: string | undefined, osContext: OsSecurityContext, environment: DgmgrlEnvironment = {}): DgmgrlRun {
  const invocation = readInvocation(args);
  if ('unknown' in invocation) return { output: [`Unknown option: ${invocation.unknown}`, ...USAGE].join('\n'), exitCode: 0 };
  const client = new DgmgrlClient(device, osContext, invocation.silent, environment);
  if (invocation.echo) client.setEcho(true);
  const opening = [...client.banner(), ...(invocation.logon === null ? [] : client.connect(invocation.logon).lines)];
  if (invocation.command !== null) {
    const reply = client.run(invocation.command);
    return { output: [...opening, ...reply.lines].join('\n'), exitCode: reply.failed === true ? 1 : 0 };
  }
  const lines = (stdin ?? '').replace(/\n$/, '').split('\n');
  let output = opening.map((line) => `${line}\n`).join('');
  for (const line of stdin === undefined || stdin === '' ? [] : lines) {
    const reply = client.run(line);
    output += `${client.prompt}${reply.lines.map((shown) => `${shown}\n`).join('')}`;
    if (reply.exit === true || reply.observing !== undefined) return { output: output.replace(/\n$/, ''), exitCode: 0 };
  }
  return { output: `${output}${client.prompt}`.replace(/\n$/, ''), exitCode: 0 };
}
