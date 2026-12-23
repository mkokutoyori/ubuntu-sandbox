import { ClientStreams, type ClientStreamsRun } from './ClientStreams';
import type { ClientPrompt, ClientReply, PromptingClient } from '@/terminal/subshells/ClientDialogSubShell';
import type { HostCapableDevice } from '@/network';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import type { OsSecurityContext } from '@/database/oracle/security/types';
import type { ClientFiles } from '@/database/oracle/commands/ClientFiles';
import type { SQLPlusSession } from '@/database/oracle/commands/SQLPlusSession';
import { ORACLE_ERRORS, ORACLE_BANNER, SQLLDR_ERRORS, oracleError } from '@/database/oracle/OracleConfig';
import { ORACLE_HOME_VERSION_LINE } from '@/database/oracle/commands/OracleRelease';
import { ControlFileError, parseControlFile, type ControlFile } from '@/database/oracle/sqlloader/ControlFile';
import { LoadJob, dataFilesOf, replacedExtension, unopenableFile, withExtension } from '@/database/oracle/sqlloader/LoadJob';
import { clockSpan, dataFileLines, parameterLines, tableLines } from '@/database/oracle/sqlloader/LoadLog';
import { LoaderParameters, ParameterError } from '@/database/oracle/sqlloader/LoaderParameters';
import type { LoadServer } from '@/database/oracle/sqlloader/LoadServer';
import { SQLLDR_USAGE } from '@/database/oracle/sqlloader/sqlldrUsage';
import { DEFAULT_HOST_CLOCK, hostBannerTime, type OracleHostClock } from '@/database/oracle/time/OracleHostClock';
import { NETWORK_ERROR, openClientSession } from './clientLogon';
import { hostClockOf, initOracleFilesystem } from './database';

const USERNAME: ClientPrompt = { kind: 'text', promptText: 'Username:' };
const PASSWORD: ClientPrompt = { kind: 'password', promptText: 'Password:' };
const CONTROL: ClientPrompt = { kind: 'text', promptText: 'control = ' };
const EXIT_FAILURE = 1;
const EXIT_FATAL = 3;
const ADMINISTRATIVE = /^(.*?)\s+as\s+(\w+)$/i;
const LOG_UMASK = 0o022;

function logonWords(credentials: string): string[] {
  const plain = credentials.replace(/^(["'])(.*)\1$/s, '$2').trim();
  const administrative = ADMINISTRATIVE.exec(plain);
  const connect = administrative === null ? plain : administrative[1];
  const slash = connect.indexOf('/');
  const at = connect.indexOf('@');
  const ordered = at !== -1 && at < slash ? `${connect.slice(0, at)}/${connect.slice(slash + 1)}${connect.slice(at, slash)}` : connect;
  return administrative === null ? [ordered] : [ordered, 'as', administrative[2]];
}

function loadServerOn(session: SQLPlusSession): LoadServer {
  return {
    schema: session.getCurrentSchema(),
    query: (sql, cursorText) => {
      const result = session.queryServer(sql, cursorText);
      if (!result.isQuery && result.message !== undefined && /^ORA-\d+:/.test(result.message)) throw new Error(result.message);
      return result;
    },
    describe: relation => {
      const described = session.describeOnServer(relation);
      return described.kind === 'columns' ? described.columns : null;
    },
    directPath: request => session.directPathOnServer(request),
  };
}

export class SqlLoaderClient implements PromptingClient {
  private parameters: LoaderParameters | null = null;
  private banner: string[] = [];
  private asked: 'USERID' | 'PASSWORD' | 'CONTROL' = 'USERID';
  private readonly clock: OracleHostClock;
  private startedAtMs = 0;
  private startedOn = '';
  private readonly cpuStart = performance.now();

  constructor(
    private readonly device: HostCapableDevice,
    private readonly args: readonly string[],
    private readonly caller: OsSecurityContext | undefined,
    private readonly files: ClientFiles,
  ) {
    this.clock = hostClockOf(device) ?? DEFAULT_HOST_CLOCK;
  }

  start(): ClientReply {
    initOracleFilesystem(this.device);
    this.startedAtMs = this.clock.nowMs();
    this.startedOn = hostBannerTime(this.clock);
    this.banner = ['', `SQL*Loader: Release 19.0.0.0.0 - Production on ${this.startedOn}`, ORACLE_HOME_VERSION_LINE, '', ORACLE_BANNER.UTILITIES_COPYRIGHT, ''];
    if (this.args.length === 0) return this.done([...this.banner, ...SQLLDR_USAGE], 0);
    try {
      this.parameters = LoaderParameters.parse(this.args, path => this.files.read(path));
    } catch (error) {
      if (!(error instanceof ParameterError)) throw error;
      return this.refuse([], [...error.lines, ...this.banner, SQLLDR_ERRORS.COMMAND_LINE]);
    }
    if (this.parameters.flag('HELP')) return this.done([...this.banner, ...SQLLDR_USAGE], 0);
    return this.proceed();
  }

  answer(line: string): ClientReply {
    if (this.asked === 'CONTROL') {
      if (line.trim() === '') return this.refuse([], [SQLLDR_ERRORS.NO_CONTROL_FILE]);
      this.parameters = this.parameters!.with([['CONTROL', line.trim()]]);
      return this.proceed();
    }
    if (this.asked === 'USERID') {
      this.parameters = this.parameters!.with([['USERID', line.trim()]]);
      return this.proceed();
    }
    const [user, identifier] = this.parameters!.text('USERID')!.split('@');
    this.parameters = this.parameters!.with([['USERID', `${user}/${line}${identifier === undefined ? '' : `@${identifier}`}`]]);
    return this.proceed();
  }

  private proceed(): ClientReply {
    const credentials = this.parameters!.text('USERID');
    if (credentials === null) return this.ask('USERID', USERNAME, []);
    if (!credentials.includes('/')) return this.ask('PASSWORD', PASSWORD, []);
    if (this.parameters!.text('CONTROL') === null) return this.ask('CONTROL', CONTROL, ['']);
    return this.execute(credentials);
  }

  private ask(asked: 'USERID' | 'PASSWORD' | 'CONTROL', prompt: ClientPrompt, lines: string[]): ClientReply {
    this.asked = asked;
    return { lines, prompt, exitCode: EXIT_FAILURE };
  }

  private refuse(shown: readonly string[], messages: readonly string[], exitCode: number = EXIT_FAILURE): ClientReply {
    return { lines: [...shown, ...messages], prompt: null, exitCode, errorsFrom: shown.length };
  }

  private done(lines: string[], exitCode: number): ClientReply {
    return { lines, prompt: null, exitCode };
  }

  private execute(credentials: string): ClientReply {
    const parameters = this.parameters!;
    const shown = parameters.silences('HEADER') ? [] : this.banner;
    if (parameters.number('ROWS') === 0) return this.refuse(shown, [SQLLDR_ERRORS.INVALID_ROWS]);
    const controlPath = withExtension(parameters.text('CONTROL')!, 'ctl');
    const logPath = this.logPath(controlPath);
    const writeLog = (lines: readonly string[]): boolean => this.files.write(logPath, [...this.banner, ...lines].map(line => `${line}\n`).join(''), LOG_UMASK);
    if (!writeLog([])) return this.refuse(shown, [oracleError(SQLLDR_ERRORS.LOG_FILE, logPath)], EXIT_FATAL);
    const refused = (messages: readonly string[]): ClientReply => {
      writeLog(messages);
      return this.refuse(shown, messages);
    };
    if (/\/(?=@|$)/.test(credentials) && credentials !== '/') return refused([SQLLDR_ERRORS.LOGON, ORACLE_ERRORS.ORA_01005]);
    const logon = openClientSession(this.device, logonWords(credentials), this.caller);
    if (logon.ok === false) return refused([NETWORK_ERROR.test(logon.messages[0] ?? '') ? SQLLDR_ERRORS.SERVER_ATTACH : SQLLDR_ERRORS.LOGON, ...logon.messages]);
    try {
      const control = this.readControl(controlPath);
      return Array.isArray(control) ? refused(control) : this.load(control as ControlFile, controlPath, logPath, loadServerOn(logon.session), shown, writeLog);
    } finally {
      logon.session.disconnect();
    }
  }

  private logPath(controlPath: string): string {
    const typed = this.parameters!.text('LOG');
    if (typed === null) return replacedExtension(controlPath, 'log');
    return typed.endsWith('/') ? `${typed}${replacedExtension(controlPath.replace(/^.*\//, ''), 'log')}` : withExtension(typed, 'log');
  }

  private readControl(path: string): ControlFile | string[] {
    const text = this.files.read(path);
    if (text === null) return unopenableFile(path, this.files);
    if (text.trim() === '') return [oracleError(SQLLDR_ERRORS.CANNOT_READ, path), SQLLDR_ERRORS.END_OF_FILE];
    try {
      return parseControlFile(text);
    } catch (error) {
      if (error instanceof ControlFileError) return [...error.lines];
      throw error;
    }
  }

  private load(
    control: ControlFile, controlPath: string, logPath: string, server: LoadServer, shown: readonly string[], writeLog: (lines: readonly string[]) => boolean,
  ): ClientReply {
    const parameters = this.parameters!.completedBy(control.options);
    const dataFiles = dataFilesOf(control, controlPath, parameters);
    const [readSize, bindSize] = [parameters.number('READSIZE')!, parameters.number('BINDSIZE')!];
    const notices = [
      ...(control.inlineData !== null && dataFiles.every(file => file.name !== controlPath) ? [SQLLDR_ERRORS.DATA_NOT_INLINE, ''] : []),
      ...(readSize < bindSize ? [`specified value for readsize(${readSize}) less than bindsize(${bindSize})`] : []),
    ];
    const report = new LoadJob(control, parameters, this.files, server, dataFiles, controlPath, logPath).run();
    writeLog([
      `Control File:   ${controlPath}`, ...dataFileLines(dataFiles), '', ...parameterLines(parameters, parameters.flag('DIRECT')), ...tableLines(control), ...report.log,
      ...(report.finished ? this.closingLines() : []),
    ]);
    return this.done([...shown, ...notices, ...report.screen], report.exitCode);
  }

  private closingLines(): string[] {
    const cpu = performance.now() - this.cpuStart;
    return [
      '', `Run began on ${this.startedOn}`, `Run ended on ${hostBannerTime(this.clock)}`, '',
      `Elapsed time was:     ${clockSpan(Math.max(this.clock.nowMs() - this.startedAtMs, cpu))}`, `CPU time was:         ${clockSpan(cpu)}`,
    ];
  }
}

export function sqlLoaderOn(device: HostCapableDevice, args: readonly string[], session?: LinuxShellSession): SqlLoaderClient {
  const files = device.oracleClientFiles(session);
  return new SqlLoaderClient(device, args, device.oracleCaller?.('sqlldr'), files);
}

export function runSqlLoader(device: HostCapableDevice, args: readonly string[], stdin: string): ClientStreamsRun {
  const client = sqlLoaderOn(device, args);
  const answers = stdin === '' ? [] : stdin.replace(/\n$/, '').split('\n');
  const streams = new ClientStreams();
  let reply = client.start();
  while (reply.prompt !== null) {
    streams.reply(reply.lines, reply.lines.length);
    streams.stdout(`${reply.prompt.promptText}${reply.prompt.kind === 'password' ? '\n' : ''}`);
    reply = client.answer(reply.prompt.kind === 'password' ? '' : answers.shift() ?? '');
  }
  streams.reply(reply.lines, reply.errorsFrom ?? reply.lines.length);
  return streams.exit(reply.exitCode);
}
