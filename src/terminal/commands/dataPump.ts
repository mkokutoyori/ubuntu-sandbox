import type { HostCapableDevice } from '@/network';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import { DATA_PUMP_CLIENT_ERRORS, ORACLE_BANNER, ORACLE_ERRORS, oracleError, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { ORACLE_HOME_VERSION_LINE } from '@/database/oracle/commands/OracleRelease';
import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { encodeBrokerCommand } from '@/database/oracle/dataguard/BrokerCommandCodec';
import { dataPumpHelp } from '@/database/oracle/datapump/dataPumpHelp';
import { runDataPumpJob, type DataPumpOutcome, type DataPumpRequest } from '@/database/oracle/datapump/DataPumpJob';
import { isAffirmative, parseDataPumpArguments, type DataPumpCommandLine, type DataPumpTool } from '@/database/oracle/datapump/DataPumpParameters';
import { DEFAULT_HOST_CLOCK, hostBannerTime } from '@/database/oracle/time/OracleHostClock';
import { createSQLPlusSession, hostClockOf, initOracleFilesystem } from './database';

export interface DataPumpPrompt {
  readonly kind: 'password' | 'text';
  readonly promptText: string;
}

export interface DataPumpReply {
  readonly lines: string[];
  readonly prompt: DataPumpPrompt | null;
  readonly exitCode: number;
}

export interface DataPumpRun {
  readonly lines: string[];
  readonly exitCode: number;
}

const TOOLS: Readonly<Record<DataPumpTool, { readonly title: string; readonly prefix: string; readonly stop: string }>> = {
  expdp: { title: 'Export', prefix: 'UDE', stop: '' },
  impdp: { title: 'Import', prefix: 'UDI', stop: '.' },
};
const USERNAME: DataPumpPrompt = { kind: 'text', promptText: 'Username: ' };
const PASSWORD: DataPumpPrompt = { kind: 'password', promptText: 'Password: ' };
const LOGON_ATTEMPTS = 3;
const EXIT_FAILURE = 1;
const SESSION_LINE = /^(?:ERROR:|Process ID: |Session ID: |)$|^(?:Process|Session) ID: /;
const UNAVAILABLE_ERRORS = new Set([1033, 1034, 1089, 1090]);
const NETWORK_ERROR = /^(?:ORA|TNS)-12\d{3}/;
const LOGON_WORDS = /^(\S*)\s+as\s+(\w+)$/i;
const MODE_KEYWORDS = ['FULL', 'SCHEMAS', 'TABLES', 'TABLESPACES', 'TRANSPORT_TABLESPACES'] as const;
const MODE_NAMES: Readonly<Record<string, string>> = { SCHEMAS: 'schema' };
const REMAPS = ['REMAP_SCHEMA', 'REMAP_TABLESPACE', 'REMAP_TABLE'] as const;

const STARTS_MESSAGE = /^(?:[A-Z]+\d*-\d+:|Additional information:|Linux-)/;

const undeclaredAt = (column: number): string[] => [
  ...oracleError(ORACLE_ERRORS.ORA_06550, 1, column, '00201', oracleError(ORACLE_ERRORS.PLS_00201, 'SYS.DBMS_DATAPUMP').replace(/^PLS-\d+: /, '')).split('\n'),
  oracleError(ORACLE_ERRORS.ORA_06550, 1, column, '', '').split('\n')[0], 'PL/SQL: Statement ignored',
];
const UNDECLARED_DATA_PUMP = [...undeclaredAt(100), ...undeclaredAt(202)];

function instanceStatusOf(session: SQLPlusSession): string {
  return String(session.queryServer('SELECT status FROM v$instance').rows[0]?.[0]);
}

function unwrapped(lines: readonly string[]): string[] {
  return lines.reduce<string[]>((messages, line) => (
    STARTS_MESSAGE.test(line) || messages.length === 0 ? [...messages, line] : [...messages.slice(0, -1), `${messages[messages.length - 1]} ${line}`]), []);
}

export class DataPumpClient {
  private command: DataPumpCommandLine | null = null;
  private banner: string[] = [];
  private username: string | null = null;
  private attempts = 0;

  constructor(
    private readonly tool: DataPumpTool,
    private readonly device: HostCapableDevice,
    private readonly args: readonly string[],
    private readonly caller: OsSecurityContext | undefined,
    private readonly readFile: (path: string) => string | null,
  ) {}

  start(): DataPumpReply {
    initOracleFilesystem(this.device);
    const { title } = TOOLS[this.tool];
    this.banner = [
      '', `${title}: Release 19.0.0.0.0 - Production on ${hostBannerTime(hostClockOf(this.device) ?? DEFAULT_HOST_CLOCK)}`, ORACLE_HOME_VERSION_LINE, '',
      ORACLE_BANNER.UTILITIES_COPYRIGHT, '',
    ];
    if (this.args.length === 1 && /^-?help$/i.test(this.args[0])) return this.done([...this.banner, '', ...dataPumpHelp(this.tool), ''], 0);
    const parsed = parseDataPumpArguments(this.tool, this.args, this.readFile);
    if (parsed.ok === false) return this.done([...parsed.lines, ''], EXIT_FAILURE);
    if (isAffirmative(parsed.parameters.get('HELP'))) return this.done([...this.banner, '', ...dataPumpHelp(this.tool), ''], 0);
    this.command = parsed;
    if (parsed.logon === null) return this.ask(this.banner, USERNAME);
    if (!parsed.logon.hasPassword) {
      this.username = parsed.logon.words[0];
      return this.ask(this.banner.slice(0, -1), PASSWORD);
    }
    return this.logOn(parsed.logon.words, this.banner);
  }

  answer(text: string): DataPumpReply {
    if (this.username === null) {
      const entered = text.trim();
      const administrative = LOGON_WORDS.exec(entered);
      if (administrative !== null && administrative[1].includes('/')) return this.logOn([administrative[1], 'as', administrative[2]], []);
      if (entered.includes('/')) return this.logOn([entered], []);
      this.username = entered;
      return this.ask([], PASSWORD);
    }
    const administrative = LOGON_WORDS.exec(this.username);
    const [user, identifier] = (administrative?.[1] ?? this.username).split('@');
    const credentials = `${user}/${text}${identifier === undefined ? '' : `@${identifier}`}`;
    return this.logOn(administrative === null ? [credentials] : [credentials, 'as', administrative[2]], ['']);
  }

  endOfInput(): string[] {
    const { prefix, stop } = TOOLS[this.tool];
    return [`${oracleError(DATA_PUMP_CLIENT_ERRORS.UNEXPECTED_EOF, prefix)}${stop}`, '', ''];
  }

  private done(lines: string[], exitCode: number): DataPumpReply {
    return { lines, prompt: null, exitCode };
  }

  private ask(lines: readonly string[], prompt: DataPumpPrompt): DataPumpReply {
    return { lines: [...lines], prompt, exitCode: EXIT_FAILURE };
  }

  private clientError(template: string, ...values: string[]): string {
    return oracleError(template, TOOLS[this.tool].prefix, ...values);
  }

  private logOn(words: readonly string[], before: readonly string[]): DataPumpReply {
    this.attempts++;
    this.username = null;
    const { session, loginOutput } = createSQLPlusSession(this.device.getId(), [...words], this.caller, { silent: false });
    if (!session.isConnected()) return this.refusedLogon(unwrapped(loginOutput.filter(line => !SESSION_LINE.test(line))), before);
    const connected = loginOutput.indexOf('Connected to:');
    if (connected === -1) {
      session.disconnect();
      return this.refusedLogon(session.instanceDownLines(), before);
    }
    const connectedLine = `Connected to: ${loginOutput[connected + 1]}`;
    try {
      if (session.isSysdba() && instanceStatusOf(session) !== 'OPEN') return this.done([...before, connectedLine, '', ...this.clientErrors(UNDECLARED_DATA_PUMP), ''], EXIT_FAILURE);
      const outcome = this.conflict() ?? this.submit(session);
      return this.done([...before, connectedLine, ...outcome.lines], outcome.exitCode);
    } finally {
      session.disconnect();
    }
  }

  private clientErrors(messages: readonly string[]): string[] {
    const code = oracleErrorCode(messages[0] ?? '');
    return [this.clientError(DATA_PUMP_CLIENT_ERRORS.SERVER_ERROR, String(code).padStart(5, '0'), String(code)), ...messages];
  }

  private refusedLogon(messages: readonly string[], before: readonly string[]): DataPumpReply {
    const code = oracleErrorCode(messages[0] ?? '');
    const lines = [...before, ...this.clientErrors(messages)];
    if (NETWORK_ERROR.test(messages[0] ?? '')) return this.done([...lines, ''], EXIT_FAILURE);
    if (UNAVAILABLE_ERRORS.has(code) || this.attempts >= LOGON_ATTEMPTS) return this.done([...lines, this.clientError(DATA_PUMP_CLIENT_ERRORS.LOGON_ATTEMPTS), ''], EXIT_FAILURE);
    return this.ask([...lines, ''], USERNAME);
  }

  private conflict(): DataPumpOutcome | null {
    const parameters = this.command!.parameters;
    const refused = (line: string): DataPumpOutcome => ({ lines: [line, ''], exitCode: EXIT_FAILURE });
    const modes = MODE_KEYWORDS.filter(keyword => (keyword === 'FULL' ? isAffirmative(parameters.get(keyword)) : parameters.has(keyword)));
    if (modes.length > 1) {
      const [first, second] = modes;
      return refused(this.clientError(DATA_PUMP_CLIENT_ERRORS.MULTIPLE_MODES, MODE_NAMES[first] ?? first.toLowerCase(), second.toLowerCase()));
    }
    if (parameters.has('INCLUDE') && parameters.has('EXCLUDE')) return refused(this.clientError(DATA_PUMP_CLIENT_ERRORS.INCOMPATIBLE, 'include', 'exclude'));
    const badValue = this.command!.attach ? 'attach' : REMAPS.find(keyword => parameters.has(keyword) && !parameters.get(keyword)!.includes(':'))?.toLowerCase();
    if (badValue === undefined) return null;
    const line = this.clientError(DATA_PUMP_CLIENT_ERRORS.INVALID_VALUE, badValue);
    return refused(this.tool === 'expdp' ? `${line}.` : line);
  }

  private submit(session: SQLPlusSession): DataPumpOutcome {
    const request: DataPumpRequest = { tool: this.tool, parameters: [...this.command!.parameters], commandLine: this.command!.display, banner: this.banner.slice(1) };
    const local = session.serverDatabase();
    if (local !== null) return runDataPumpJob(local, session.getCurrentUser(), request);
    try {
      const result = session.queryServer(`SELECT dbms_datapump_utl.run_client_job('${encodeBrokerCommand(JSON.stringify(request))}') FROM dual`);
      return JSON.parse(String(result.rows[0][0])) as DataPumpOutcome;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { lines: [...this.clientErrors(message.split('\n')), ''], exitCode: EXIT_FAILURE };
    }
  }
}

export function dataPumpClientOn(tool: DataPumpTool, device: HostCapableDevice, args: readonly string[], user?: string): DataPumpClient {
  return new DataPumpClient(tool, device, args, device.oracleCaller?.(tool, user), path => device.readFileForEditor?.(path) ?? null);
}

export function runDataPump(tool: DataPumpTool, device: HostCapableDevice, args: readonly string[], stdin = ''): DataPumpRun {
  const client = dataPumpClientOn(tool, device, args);
  const answers = stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  const lines: string[] = [];
  let reply = client.start();
  while (reply.prompt !== null) {
    lines.push(...reply.lines);
    const typed = answers.shift();
    if (typed === undefined && reply.prompt.kind === 'text') {
      const [message, ...rest] = client.endOfInput();
      return { lines: [...lines, `${reply.prompt.promptText}${message}`, ...rest], exitCode: EXIT_FAILURE };
    }
    lines.push(reply.prompt.promptText);
    reply = client.answer(typed ?? '');
  }
  return { lines: [...lines, ...reply.lines], exitCode: reply.exitCode };
}
