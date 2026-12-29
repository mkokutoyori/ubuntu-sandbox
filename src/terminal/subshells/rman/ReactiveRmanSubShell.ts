import { oracleInstanceKey } from '@/terminal/commands/database';
import { localInstanceNamedBy } from '@/database/oracle/client/LocalInstance';
import { ChannelSessions } from './core/channelSessions';
import { writtenName } from '@/database/oracle/naming/QuotedNames';
import type { ClientProcess, HostCapableDevice } from '@/network/equipment/HostCapabilities';
import type { ReadFailure } from './core/commandFileTranscript';
import { INCLUDE_COMMAND, fileLines, scriptTranscript } from './core/scriptTranscript';
import { rmanNumbersMessages, rmanUsesNoCatalog } from './RmanCommandLine';
import { ORACLE_ERRORS, oracleErrorCode } from '@/database/oracle/OracleConfig';
import { clientCharacterSetIn } from '@/database/oracle/nls/ClientCharacterSet';
import { clientNlsOf, type EnvironmentLookup } from '@/database/oracle/nls/ClientNls';
import { errorLines } from './commands/RecoveryCatalogCommands';
import { rmanClientLogonError, rmanCommandLineConnection, rmanCommandLineLogonFailure } from './RmanClientNls';
import { withMessageNumbers } from './core/messageNumbers';
import { AutomaticChannelSession, CHANNEL_CONFIGURATION_COMMAND, IMPLICIT_CROSSCHECK_STEP, MOUNT_COMMAND, USER_CHANNEL_ALLOCATED } from './core/automaticChannelSession';
import { MAINTENANCE_ALLOCATION_COMMAND } from './core/maintenanceChannels';
import { FIRST_AUTOMATIC_CHANNEL } from './core/channelAllocation';
import { beforeCaret, wordEndAt } from '@/terminal/completion/caret';
import type { CompletionItem } from '@/terminal/completion/sql/types';
/**
 * ReactiveRmanSubShell — ISubShell adapter over the reactive RmanSession.
 *
 * Subscribes to session.events$ and converts each event into Oracle-
 * shaped terminal lines, accumulated in `_outputBuffer`. processLine()
 * drains the buffer after delegating to the session.
 *
 * Public entry point used by the existing RmanSubShell.create() factory:
 *   ReactiveRmanSubShell.create(args, device)   — wraps device → context
 *   ReactiveRmanSubShell.fromContext(args, ctx) — injected context (tests)
 */

import { RmanCompleter } from './completion/RmanCompleter';
import { simulationNowMs } from '@/network/core/SystemClock';

import type { KeyEvent } from '@/terminal/sessions/TerminalSession';
import type { ISubShell, SubShellResult } from '../ISubShell';
import type { IRmanSession } from './session/IRmanSession';
import type { RmanEvent } from './core/types';
import type { IRmanOracleContext } from './integration/IRmanOracleContext';
import { RmanSession } from './session/RmanSession';
import { RmanSessionOptionsBuilder } from './session/RmanSessionOptionsBuilder';
import { rmanErrorMessage, type RmanError } from './core/RmanError';
import { formatOracleDate, formatElapsed, formatFailureTime } from './core/pureUtils';
import { LinuxRmanContext } from './integration/LinuxRmanContext';
import { credentialsOf, identifierOf } from './core/connectString';
import { RetargetableRmanContext } from './integration/RetargetableRmanContext';
import { RmanLoggerActor } from './actors/RmanLoggerActor';
import { OracleInstanceWatcherActor } from './actors/OracleInstanceWatcherActor';
import { DeviceCatalogRegistry } from './catalog/DeviceCatalogRegistry';
import { DeviceConfigRegistry } from './session/DeviceConfigRegistry';
import type { Equipment } from '@/network';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { RmanSpool } from './RmanSpool';
import { backupPieceListing } from './core/backupPieceListing';
import { readsRepositoryWhileSetting, repositoryNoticeInPlace } from './core/repositoryNotice';
import { RMAN_CURRENT_LOG_ARCHIVED, RMAN_DELETE_CONFIRMATION_PROMPT, RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, RMAN_INVALID_RESPONSE, RMAN_REPOSITORY_NOTICE, rmanErrorCode, rmanMessage, rmanStack } from './core/RmanMessages';
import { echoGap, echoedCommand } from './core/batchEcho';
import { closingBraceAt, oneLineBlockStatements } from './core/blockBody';
import { RmanStatementReader, opensABlock, statementEnds, positionInStatement, type ReadStatement } from './core/statementReader';
import { expectedAfter, isRefusedBeforeItsEnd } from './grammar/syntaxRefusal';
import { endsWithItsLine, isDescribe, isPlsqlBlock, isSqlStatement } from './core/sqlStatement';
import type { DeletionPreview } from './commands/DeleteCommand';

function scriptReader(ctx: IRmanOracleContext): (path: string) => string | null {
  return path => {
    if (!ctx.vfs.fileExists(path)) return null;
    const read = ctx.vfs.readFile(path);
    return read.ok === true ? new TextDecoder().decode(read.value) : null;
  };
}

const REPOSITORY_LOOKUP_ERROR = /^RMAN-202\d\d: /;
const TARGET_LOOKUP_FAILURE = /^RMAN-(?:20201|20202|20215|20242|20230|20232|06587|06950|07537)\b/;

const SILENT_OPERATIONS: ReadonlySet<string> = new Set(['CROSSCHECK', 'DELETE_EXPIRED', 'DELETE_OBSOLETE']);
const writesPieces = (operation: string): boolean => operation.startsWith('BACKUP_') || operation === 'AUTOBACKUP_CONTROLFILE';
const DEVICE_ALLOCATION_ERROR = oracleErrorCode(ORACLE_ERRORS.ORA_19554);
const CATALOG_DEFAULT_CHANNEL = rmanMessage(RMAN_ERRORS.RMAN_03009_CATALOG, '');
const CATALOG_OPEN_CHANNEL = rmanMessage(RMAN_ERRORS.RMAN_03009_CATALOG_OPEN_CHANNEL, '');
const ANNOUNCED_JOB = /^Starting (?:backup|restore|recover|validate) at /;
const LEAVING_COMMAND = /^(?:EXIT|QUIT)\s*;?$/i;
const REPOSITORY_COMMAND = /^(SHOW|CROSSCHECK|CONFIGURE|LIST|ADVISE|REPAIR|REPORT|SWITCH|SQL|DELETE|SHUTDOWN|CHANGE|CATALOG|CONVERT|SEND|ALLOCATE\s+CHANNEL\s+FOR\s+MAINTENANCE)\b/i;

function columnNamedIn(output: readonly string[]): number | null {
  const [head, tail] = rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, '\u0000').split('\u0000');
  const position = output.find(entry => entry.startsWith(head) && entry.endsWith(tail));
  return position === undefined ? null : Number(position.slice(head.length, position.length - tail.length));
}

export interface RmanLaunch {
  readonly user?: string;
  readonly environment?: EnvironmentLookup;
  readonly bequeathLogonError?: () => string | undefined;
}

const RMAN_PROCESS_TITLE = 'rman';

interface StatementLineResult extends SubShellResult {
  readonly statements?: string[][];
  readonly verbatim?: boolean;
}

export class ReactiveRmanSubShell implements ISubShell {
  readonly kind = 'rman';
  readonly connection = 'subshell' as const;
  private readonly _outputBuffer: string[] = [];
  private readonly _unsubs: Array<() => void> = [];
  private readonly _loggerActor:   RmanLoggerActor | null;
  private readonly _oracleWatcher: OracleInstanceWatcherActor | null;
  private _shouldExit = false;
  private _pendingDeletion: DeletionPreview | null = null;
  private _hostShellRequested = false;
  private _disposed   = false;
  private readonly _completer: RmanCompleter | null;
  private _echoing = false;
  private _includeDepth = 0;
  private _includeJustClosed = false;
  private _closingRecorded = false;
  private _closingBlanks: number | null = null;
  private readonly _newReader = (): RmanStatementReader => new RmanStatementReader(text => isRefusedBeforeItsEnd(text, 'prompt'));
  private readonly _reader = this._newReader();
  private _blockLine = 1;
  private readonly _typed: string[] = [];
  private _readsCommandFile = false;

  private _client: ClientProcess | null = null;

  private constructor(
    private readonly _session: IRmanSession,
    private readonly _spool: RmanSpool,
    private readonly _readScript: (path: string) => string | null,
    loggerActor: RmanLoggerActor | null = null,
    oracleWatcher: OracleInstanceWatcherActor | null = null,
  ) {
    this._loggerActor   = loggerActor;
    this._channels = new AutomaticChannelSession(_session.channelSessions ?? new ChannelSessions({}));
    this._oracleWatcher = oracleWatcher;
    const sources = _session.completionSources?.();
    this._completer = sources === undefined ? null : new RmanCompleter(sources);
    this._loggerActor?.start();
    this._oracleWatcher?.start();
    this._wireEvents();
  }

  // ── Factories ────────────────────────────────────────────────────

  /** Test-friendly entry point: callers inject the context. */
  static fromContext(
    args: string[],
    ctx: IRmanOracleContext,
  ): { subShell: ReactiveRmanSubShell; banner: string[] } {
    const { session, banner } = RmanSession.create(args, ctx);
    return { subShell: new ReactiveRmanSubShell(session, new RmanSpool(ctx.vfs), scriptReader(ctx)), banner };
  }

  /**
   * Production entry point — wraps the active Equipment into a Linux
   * context and wires the session into the project-wide IEventBus:
   *   - every internal RmanEvent is re-published as a `rman.*` topic
   *     (via RmanBusBridge);
   *   - a RmanLoggerActor projects those topics into the shared `log`
   *     topic.
   *
   * Cross-session scoping is automatic — the sessionId is derived from
   * the device id and a wall-clock suffix.
   */
  static create(
    device: Equipment,
    args: string[],
    launch: RmanLaunch = {},
  ): { subShell: ReactiveRmanSubShell; banner: string[]; exited: boolean } {
    const client = (device as HostCapableDevice).startClientProcess?.(RMAN_PROCESS_TITLE, launch.user) ?? null;
    if (client === null) return ReactiveRmanSubShell._launch(device, args, launch);
    const launched = client.run(() => ReactiveRmanSubShell._launch(device, args, launch));
    launched.subShell._client = client;
    return launched;
  }

  private static _launch(
    device: Equipment,
    args: string[],
    launch: RmanLaunch,
  ): { subShell: ReactiveRmanSubShell; banner: string[]; exited: boolean } {
    const localId = (device as { id?: string }).id ?? 'default';
    const clientNls = clientNlsOf(launch.environment ?? (() => undefined));
    const localInstance = localInstanceNamedBy(launch.environment);
    const bequeathLogonError = localInstance.kind === 'refused' ? (): string => localInstance.error : launch.bequeathLogonError;
    const targetIdx = args.findIndex(a => a.toUpperCase() === 'TARGET');
    const clientLogonError = rmanClientLogonError(clientNls);
    const bequeathError = clientLogonError === null && targetIdx !== -1 && args[targetIdx + 1] === '/' ? bequeathLogonError?.() : undefined;
    const refusal = clientLogonError !== null
      ? { connection: rmanCommandLineConnection(args), error: clientLogonError }
      : { connection: bequeathError === undefined ? null : 'target' as const, error: bequeathError ?? '' };
    const refusedConnection = refusal.connection;
    const cible = targetIdx === -1 ? '' : (args[targetIdx + 1] ?? '');
    const identifier = targetIdx === -1 || refusedConnection !== null ? undefined : identifierOf(cible);
    const resolved = identifier
      ? LinuxRmanContext.forTarget(device, identifier, credentialsOf(cible), launch.user)
      : null;
    const targetId = resolved?.ok === true ? resolved.deviceId : oracleInstanceKey(localId, localInstance);
    const ctx = resolved?.ok === true ? resolved.ctx : LinuxRmanContext.forDevice(device, launch.user, localInstance);
    const bus = device.getBus();
    const sessionId = `${localId}-${simulationNowMs().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const builder = new RmanSessionOptionsBuilder()
      .withDbId(ctx.dbId)
      .withSharedBus(bus, sessionId)
      // Device-scoped catalog so backups survive an OracleInstanceWatcher
      // disposal (shutdown → mount) and subsequent restore calls see the
      // pieces that were already written.
      .withCatalog(DeviceCatalogRegistry.get(targetId))
      // Device-scoped config — CONFIGURE statements persist across sessions.
      .withConfig(DeviceConfigRegistry.get(targetId))
      .withClientNls(clientNls)
      .withBequeathLogonError(bequeathLogonError);
    const retargetable = new RetargetableRmanContext(device, ctx, undefined, launch.user, clientCharacterSetIn(clientNls));
    const session = new RmanSession(builder.build(), retargetable);
    const banner  = session.getBanner();
    if (refusedConnection !== null) banner.push(...rmanCommandLineLogonFailure(refusedConnection, refusal.error));
    if (targetIdx !== -1 && refusedConnection === null) {
      if (resolved?.ok === false) {
        banner.push(...RMAN_ERROR_STACK_HEADER);
        banner.push(rmanMessage(RMAN_ERRORS.RMAN_04006, resolved.error));
        banner.push('');
      } else {
        banner.push(session.launchTarget(args[targetIdx + 1] ?? '/'));
        banner.push('');
      }
    }
    const catalogIdx = args.findIndex(a => a.toUpperCase() === 'CATALOG');
    let catalogRefused = false;
    if (catalogIdx !== -1 && refusedConnection === null) {
      const connected = session.processLine(`CONNECT CATALOG ${args[catalogIdx + 1] ?? ''}`);
      catalogRefused = connected.ok === false;
      if (connected.ok === false) banner.push(...RMAN_ERROR_STACK_HEADER, RMAN_ERRORS.RMAN_00554, ...errorLines(connected.error));
      else banner.splice(Math.max(0, banner.length - (targetIdx === -1 ? 0 : 1)), 0, ...connected.value, ...(targetIdx === -1 ? [''] : []));
    }
    const auxiliaryIdx = args.findIndex(a => a.toUpperCase() === 'AUXILIARY');
    if (auxiliaryIdx !== -1 && refusedConnection === null) {
      const connected = session.processLine(`CONNECT AUXILIARY ${args[auxiliaryIdx + 1] ?? '/'}`);
      if (connected.ok === false) banner.push(...RMAN_ERROR_STACK_HEADER, ...connected.error.message.split('\n'), '');
      else banner.splice(Math.max(0, banner.length - 1), 0, ...connected.value);
    }

    const loggerActor   = new RmanLoggerActor(bus, sessionId);
    const deviceId      = (device as { id?: string }).id ?? '';
    const oracleWatcher = deviceId && localInstance.kind !== 'idle' ? new OracleInstanceWatcherActor(bus, deviceId, session) : null;
    const subShell = new ReactiveRmanSubShell(session, new RmanSpool(ctx.vfs), scriptReader(ctx), loggerActor, oracleWatcher);
    if (targetIdx !== -1 && refusedConnection === null && rmanUsesNoCatalog(args)) {
      banner.splice(Math.max(0, banner.length - 1), 0, RMAN_REPOSITORY_NOTICE);
      subShell.announceRepository();
    }
    const exited = refusedConnection !== null || catalogRefused;
    if (rmanNumbersMessages(args)) {
      subShell._numbersMessages = true;
      return { subShell, banner: withMessageNumbers(banner), exited };
    }
    return { subShell, banner, exited };
  }

  // ── ISubShell ────────────────────────────────────────────────────

  get echoesCommands(): boolean { return this._session.echoesCommands?.() ?? true; }

  getPrompt(): string {
    if (this._pendingDeletion !== null) return this._pendingDeletion.prompt ?? RMAN_DELETE_CONFIRMATION_PROMPT;
    const line = this.continuing() ? (this._session.continuing?.() === true ? this._blockLine : this._reader.nextLine) : 1;
    return line > 1 ? `${line}> ` : 'RMAN> ';
  }

  continuing(): boolean {
    return this._pendingDeletion === null && (this._reader.pending || this._session.continuing?.() === true);
  }

  get awaitsConfirmation(): boolean { return this._pendingDeletion !== null; }

  endOfInput(): string[] | null {
    if (!this.continuing() || (this._session.continuing?.() !== true && this._reader.pendingText() === '')) return null;
    const list = this._session.continuing?.() === true ? expectedAfter('', 'block') : expectedAfter(this._reader.pendingText(), 'prompt');
    this._reader.clear();
    return this._endOfInputAfter(list);
  }

  private _endOfInputAfter(expected: string): string[] {
    return this._formatRmanError(rmanStack(RMAN_ERRORS.RMAN_00558, rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, 'exit', expected), RMAN_ERRORS.RMAN_01007_END_OF_INPUT));
  }

  private _completionContext(line: string): { readonly text: string; readonly shift: number } {
    if (!this._reader.pending) return { text: line, shift: 0 };
    const prefix = `${this._reader.pendingText()} `;
    return { text: prefix + line, shift: prefix.length };
  }

  getCompletions(line: string): string[] {
    return this._completer?.complete(this._completionContext(line).text).candidates ?? [];
  }

  getCompletionItems(line: string, cursor: number = line.length): readonly CompletionItem[] {
    return this._completer?.items(this._completionContext(beforeCaret(line, cursor)).text).items ?? [];
  }

  completionStart(line: string, cursor: number = line.length): number | null {
    const context = this._completionContext(beforeCaret(line, cursor));
    const start = this._completer?.complete(context.text).start ?? null;
    return start === null ? null : Math.max(0, start - context.shift);
  }

  completionEnd(line: string, cursor: number = line.length): number {
    return wordEndAt(line, cursor);
  }

  completionStyle(): 'readline' {
    return 'readline';
  }

  handleKey(e: KeyEvent): boolean {
    if (e.key === 'd' && e.ctrlKey) { this._shouldExit = true; return true; }
    if (e.key === 'c' && e.ctrlKey) return true;
    return false;
  }

  announceRepository(): void {
    this._repositoryNoticePrinted = true;
  }

  readFailureOf(lines: readonly string[]): ReadFailure | null {
    const reader = this._newReader();
    let inBlock = false;
    for (const [index, line] of lines.entries()) {
      if (inBlock || (!reader.pending && opensABlock(line))) {
        inBlock = closingBraceAt(line) < 0;
        continue;
      }
      for (const unit of reader.read(line)) {
        const text = unit.kind === 'line' ? unit.text : unit.statement.text;
        const output = this._parseFailureOf(text);
        if (output === null) continue;
        const column = columnNamedIn(output);
        if (column === null || unit.kind === 'line') return { line: index + 1, column, output };
        const position = positionInStatement(unit.statement, column);
        const lastLine = unit.statement.pieces[unit.statement.pieces.length - 1].line;
        return { line: index + 1 - lastLine + position.line, column: position.column, output };
      }
    }
    const pending = inBlock ? '' : reader.pendingText();
    return pending === '' ? null : { line: lines.length + 1, column: null, output: this._endOfInputAfter(expectedAfter(pending, 'prompt')) };
  }

  recordRefusedFile(lines: readonly string[], output: readonly string[]): void {
    this.recordCommandFile(lines, false);
    this._session.recordPrinted?.(output);
  }

  recordEndOfFile(blanks: number): void {
    this._closingBlanks = blanks;
  }

  private _parseFailureOf(text: string): string[] | null {
    if (this._spool.isCommand(text.trim()) || INCLUDE_COMMAND.test(text.trim()) || isPlsqlBlock(text)) return null;
    const error = this._session.parseError?.(text) ?? null;
    return error === null ? null : this._formatRmanError(error);
  }

  recordCommandFile(lines: readonly string[], readToTheEnd: boolean): void {
    this._readsCommandFile = true;
    this._session.recordCommandFile?.(lines, readToTheEnd);
  }

  processLine(line: string): StatementLineResult {
    return this._client === null ? this._processTypedLine(line) : this._client.run(() => this._processTypedLine(line));
  }

  private _processTypedLine(line: string): StatementLineResult {
    const answering = this._pendingDeletion !== null;
    this._echoing = this.echoesCommands || this._includeDepth > 0;
    this._includeJustClosed = false;
    const connected = this._isConnected();
    const recorded = !this._readsCommandFile && connected;
    if (recorded && !answering) this._typed.push(line);
    if (LEAVING_COMMAND.test(line.trim()) && this._typed.length === 1) {
      this._recordTyped(line.trimEnd().endsWith(';') ? '' : '\n');
    }
    const processed = this._processLine(line);
    const result = { ...processed, output: this._resyncAnnounced(processed.output).map(writtenName) };
    if (!connected && !this._readsCommandFile && this._isConnected()) this._session.recordPrompt?.(1);
    if (recorded && !this.continuing() && this._pendingDeletion === null && !result.exit) {
      this._recordTyped();
      const misread = result.output.some(entry => rmanErrorCode(entry) === 558);
      if (!this._includeJustClosed) this._session.recordPrompt?.(this._includeDepth > 0 ? 1 : echoGap(misread || endsWithItsLine(line), false, this.echoesCommands));
    }
    return this._numbersMessages ? { ...result, output: withMessageNumbers(result.output) } : result;
  }

  private _resyncAnnounced(output: string[]): string[] {
    const notice = this._session.takeResyncNotice?.() ?? [];
    if (notice.length === 0) return output;
    const at = output.findIndex(line => ANNOUNCED_JOB.test(line)) + 1;
    return [...output.slice(0, at), ...notice, ...output.slice(at)];
  }

  private _processLine(line: string): StatementLineResult {
    if (this._pendingDeletion !== null) return this._answerDeletion(line);
    if (this._session.continuing?.() === true) {
      const inside = this._runStatement(line);
      this._blockLine += 1;
      return { ...inside, prompt: this.getPrompt() };
    }
    const units = this._reader.read(line);
    const output: string[] = [];
    const statements: string[][] | undefined = units[0]?.kind === 'statement' ? [] : undefined;
    let hostShell: SubShellResult['hostShell'];
    const ends = this._typed.length === 1 && units.length > 1 ? statementEnds(line) : [];
    if (this._echoing && ends[0] !== undefined) this._typed[0] = line.slice(0, ends[0]);
    for (const [index, unit] of units.entries()) {
      if (index > 0 && !this._readsCommandFile) {
        this._session.recordTyped?.(this._echoing && ends[index - 1] !== undefined ? line.slice(ends[index - 1], ends[index] ?? line.length) : null);
      }
      const result = unit.kind === 'line' ? this._runStatement(unit.text) : this._runReadStatement(unit.statement);
      if (output.length > 0 && output.at(-1) !== '' && result.output.length > 0 && unit.kind === 'statement' && isSqlStatement(unit.statement.text)) output.push('');
      output.push(...result.output);
      statements?.push(result.output);
      hostShell = result.hostShell ?? hostShell;
      if (result.exit) {
        this._reader.clear();
        return { output, statements, exit: true, prompt: this.getPrompt(), ...(hostShell ? { hostShell } : {}) };
      }
      if (this._pendingDeletion !== null || result.output.includes(RMAN_ERRORS.RMAN_00571)) {
        this._reader.clear();
        break;
      }
    }
    if (this._session.continuing?.() === true) this._blockLine = 2;
    return { output, statements, verbatim: units.length > 0 && units.every(unit => unit.kind === 'statement' && isSqlStatement(unit.statement.text)), exit: false, prompt: this.getPrompt(), ...(hostShell ? { hostShell } : {}) };
  }

  private _runReadStatement(statement: ReadStatement): SubShellResult {
    const result = this._runStatement(statement.text);
    const single = statement.pieces.length === 1 && statement.pieces[0].line === 1 && statement.pieces[0].column === 1 && !/^\s/.test(statement.text);
    if (single) return result;
    const output = result.output.map(entry => {
      const column = columnNamedIn([entry]);
      if (column === null) return entry;
      const position = positionInStatement(statement, column);
      return rmanMessage(RMAN_ERRORS.RMAN_01007_AT, position.line, position.column);
    });
    return { ...result, output };
  }

  private _needsRepository(statement: string): boolean {
    if (REPOSITORY_COMMAND.test(statement) || isDescribe(statement)) return true;
    return this._session.isTargetConnected?.() === true && isSqlStatement(statement);
  }

  private _runStatement(line: string): SubShellResult {
    const trimmed = line.trim();
    if (!trimmed && this._session.continuing?.() !== true) return { output: [], exit: false, prompt: this.getPrompt() };

    // Drain stale buffer
    this._outputBuffer.length = 0;
    this._blankAfterChannel = false;

    const include = INCLUDE_COMMAND.exec(trimmed);
    const includedText = include === null ? null : this._readScript(include[1]);
    if (includedText !== null) {
      this._typed.length = 0;
      this.includeOpened(trimmed);
      const transcript: string[] = [];
      Array.from(scriptTranscript(this, fileLines(includedText), transcript, { asInclude: true, closing: false, readScript: this._readScript }));
      return { output: transcript, exit: false, prompt: this.getPrompt() };
    }

    if (this._spool.isCommand(trimmed)) {
      const failure = this._spool.apply(trimmed);
      return { output: failure === null ? [] : [failure], exit: false, prompt: this.getPrompt() };
    }

    if (MAINTENANCE_ALLOCATION_COMMAND.test(trimmed)) this._automaticChannelsAnnounced.clear();
    this._maintenanceCommandRunning = this._channels.usesMaintenanceChannel(trimmed.toUpperCase());
    if (CHANNEL_CONFIGURATION_COMMAND.test(trimmed)) this._automaticChannelsAnnounced.clear();
    if (/^(SHUTDOWN|STARTUP)\b/i.test(trimmed)) {
      this._automaticChannelsAnnounced.clear();
    }
    if (MOUNT_COMMAND.test(trimmed.toUpperCase())) this._automaticChannelsAnnounced.clear();

    if (LEAVING_COMMAND.test(trimmed) && this._session.continuing?.() !== true) this._recordClosing(2);
    const preview = this._session.deletionPreview?.(trimmed);
    if (preview?.ok === true && preview.value !== null) {
      this._pendingDeletion = preview.value;
      const announces = !this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog;
      if (announces) this._repositoryNoticePrinted = true;
      const shown = this._channels.apply(trimmed.toUpperCase(), this._session.automaticChannelCount?.() ?? 1, [...(announces ? [RMAN_REPOSITORY_NOTICE] : []), ...preview.value.listing, ...this._outputBuffer]);
      this._outputBuffer.length = 0;
      this._printed(shown);
      return { output: shown, exit: false, prompt: this.getPrompt() };
    }

    const inBlock = this._session.blockStatements?.() ?? oneLineBlockStatements(trimmed);
    const connected = this._isConnected();
    const result = this._session.processLine(line);
    const running = (inBlock?.length === 1 ? inBlock[0] : trimmed).toUpperCase();
    const readsRepository = [trimmed, ...(inBlock ?? [])].some(statement => this._needsRepository(statement));

    if (result.ok === false) {
      const parseFailure = result.error.code === 'RMAN_01009' || result.error.code === 'RMAN_00558' || rmanErrorCode(result.error.message.split('\n')[0]) === 558;
      const failureNotice = !parseFailure && !this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog && readsRepository;
      if (failureNotice) this._repositoryNoticePrinted = true;
      const announced = this._noticeAhead(result.error.preamble ?? []);
      const preamble = [
        ...(announced.length > 0 ? this._channels.apply(running, this._session.automaticChannelCount?.() ?? 1, announced) : []),
        ...([RMAN_ERRORS.RMAN_06471, ORACLE_ERRORS.ORA_27211].some(cause => result.error.message.includes(cause)) ? this._channels.abandoned() : []),
      ];
      const named = (line: string): string => (this._channels.isOpen && line.startsWith(CATALOG_DEFAULT_CHANNEL) ? CATALOG_OPEN_CHANNEL + line.slice(CATALOG_DEFAULT_CHANNEL.length) : line);
      const settingReads = this._firstReadBySetting(preamble);
      const failed = [...repositoryNoticeInPlace([...(failureNotice ? [RMAN_REPOSITORY_NOTICE] : []), ...preamble, ...(settingReads ? [RMAN_REPOSITORY_NOTICE] : [])]), ...this._formatRmanError(result.error)].map(named);
      this._printed(failed);
      return {
        output: failed,
        exit: false,
        prompt: this.getPrompt(),
      };
    }

    result.value.forEach(line => this._session.channelSessions?.observe(line));
    const upper = trimmed.toUpperCase();
    const statement = upper.replace(/\s*;+\s*$/, '');
    const exitNow = this._shouldExit || statement === 'EXIT' || statement === 'QUIT';

    const printsNotice = !this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog
      && readsRepository && result.value.length > 0;
    if (printsNotice) this._repositoryNoticePrinted = true;
    const settingReads = this._firstReadBySetting(result.value);
    const rereads = !connected && this._isConnected() && this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog;
    const reported = rereads || settingReads ? [...result.value, RMAN_REPOSITORY_NOTICE] : result.value;
    const output = this._channels.apply(running, this._session.automaticChannelCount?.() ?? 1, repositoryNoticeInPlace(this._noticeAhead([...(printsNotice ? [RMAN_REPOSITORY_NOTICE] : []), ...reported, ...this._outputBuffer])));
    this._outputBuffer.length = 0;
    this._pendingDeletion = this._session.takeSuspendedDeletion?.() ?? null;
    this._printed(output);
    const hostShell = this._hostShellRequested;
    this._hostShellRequested = false;
    return { output, exit: exitNow, prompt: this.getPrompt(), ...(hostShell ? { hostShell } : {}) };
  }

  private _answerDeletion(answer: string): SubShellResult {
    const pending = this._pendingDeletion!;
    if (answer === '') return { output: [], exit: false, prompt: this.getPrompt() };
    const declined = /^(?:no|n)$/i.test(answer);
    if (!declined && !/^(?:yes|y)$/i.test(answer)) {
      return { output: [rmanMessage(RMAN_INVALID_RESPONSE, answer)], exit: false, prompt: this.getPrompt() };
    }
    this._pendingDeletion = null;
    this._outputBuffer.length = 0;
    this._channelsAnnounced = pending.announcesChannels === true;
    const result = declined ? pending.declined?.() : pending.proceed();
    this._channelsAnnounced = true;
    const answered = result === undefined ? [] : result.ok === false ? [...this._outputBuffer, ...this._formatRmanError(result.error)] : [...(Array.isArray(result.value) ? result.value : []), ...this._outputBuffer];
    const lines = pending.announcesChannels === true ? this._channels.apply('REPAIR FAILURE', this._session.automaticChannelCount?.() ?? 1, answered) : answered;
    this._pendingDeletion = this._session.takeSuspendedDeletion?.() ?? null;
    this._outputBuffer.length = 0;
    this._printed(lines);
    return { output: lines, exit: false, prompt: this.getPrompt() };
  }

  private _isConnected(): boolean {
    return this._session.state === 'CONNECTED' || this._session.state === 'RUNNING_JOB';
  }

  private _recordTyped(ending = ''): void {
    const typed = this._typed.splice(0).join('\n');
    const statement = /^\s*CONNECT\b/i.test(typed) ? echoedCommand(typed, []) : typed;
    if (statement.trim() !== '') this._session.recordTyped?.(this._echoing ? `${statement}${ending}` : null);
  }

  private _recordClosing(blanks: number): void {
    if (this._closingRecorded) return;
    this._closingRecorded = true;
    for (let count = 0; count < blanks; count++) this._session.recordPrompt?.(1);
  }

  includeOpened(line: string): void {
    if (this._readsCommandFile || !this._isConnected()) return;
    this._session.recordTyped?.(this.echoesCommands || this._includeDepth > 0 ? line : null);
    this._includeDepth += 1;
  }

  includeClosed(): void {
    if (this._includeDepth === 0) return;
    this._includeDepth -= 1;
    this._session.recordPrompt?.(1);
    this._session.recordPrompt?.(this._includeDepth > 0 ? 1 : echoGap(false, false, this.echoesCommands));
    this._includeJustClosed = true;
  }

  private _printed(printed: readonly string[]): void {
    const lines = printed.map(writtenName);
    if (lines.length > 0) this._recordTyped();
    this._spool.record(lines);
    this._session.recordPrinted?.(lines);
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    if (this._client === null) this._endSession();
    else this._client.run(() => this._endSession());
    this._client?.end(0);
  }

  private _endSession(): void {
    for (const u of this._unsubs) u();
    this._oracleWatcher?.stop();
    this._loggerActor?.stop();
    this._recordClosing(this._closingBlanks ?? 3);
    this._session.dispose();
  }

  // ── Event → text ────────────────────────────────────────────────

  private _autobackupRunning = false;
  private _continuesSet = false;
  private _duplicating = false;

  private _wireEvents(): void {
    this._unsubs.push(this._session.events$.subscribe(e => this._handleEvent(e)));
  }

  private _handleEvent(e: RmanEvent): void {
    switch (e.type) {
      case 'HOST_SHELL_REQUESTED':
        this._hostShellRequested = true;
        break;
      case 'JOB_STARTED':
        this._autobackupRunning = e.operation === 'AUTOBACKUP_CONTROLFILE';
        this._duplicating = e.operation === 'DUPLICATE_DATABASE';
        this._continuesSet = e.continuesSet === true;
        this._blankAfterChannel = e.operation === 'RESTORE_DATABASE' || e.operation === 'RECOVER_DATABASE';
        if (!SILENT_OPERATIONS.has(e.operation) && e.withoutBanner !== true) {
          if (this._outputBuffer.length > 0 && this._outputBuffer[this._outputBuffer.length - 1] !== '') this._push('');
          this._push(`Starting ${this._opLabel(e.operation)} at ${formatOracleDate(this._session.wallNow?.())}`);
        }
        if (!this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog) {
          this._repositoryNoticePrinted = true;
          this._repositoryNoticeDue = true;
        }
        break;
      case 'CHANNEL_RELEASED':
        if (e.implicit !== true) break;
        if (this._outputBuffer[this._outputBuffer.length - 1] === '') this._outputBuffer.pop();
        this._push(`released channel: ${e.channelId}`);
        break;
      case 'CHANNEL_ALLOCATED':
        if (!/^ORA_/.test(e.channelId)) {
          this._automaticChannelsAnnounced.clear();
          if (!this._repositoryNoticePrinted && !this._session.usesRecoveryCatalog) {
            this._repositoryNoticePrinted = true;
            this._noticeBeforeUserChannel = true;
          }
          break;
        }
        if (this._duplicating || this._autobackupRunning || !this._channelsAnnounced || this._continuesSet || this._maintenanceCommandRunning || !/^ORA_/.test(e.channelId) || this._userChannelNames().length > 0) break;
        if (this._automaticChannelsAnnounced.has(e.channelId)) {
          this._push(`using channel ${e.channelId}`);
        } else {
          if (/^ORA_DISK_\d+$/.test(e.channelId)) this._automaticChannelsAnnounced.add(e.channelId);
          this._push(`allocated channel: ${e.channelId}`);
          this._push(`channel ${e.channelId}: SID=${e.sid} device type=${e.deviceType}`);
        }
        if (this._blankAfterChannel) this._push('');
        break;
      case 'PROGRESS_UPDATED':
        if (e.stepName === 'not_processed' && this._outputBuffer[this._outputBuffer.length - 1] === '') this._outputBuffer.pop();
        for (const line of e.message.split('\n')) this._push(line);
        if (e.stepName === IMPLICIT_CROSSCHECK_STEP) this._blankAfterChannel = e.message.startsWith('searching for all files');
        break;
      case 'BACKUP_PIECE_STARTED':
        if (!this._autobackupRunning) this._push(`channel ${e.channelId}: starting piece ${e.pieceNo} at ${formatOracleDate(this._session.wallNow?.())}`);
        break;
      case 'BACKUP_PIECE_CREATED':
        this._lastPieceWasCopy = e.copy !== undefined;
        if (this._autobackupRunning) {
          this._push(`piece handle=${e.piece.path} comment=NONE`);
          break;
        }
        if (e.copy !== undefined) {
          this._push(`output file name=${e.piece.path} tag=${e.piece.tag.label} RECID=${e.copy.recid} STAMP=${e.copy.stamp}`);
          break;
        }
        if (e.duplicates !== undefined && e.duplicates.length > 0) {
          this._push(`channel ${e.channelId}: finished piece ${e.pieceNo ?? 1} at ${formatOracleDate(this._session.wallNow?.())} with ${e.duplicates.length + 1} copies and tag ${e.piece.tag.label}`);
          for (const handle of [e.piece.path, ...e.duplicates]) this._push(`piece handle=${handle} comment=NONE`);
          break;
        }
        this._push(`channel ${e.channelId}: finished piece ${e.pieceNo ?? 1} at ${formatOracleDate(this._session.wallNow?.())}`);
        this._push(`piece handle=${e.piece.path} tag=${e.piece.tag.label} comment=NONE`);
        break;
      case 'BACKUP_SET_COMPLETE':
        if (this._autobackupRunning) break;
        this._push(`channel ${e.channelId}: ${this._lastPieceWasCopy ? 'datafile copy' : 'backup set'} complete, elapsed time: ${formatElapsed(e.elapsedMs)}`);
        if (e.throttleMs !== undefined) this._push(`channel ${e.channelId}: throttle time: ${formatElapsed(e.throttleMs).replace(/^0/, '')}`);
        break;
      case 'RESTORE_DATAFILE_STARTED':
        this._push(`channel ${e.channelId}: restoring datafile ${String(e.fileNo).padStart(5, '0')} to ${e.to}`);
        break;
      case 'RESTORE_DATAFILE_COMPLETED':
        if (e.inSet === true) break;
        this._push(`channel ORA_DISK_1: restore complete, elapsed time: ${formatElapsed(e.elapsedMs)}`);
        break;
      case 'RECOVER_STARTED':
        // Le PROGRESS_UPDATED 'start_recover' a déjà imprimé
        // "starting media recovery" — on ne le re-imprime pas.
        break;
      case 'ARCHIVELOG_APPLIED':
        this._push(
          `archived log for thread ${e.thread} with sequence ${e.sequence} ` +
          `is already on disk as file ${e.path}`,
        );
        break;
      case 'RECOVER_COMPLETED':
        this._push(`media recovery complete, elapsed time: ${formatElapsed(e.elapsedMs)}`);
        break;
      case 'VALIDATION_REPORT':
        if (e.completion !== 'none') this._push(`channel ${e.channelId ?? FIRST_AUTOMATIC_CHANNEL}: ${e.completion ?? 'validation'} complete, elapsed time: ${formatElapsed(e.elapsedMs)}`);
        if (e.completion !== 'none' && e.throttleMs !== undefined) this._push(`channel ${e.channelId ?? FIRST_AUTOMATIC_CHANNEL}: throttle time: ${formatElapsed(e.throttleMs).replace(/^0/, '')}`);
        if (e.files.length > 0 && e.listing === 'archived logs') {
          this._push('List of Archived Logs');
          this._push('=====================');
          this._push('Thrd Seq     Status Blocks Failing Blocks Examined Name');
          this._push('---- ------- ------ -------------- --------------- ---------------');
          for (const f of e.files) {
            this._push(`${[padToWidth(String(f.thread ?? 1), 4), padToWidth(String(f.fileNo), 7), padToWidth(f.status, 6), padToWidth(String(f.markedCorrupt), 14), padToWidth(String(f.blocksExamined), 15)].join(' ')} ${f.path}`);
          }
        } else if (e.files.length > 0) {
          this._push(e.listing === 'copies' ? 'List of Datafile Copies' : 'List of Datafiles');
          this._push(e.listing === 'copies' ? '=======================' : '=================');
          for (const f of e.files) {
            this._push('File Status Marked Corrupt Empty Blocks Blocks Examined High SCN');
            this._push('---- ------ -------------- ------------ --------------- ----------');
            this._push([
              padToWidth(String(f.fileNo), 4),
              padToWidth(f.status, 6),
              padToWidth(String(f.markedCorrupt), 14),
              padToWidth(String(f.emptyBlocks), 12),
              padToWidth(String(f.blocksExamined), 15),
              padToWidth(String(f.highScn), 10),
            ].join(' '));
            this._push(`  File Name: ${f.path}`);
            this._push('  Block Type Blocks Failing Blocks Processed');
            this._push('  ---------- -------------- ----------------');
            const dataBlocks = f.dataBlocks ?? 0;
            const indexBlocks = f.indexBlocks ?? 0;
            this._push(`  ${padToWidth('Data', 10)} ${padToWidth('0', 14)} ${padToWidth(String(dataBlocks), 16)}`);
            this._push(`  ${padToWidth('Index', 10)} ${padToWidth('0', 14)} ${padToWidth(String(indexBlocks), 16)}`);
            this._push(`  ${padToWidth('Other', 10)} ${padToWidth(String(f.failingBlocks ?? f.markedCorrupt), 14)} ${padToWidth(String(Math.max(0, f.blocksExamined - f.emptyBlocks - dataBlocks - indexBlocks)), 16)}`);
            this._push('');
          }
        }
        break;
      case 'BLOCK_RESTORED':
        if (e.fromCopy === true) {
          this._push(`channel ORA_DISK_1: restoring block(s) from datafile copy ${e.from}`);
          break;
        }
        this._push(`restoring blocks of datafile ${String(e.fileNo).padStart(5, '0')}`);
        this._push(`channel ORA_DISK_1: reading from backup piece ${e.from}`);
        if (e.tag !== undefined) this._push(`channel ORA_DISK_1: piece handle=${e.from} tag=${e.tag}`);
        this._push(`channel ORA_DISK_1: restored block(s) from backup piece 1`);
        break;
      case 'BACKUP_PIECE_DELETED':
        if (e.copyKind !== undefined) {
          this._push(`${e.uncataloged === true ? 'uncataloged' : 'deleted'} ${e.copyKind}`);
          this._push(`${e.copyKind} file name=${e.path} RECID=${e.bpKey} STAMP=${e.stamp}`);
          break;
        }
        this._push(e.uncataloged === true ? 'uncataloged backup piece' : 'deleted backup piece');
        this._push(`backup piece handle=${e.path} RECID=${e.bpKey} STAMP=${e.stamp}`);
        break;
      case 'DELETE_LISTING':
        for (const line of backupPieceListing(e.pieces)) this._push(line);
        break;
      case 'DELETE_DONE':
        if (e.deleted > 0) this._push(e.kind === 'UNCATALOG' ? `Uncataloged ${e.deleted} objects` : `Deleted ${e.deleted} ${e.kind === 'EXPIRED' ? 'EXPIRED ' : ''}objects`);
        else if (e.emptyMessage) this._push(e.emptyMessage);
        if (e.moreToCome === true) this._push('');
        break;
      case 'CROSSCHECK_PIECE':
        if (e.kind === 'archived log') {
          this._push(e.status === 'AVAILABLE' ? 'validation succeeded for archived log' : 'validation failed for archived log');
          this._push(`archived log file name=${e.path ?? ''} ${e.recid === undefined ? `thread=${e.thread ?? 1} sequence=${e.sequence ?? 0}` : `RECID=${e.recid} STAMP=${e.stamp ?? 0}`}`);
        } else if (e.kind === 'datafile copy' || e.kind === 'control file copy') {
          this._push(e.status === 'AVAILABLE' ? `validation succeeded for ${e.kind}` : `validation failed for ${e.kind}`);
          this._push(`${e.kind} file name=${e.path ?? ''} RECID=${e.recid ?? 0} STAMP=${e.stamp ?? 0}`);
        } else {
          this._push(`crosschecked backup piece: found to be '${e.status}'`);
          if (e.path !== undefined) this._push(`backup piece handle=${e.path} RECID=${e.recid ?? 0} STAMP=${e.stamp ?? 0}`);
        }
        break;
      case 'CROSSCHECK_DONE':
        this._push(`Crosschecked ${e.available + e.expired} objects`);
        this._push('');
        break;
      case 'JOB_COMPLETED':
        if (e.withoutBanner === true) break;
        if (!SILENT_OPERATIONS.has(e.operation)) this._push(`Finished ${this._opLabel(e.operation)} at ${formatOracleDate(this._session.wallNow?.())}`);
        this._push('');
        break;
      case 'JOB_FAILED':
        if (SILENT_OPERATIONS.has(e.operation) || TARGET_LOOKUP_FAILURE.test(rmanErrorMessage(e.error))) {
          if (this._blankAfterChannel && this._outputBuffer[this._outputBuffer.length - 1] === '') this._outputBuffer.pop();
        } else if (this._outputBuffer[this._outputBuffer.length - 1] !== '' && !writesPieces(e.operation) && !this._duplicating) this._push('');
        for (const name of this._userChannelNames()) this._push(`released channel: ${name}`);
        for (const header of RMAN_ERROR_STACK_HEADER) this._push(header);
        if (e.scriptName !== undefined) this._push(rmanMessage(RMAN_ERRORS.RMAN_03015, e.scriptName));
        const firstLine = rmanErrorMessage(e.error).split('\n')[0];
        const channelLevel = writesPieces(e.operation) && firstLine.startsWith('ORA-') && oracleErrorCode(firstLine) !== DEVICE_ALLOCATION_ERROR;
        this._push(channelLevel
          ? rmanMessage(RMAN_ERRORS.RMAN_03009_BACKUP_CHANNEL, this._opLabel(e.operation), e.channelId ?? FIRST_AUTOMATIC_CHANNEL, formatFailureTime(e.failedAtMs === undefined ? this._session.wallNow?.() : this._session.wallNow?.(e.failedAtMs)))
          : rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, e.failedCommand ?? this._opLabel(e.operation), formatFailureTime(this._session.wallNow?.())));
        for (const line of this._stackLines(e.error)) this._push(line);
        break;
      // CONNECTED, SESSION_STATE_CHANGED, CATALOG_UPDATED, etc.
      // are internal — no terminal output.
    }
  }

  /** Map an internal RmanOperation onto the Oracle-canonical verb that
   *  Oracle's "Starting X at <date>" / "Finished X at <date>" lines use. */
  private _opLabel(op: string): string {
    switch (op) {
      case 'BACKUP_DATABASE':
      case 'BACKUP_ARCHIVELOG':
      case 'BACKUP_TABLESPACE':    return 'backup';
      case 'AUTOBACKUP_CONTROLFILE': return 'Control File and SPFILE Autobackup';
      case 'RESTORE_DATABASE':
      case 'RESTORE_ARCHIVELOG':   return 'restore';
      case 'VALIDATE':             return 'validate';
      case 'BLOCK_RECOVER':        return 'recover';
      case 'RECOVER_COPY':         return 'recover';
      case 'RECOVER_DATABASE':     return 'recover';
      case 'FLASHBACK_DATABASE':   return 'flashback';
      case 'DUPLICATE_DATABASE':   return 'Duplicate Db';
      case 'CROSSCHECK':           return 'crosscheck';
      case 'DELETE_EXPIRED':
      case 'DELETE_OBSOLETE':      return 'delete';
      default:                     return op.toLowerCase().replace(/_/g, ' ');
    }
  }
  private _repositoryNoticePrinted = false;
  private _repositoryNoticeDue = false;
  private _noticeBeforeUserChannel = false;
  private _numbersMessages = false;
  private _lastPieceWasCopy = false;
  private _blankAfterChannel = false;
  private _channelsAnnounced = true;
  private _maintenanceCommandRunning = false;
  private readonly _automaticChannelsAnnounced = new Set<string>();
  private readonly _channels: AutomaticChannelSession;
  private _firstReadBySetting(lines: readonly string[]): boolean {
    if (this._repositoryNoticePrinted || this._session.usesRecoveryCatalog || !readsRepositoryWhileSetting(lines)) return false;
    this._repositoryNoticePrinted = true;
    return true;
  }

  private _noticeAhead(lines: readonly string[]): string[] {
    if (!this._noticeBeforeUserChannel) {
      const restoring = this._repositoryNoticePrinted || this._session.usesRecoveryCatalog ? -1 : lines.findIndex((line, index) => line.startsWith('Starting restore at ') && /^(?:allocated|using) channel/.test(lines[index + 1] ?? ''));
      if (restoring < 0) return [...lines];
      this._repositoryNoticePrinted = true;
      return [...lines.slice(0, restoring + 1), RMAN_REPOSITORY_NOTICE, ...lines.slice(restoring + 1)];
    }
    this._noticeBeforeUserChannel = false;
    const at = lines.findIndex(line => USER_CHANNEL_ALLOCATED.test(line));
    return at < 0 ? [RMAN_REPOSITORY_NOTICE, ...lines] : [...lines.slice(0, at), RMAN_REPOSITORY_NOTICE, ...lines.slice(at)];
  }
  private _push(line: string): void {
    this._session.channelSessions?.observe(line);
    if (this._repositoryNoticeDue && line !== RMAN_CURRENT_LOG_ARCHIVED && !line.startsWith('Starting implicit crosscheck')) {
      this._repositoryNoticeDue = false;
      this._push(RMAN_REPOSITORY_NOTICE);
    }
    const [alias] = this._userChannelNames();
    this._outputBuffer.push(alias === undefined ? line : line.replaceAll(FIRST_AUTOMATIC_CHANNEL, alias));
  }

  private _userChannelNames(): ReadonlyArray<string> {
    return this._session.userChannelNames?.() ?? [];
  }

  private _formatRmanError(e: RmanError): string[] {
    const banner = [...RMAN_ERROR_STACK_HEADER];
    // Match the canonical "RMAN-NNNNN: <message>" rendering for every
    // typed error. Parse errors get the classic 03002/01007 trailer the
    // real RMAN client emits for syntax failures.
    if (e.code === 'RMAN_01009' || e.code === 'RMAN_00558') {
      banner.push(RMAN_ERRORS.RMAN_00558);
      banner.push(rmanMessage(RMAN_ERRORS.RMAN_01009, e.message));
      banner.push(RMAN_ERRORS.RMAN_01007);
      return banner;
    }
    banner.push(...this._stackLines(e));
    return banner;
  }

  private _stackLines(e: RmanError): string[] {
    const lines = rmanErrorMessage(e).split('\n');
    return this._session.usesRecoveryCatalog ? lines.map(line => (REPOSITORY_LOOKUP_ERROR.test(line) ? rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, line) : line)) : lines;
  }
}
