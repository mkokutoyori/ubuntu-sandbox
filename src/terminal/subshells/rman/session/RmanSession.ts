/**
 * RmanSession — Reactive Facade + state machine.
 *
 * Wires together the bus, the channel pool, the catalog, the job
 * engine, and the command dispatcher. Owns the session's state.
 * Forwards channel + catalog streams onto the central bus so external
 * subscribers see a single stream.
 *
 * State machine:
 *   IDLE ──connect()──▶ CONNECTING ──▶ CONNECTED
 *   CONNECTED ──JOB_STARTED──▶ RUNNING_JOB ──JOB_COMPLETED/FAILED──▶ CONNECTED
 *   any ──dispose()/EXIT──▶ DISCONNECTED
 */

import { ChannelSessions } from '../core/channelSessions';
import { FailureSessionState } from '../commands/FailureCommands';
import { ORACLE_HOME_VERSION_LINE, ORACLE_TOOLS_COPYRIGHT_LINE, RMAN_RELEASE_LINE } from '@/database/oracle/commands/OracleRelease';
import type { DeletionPreview } from '../commands/DeleteCommand';
import { classifyRmanCommand, isRmanParseRefusal, matchedNothing } from '../audit/RmanAuditClassifier';
import { simulationNowMs } from '@/network/core/SystemClock';

import { RmanEventBus } from '../reactive/RmanEventBus';
import { createAggregations, type ReactiveAggregations, type SessionMetrics } from '../reactive/aggregations';
import { ReactiveChannelPool } from '../channel/ReactiveChannelPool';
import { channelsInForce } from '../core/channelAllocation';
import { DEFAULT_NUMBER_WIDTH } from '../core/queryReport';
import { isPlsqlBlock, isSqlStatement } from '../core/sqlStatement';
import { commentStart } from '../core/statementReader';
import { BlockBody, closingBraceAt, withoutBlockOpening } from '../core/blockBody';
import { RmanBusBridge } from '../RmanBusBridge';
import { InMemoryRmanCatalog } from '../catalog/InMemoryRmanCatalog';
import { RecoveryCatalog } from '../catalog/recovery/RecoveryCatalog';
import { CatalogedRepository } from '../catalog/recovery/CatalogedRepository';
import { FULL_RESYNC_LINES, errorLines } from '../commands/RecoveryCatalogCommands';
import { RmanJobEngine } from '../job/RmanJobEngine';
import { RmanCommandDispatcher } from '../commands/RmanCommandDispatcher';
import { ok, err, type Result } from '../core/Result';
import { formatBannerTime, formatFailureTime, rmanNowMs, rmanWall } from '../core/pureUtils';
import type { RmanError } from '../core/RmanError';
import type { IRmanSession } from './IRmanSession';
import type { RmanSessionOptions, RmanSessionState } from './types';
import type { DatafileInfo, IRmanOracleContext, RmanCredentials } from '../integration/IRmanOracleContext';
import type { RmanObservable } from '../reactive/RmanSubject';
import type { RmanEvent } from '../core/types';
import { RmanSessionOptionsBuilder } from './RmanSessionOptionsBuilder';
import { RmanJobJournal } from './RmanJobJournal';
import { RmanConfig } from './RmanConfig';
import type { CatalogSnapshot } from '../catalog/types';
import type { RmanJob } from '../job/types';
import type { RmanCompletionSources } from '../completion/RmanCompleter';
import { connectedToAuxiliary, connectedToTarget, RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanFailure, rmanBareMessage, rmanMessage, rmanStack } from '../core/RmanMessages';
import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { rmanClientLogonError, rmanSessionLogonFailure, type RmanConnection } from '../RmanClientNls';
import { MaintenanceChannels, isMaintenanceAllocation } from '../core/maintenanceChannels';
import { databaseNotCatalogedError, notConnectedToTargetError } from '../core/notConnected';
import { allocateChannelOutsideRunError, switchDatafileOutsideBlockError, firstRefusedStatement, incompleteStatementError, maintenanceChannelIncompleteError, releaseChannelNameError, runBodySyntaxError, scriptBodySyntaxError, scriptStatementError, statementGateError, strayWordStatementError, topLevelSyntaxError } from '../core/storedScriptSyntax';

const NO_IDENTIFIER = ORACLE_ERRORS.ORA_12154;

/**
 * `CONNECT <role> user/pass@id` porte ses identifiants AVANT le `@`, que
 * le role soit TARGET, CATALOG ou AUXILIARY. Ils n'etaient lus par
 * personne : le processus serveur d'en face les exige pour ouvrir la
 * session, et sans eux un mot de passe faux valait un mot de passe
 * juste. Une seule lecture pour les trois portes.
 */
const OS_AUTHENTICATED_TARGET = /^CONNECT\s+TARGET(?:\s+\/)?$/i;

export function credentialsOf(ligne: string, asSysdba = true): RmanCredentials | undefined {
  const jeton = ligne.split(/\s+/).find((mot) => mot.includes('@'));
  const avant = jeton?.split('@')[0];
  if (!avant) return undefined;
  const barre = avant.indexOf('/');
  if (barre < 0) return { username: avant, password: '', asSysdba };
  return {
    username: avant.slice(0, barre), password: avant.slice(barre + 1), asSysdba,
  };
}

function doubleDashAt(line: string): number {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote !== null) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '-' && line[i + 1] === '-') {
      return i;
    }
  }
  return -1;
}

function punctuationStack(): string[] {
  return [
    RMAN_ERRORS.RMAN_00558, RMAN_ERRORS.RMAN_01006, rmanMessage(RMAN_ERRORS.RMAN_02001, '-'),
  ];
}

function withoutComment(line: string): string {
  return line.slice(0, commentStart(line, null));
}

const SESSION_HANDLED_STATEMENT = /^(?:EXIT|QUIT|CONNECT\s+(?:TARGET|CATALOG|AUXILIARY)\b|RELEASE\s+CHANNEL\b|SET\s+(?:UNTIL|NEWNAME|MAXCORRUPT|BACKUP\s+COPIES|ARCHIVELOG\s+DESTINATION)\b)/;

const CATALOG_STATEMENT = /^(?:(?:CREATE|DROP|UPGRADE)\s+CATALOG\b|CREATE\s+VIRTUAL\b|GRANT\b|REVOKE\b|UNREGISTER\b|SET\s+DBID\b|LIST\s+(?:DB_UNIQUE_NAME|INCARNATION)\b|LIST\s+(?:(?:ALL|GLOBAL)\s+)?SCRIPT\b|(?:CREATE|REPLACE|PRINT|DELETE)\s+(?:GLOBAL\s+)?SCRIPT\b)/i;
const CATALOGED_REPOSITORY_STATEMENT = /^(?:LIST|REPORT)\b/i;
const REPOSITORY_STATEMENT = /^(?:BACKUP|RESTORE|RECOVER|VALIDATE|CROSSCHECK|DELETE|CHANGE|LIST(?!\s+(?:DB_UNIQUE_NAME|FAILURE)\b)|REPORT|SHOW|CONFIGURE|SWITCH|RESET\s+DATABASE|(?:CREATE|REPLACE|PRINT|EXECUTE)\s+(?:GLOBAL\s+)?SCRIPT)\b/i;
const RESOLVES_ITS_DATABASE = /^(?:LIST\s+INCARNATION\b|\w+\s+(?:(?:ALL|GLOBAL)\s+)?SCRIPT\b)/i;
const SCRIPT_HEAD = /^(?:CREATE|REPLACE)\s+(?:GLOBAL\s+)?SCRIPT\b[^{;]*$/i;
const SCRIPT_OPENING = /^(CREATE|REPLACE)\s+(?:(GLOBAL)\s+)?SCRIPT\s+(\S+?)\s*(?:COMMENT\s+('[^']*')\s*)?\{([\s\S]*)$/i;
const BACKUP_STATEMENT = /^BACKUP\b/i;
const JOB_STATEMENT = /^(?:RESTORE|RECOVER|BACKUP|VALIDATE|DUPLICATE|BLOCKRECOVER)\b/i;

const STATEMENT_WITHOUT_TARGET = /^SET\s+(?:ECHO|DBID)\b/i;

export class RmanSession implements IRmanSession {
  private readonly _bus:        RmanEventBus;
  private readonly _pool:       ReactiveChannelPool;
  private readonly _catalog:    InMemoryRmanCatalog;
  private readonly _repository: CatalogedRepository;
  private _recoveryCatalog: RecoveryCatalog | null = null;
  private _resyncNotice: readonly string[] = [];
  private _auxiliary: IRmanOracleContext | null = null;
  private _auxiliaryConnected = false;
  private readonly _engine:     RmanJobEngine;
  private readonly _dispatcher: RmanCommandDispatcher;
  private readonly _config:     RmanConfig;
  /** Lines accumulated inside an active RUN { ... } block. */
  private _block: BlockBody | null = null;
  private _suspendedDeletion: DeletionPreview | null = null;
  private readonly _failures = new FailureSessionState();
  private _blockDepth = 0;
  private _owedAutobackup: { job?: RmanJob } | undefined = undefined;
  private _scriptHead: string | null = null;
  private _scriptCapture: { verb: 'CREATE' | 'REPLACE' | 'CREATE GLOBAL' | 'REPLACE GLOBAL'; name: string; comment: string; body: BlockBody; text: string[] } | null = null;
  /** User-aliased channels held by ALLOCATE CHANNEL. */
  private readonly _userChannels = new Map<string, import('../channel/types').ChannelHandle>();
  private readonly _maintenanceChannels: MaintenanceChannels;
  readonly channelSessions: ChannelSessions;
  /** Rename map populated by SET NEWNAME FOR DATAFILE inside a RUN block. */
  private readonly _setNewname = new Map<number, string>();
  private readonly _setMaxCorrupt = new Map<number, number>();
  private readonly _setDbid: { value?: number } = {};
  private readonly _connection = { announcedNotStarted: false };
  private readonly _setBackupCopies: { value?: number } = {};
  private readonly _setAutobackupFormat: { value?: string } = {};
  private readonly _setEcho: { value: boolean } = { value: false };
  /** UNTIL TIME / UNTIL SCN binding set inside a RUN block — cleared on block close. */
  private readonly _setUntil: { untilTime?: string; untilScn?: number; untilRestorePoint?: string } = {};
  private readonly _detachedContext: IRmanOracleContext;
  private _state: RmanSessionState = 'IDLE';
  private readonly _unsubs: Array<() => void> = [];
  private _disposed = false;
  private _selfShutdown = false;

  readonly events$:        RmanObservable<RmanEvent>;
  readonly metrics$:        RmanObservable<SessionMetrics>;
  readonly activeJob$:      RmanObservable<string | null>;
  readonly activeChannels$: RmanObservable<ReadonlySet<string>>;
  private readonly _aggregations: ReactiveAggregations;
  private readonly _journal: RmanJobJournal;
  private readonly _bridge?: RmanBusBridge;
  readonly sessionId: string;

  /** True quand le catalog est externe et survit à la session — on ne le
   *  dispose pas dans `RmanSession.dispose()`. */
  private readonly _ownsCatalog: boolean;

  constructor(
    private readonly _options: RmanSessionOptions,
    private readonly _ctx:     IRmanOracleContext,
  ) {
    this._detachedContext = Object.create(_ctx, {
      dbName: { value: '' },
      getDatafiles: { value: () => this._catalogedDatafiles() },
    });
    this._bus        = new RmanEventBus();
    this.channelSessions = new ChannelSessions(_ctx);
    this._maintenanceChannels = new MaintenanceChannels(this.channelSessions);
    this._pool       = new ReactiveChannelPool(_options.channelConfigs, this.channelSessions);
    if (_options.catalog) {
      this._catalog    = _options.catalog;
      this._ownsCatalog = false;
    } else {
      this._catalog    = new InMemoryRmanCatalog();
      this._ownsCatalog = true;
    }
    this._repository = new CatalogedRepository(this._catalog, () => this._recoveryCatalog?.reading() ?? null, () => this._controlFileMounted(), () => _ctx.hostZoneName?.(), () => _ctx.dbId);
    this._ctx.nameArchivedLogs?.(logs => this._repository.keyed(logs));
    this._engine     = new RmanJobEngine(this._bus, this._pool, this._repository, _ctx,
      () => this._config.snapshot().retentionPolicy, () => this._config.snapshot().snapshotControlfile,
      () => this._recoveryCatalog !== null, () => channelsInForce(this._userChannels, this._config.snapshot()));
    this._dispatcher = new RmanCommandDispatcher();
    // External config (device-scoped) wins over a fresh-per-session one.
    this._config     = _options.config
      ?? new RmanConfig(_options.retentionPolicy, _options.autobackupCf);
    this.events$     = this._bus.events$;
    this._wireReactiveStreams();
    // Derived state — must subscribe after _wireReactiveStreams so that
    // channel/catalog forwards are already feeding events$.
    this._aggregations    = createAggregations(this.events$);
    this.metrics$         = this._aggregations.metrics$;
    this.activeJob$       = this._aggregations.activeJob$;
    this.activeChannels$  = this._aggregations.activeChannels$;

    this.sessionId = _options.sessionId ?? `rman-${simulationNowMs().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    this._journal = new RmanJobJournal(this._ctx, this.sessionId, () => this._config.snapshot().outputKeptDays);
    if (_options.sharedBus) {
      this._bridge = new RmanBusBridge(_options.sharedBus, this.sessionId, this.events$);
      this._bridge.start();
    }
  }

  get state(): RmanSessionState { return this._state; }

  wallNow(atMs?: number): Date { return rmanWall(this._ctx, atMs); }

  echoesCommands(): boolean { return this._setEcho.value; }

  userChannelNames(): ReadonlyArray<string> { return [...this._userChannels.keys()]; }

  automaticChannelCount(): number {
    const configured = this._config.snapshot().deviceParallelism;
    return configured > 1 && this._ctx.getInstanceState?.() === 'NOMOUNT' ? 1 : configured;
  }

  get usesRecoveryCatalog(): boolean { return this._recoveryCatalog !== null; }

  blockStatements(): readonly string[] | null { return this._block?.statements ?? null; }

  continuing(): boolean { return this._block !== null || this._scriptCapture !== null || this._scriptHead !== null; }

  completionSources(): RmanCompletionSources {
    const snapshot = (): CatalogSnapshot | null => {
      const listed = this._repository.listAll();
      return listed.ok ? listed.value : null;
    };
    return {
      tablespaces: () => [...new Set(this._ctx.getDatafiles().map((file) => file.tablespace))],
      datafiles: () => this._ctx.getDatafiles().map((file) => file.fileNo),
      tags: () => [...new Set((snapshot()?.sets ?? []).map((set) => set.tag.label))],
      backupSets: () => (snapshot()?.sets ?? []).map((set) => set.bsKey),
      scripts: () => {
        const stored = this._recoveryCatalog?.reading()?.scripts;
        return stored === undefined ? [] : [...stored.list('local'), ...stored.list('global')].map((script) => script.name);
      },
    };
  }

  ownsPendingShutdown(): boolean {
    const owned = this._selfShutdown;
    this._selfShutdown = false;
    return owned;
  }

  connect(_target?: string): Result<void, RmanError> {
    if (this._state === 'CONNECTED' || this._state === 'RUNNING_JOB') return ok(undefined);
    this._transition('CONNECTING');
    this._transition('CONNECTED');
    this._journal.open();
    this._bus.emit({
      type: 'CONNECTED',
      dbId: String(this._options.dbId.value),
      dbName: this._options.dbId.name,
      connectedAt: rmanNowMs(this._ctx),
    });
    return ok(undefined);
  }

  parseError(line: string): RmanError | null {
    if (line.trim() === ';') return topLevelSyntaxError(';');
    const cleaned = withoutComment(line).trim().replace(/;$/, '').trim();
    if (cleaned === '' || this._block !== null || this._scriptCapture !== null || this._scriptHead !== null || SCRIPT_HEAD.test(cleaned)) return null;
    const cleanedUpper = cleaned.toUpperCase();
    if (/^EXECUTE\b/.test(cleanedUpper)) return topLevelSyntaxError('execute');
    if (isSqlStatement(cleaned)) return null;
    const verdict = allocateChannelOutsideRunError(cleaned) ?? maintenanceChannelIncompleteError(cleaned) ?? this._statementSyntaxError(cleaned);
    if (verdict !== null) return verdict;
    const stray = releaseChannelNameError(cleaned) ?? strayWordStatementError(cleaned);
    if (stray !== null) return stray;
    if (SESSION_HANDLED_STATEMENT.test(cleanedUpper)) return null;
    return this._dispatcher.recognizes(cleaned) ? null : this._dispatcher.unrecognizedError(cleaned);
  }

  private _statementSyntaxError(cleaned: string): RmanError | null {
    return incompleteStatementError(cleaned) ?? switchDatafileOutsideBlockError(cleaned) ?? statementGateError(cleaned);
  }

  processLine(line: string): Result<string[], RmanError> {
    this._journal.statement();
    if (this._block === null && this._scriptCapture === null && isPlsqlBlock(line)) {
      return this._dispatchOnTarget(line);
    }
    const uncommented = withoutComment(line);
    const trimmed = uncommented.trim();
    if (this._scriptCapture !== null) return this._captureScriptLine(uncommented, line);
    if (this._block !== null && !trimmed) return this._blockLine(uncommented, trimmed);
    if (!trimmed) return ok([]);
    if (this._scriptHead !== null) {
      const head = this._scriptHead;
      this._scriptHead = null;
      return this.processLine(`${head} ${line.trimStart()}`);
    }
    if (SCRIPT_HEAD.test(trimmed)) {
      this._scriptHead = uncommented.trimEnd();
      return ok([]);
    }
    const scriptOpening = SCRIPT_OPENING.exec(trimmed);
    if (scriptOpening !== null && closingBraceAt(scriptOpening[5]) < 0) {
      const body = BlockBody.openedAtFirstLine(scriptStatementError);
      this._scriptCapture = {
        verb: `${scriptOpening[1]}${scriptOpening[2] === undefined ? '' : ' GLOBAL'}`.toUpperCase() as 'CREATE' | 'REPLACE' | 'CREATE GLOBAL' | 'REPLACE GLOBAL', name: scriptOpening[3], comment: scriptOpening[4] ?? '',
        body, text: [`{${line.trimEnd().slice(line.indexOf('{') + 1)}`],
      };
      const refused = scriptOpening[5].trim() === '' ? null : body.add(scriptOpening[5]);
      if (refused === null) return ok([]);
      this._scriptCapture = null;
      return err(refused);
    }

    const dashes = doubleDashAt(trimmed);
    if (dashes === 0) return err(rmanStack(...punctuationStack()));
    if (dashes > 0) {
      const head = this.processLine(trimmed.slice(0, dashes));
      if (!head.ok) return head;
      return ok([...head.value, ...RMAN_ERROR_STACK_HEADER, ...punctuationStack()]);
    }

    if (this._block !== null || /^(?:RUN(?![\w$#])\s*(?:\{|$)|\{)/i.test(trimmed)) return this._blockLine(uncommented, trimmed);
    if (trimmed === '}' || trimmed === ';') return err(topLevelSyntaxError(trimmed));

    // One-shot line — strip optional trailing semicolon.
    const cleaned = trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;
    const cleanedUpper = cleaned.toUpperCase();
    if (isSqlStatement(cleaned)) return this._dispatchOnTarget(cleaned);

    if (/^EXECUTE\b/.test(cleanedUpper)) return err(topLevelSyntaxError('execute'));

    const allocateOutside = allocateChannelOutsideRunError(cleaned);
    if (allocateOutside !== null) return err(allocateOutside);
    const maintenanceIncomplete = maintenanceChannelIncompleteError(cleaned);
    if (maintenanceIncomplete !== null) return err(maintenanceIncomplete);
    if (isMaintenanceAllocation(cleaned)) return this._maintenanceChannels.allocate(cleaned, formatFailureTime(this.wallNow?.()));
    if (cleanedUpper === 'RELEASE CHANNEL' && this._maintenanceChannels.allocated) return ok(this._maintenanceChannels.release());
    if (cleanedUpper === 'RELEASE CHANNEL' && this._userChannels.size === 0) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'release', formatFailureTime(this.wallNow?.())), RMAN_ERRORS.RMAN_06474));
    }
    const incomplete = this._statementSyntaxError(cleaned);
    if (incomplete !== null) return err(incomplete);
    const stray = releaseChannelNameError(cleaned) ?? strayWordStatementError(cleaned);
    if (stray !== null) return err(stray);
    if (/^SET\s+(?:UNTIL|NEWNAME|MAXCORRUPT|BACKUP\s+COPIES|ARCHIVELOG\s+DESTINATION)\b/.test(cleanedUpper)) return err(rmanStack(RMAN_ERRORS.RMAN_03031));

    const oneLineScript = /^(?:CREATE|REPLACE)\s+(?:GLOBAL\s+)?SCRIPT\b[^{]*\{/i.exec(cleaned);
    if (oneLineScript !== null && cleaned.endsWith('}')) {
      const bodyStart = oneLineScript[0].length;
      const refused = firstRefusedStatement(cleaned.slice(bodyStart, -1));
      if (refused !== null) return err(scriptBodySyntaxError(refused.found, 1, bodyStart + refused.index + 1));
    }

    if (cleanedUpper === 'EXIT' || cleanedUpper === 'QUIT') {
      this.dispose();
      return ok(['Recovery Manager complete.']);
    }

    if (cleanedUpper.startsWith('CONNECT TARGET')) {
      if (this._targetConnected()) return err(rmanFailure(RMAN_ERRORS.RMAN_06167));
      const refused = this._clientLogonRefusal('target') ?? this._bequeathLogonRefusal(cleaned);
      if (refused !== null) return err(refused);
      const identifier = /@(\S+)/.exec(cleaned)?.[1]?.replace(/;$/, '');
      const outcome = identifier && this._ctx.connectTarget
        ? this._ctx.connectTarget(identifier, credentialsOf(cleaned))
        : null;
      if (outcome && outcome.ok === false) {
        return err(rmanFailure(RMAN_ERRORS.RMAN_04006, outcome.error));
      }
      const name = outcome?.ok === true ? outcome.dbName : this._ctx.dbName;
      const id = outcome?.ok === true ? outcome.dbId : this._ctx.dbId.value;
      if (this._setDbid.value !== undefined && this._setDbid.value !== id && this._instanceMounted()) {
        return err(rmanFailure(rmanMessage(RMAN_ERRORS.RMAN_06189, this._setDbid.value, id)));
      }
      const r = this.connect(cleaned);
      if (!r.ok) return r as Result<string[], RmanError>;
      this._targetUser = (credentialsOf(cleaned)?.username || 'SYS').toUpperCase();
      return ok([this._announceTarget(name, id)]);
    }

    if (cleanedUpper.startsWith('CONNECT CATALOG')) {
      return this._connectCatalog(cleaned);
    }

    if (cleanedUpper.startsWith('CONNECT AUXILIARY')) {
      return this._connectAuxiliary(cleaned);
    }

    if (!this._targetConnected() && !this._answeredByCatalog(cleaned) && !STATEMENT_WITHOUT_TARGET.test(cleaned)) {
      return err(notConnectedToTargetError(cleaned, this.wallNow()));
    }

    this._selfShutdown = /^(?:SHUTDOWN|STARTUP\s+FORCE)\b/i.test(cleanedUpper);
    return this._dispatchAudited(cleaned);
  }

  private _dispatchOnTarget(statement: string): Result<string[], RmanError> {
    if (!this._targetConnected()) return err(notConnectedToTargetError(statement, this.wallNow()));
    return this._dispatchAudited(statement);
  }

  takeSuspendedDeletion(): DeletionPreview | null {
    const suspended = this._suspendedDeletion;
    this._suspendedDeletion = null;
    return suspended;
  }

  deletionPreview(line: string): Result<DeletionPreview | null, RmanError> {
    const cleaned = withoutComment(line).trim().replace(/;$/, '').trim();
    if (this._block !== null || this._scriptCapture !== null || (this._state !== 'CONNECTED' && this._state !== 'RUNNING_JOB')) return ok(null);
    if (this.parseError(line) !== null) return ok(null);
    const uncataloged = this._dispatcher.previews(cleaned) ? this._synchronizeBefore(cleaned) : null;
    if (uncataloged !== null) return ok(null);
    const preview = this._dispatcher.preview(cleaned, this._cmdCtx());
    if (preview.ok === false || preview.value === null) return preview;
    const asked = preview.value;
    this._journal.statement();
    this._journal.begin(cleaned);
    const journaled = <T>(answer: () => Result<T, RmanError>): Result<T, RmanError> => {
      const answered = answer();
      this._journal.end(answered.ok === false);
      this._synchronizeAfter(cleaned);
      return answered;
    };
    return ok({
      ...asked,
      proceed: () => journaled(asked.proceed),
      ...(asked.declined === undefined ? {} : { declined: () => journaled(asked.declined!) }),
    });
  }

  recordPrinted(lines: readonly string[]): void {
    this._journal.print(lines);
  }

  recordTyped(statement: string | null): void {
    this._journal.typed(statement);
  }

  recordPrompt(blankLines: number): void {
    this._journal.prompted(blankLines);
  }

  recordCommandFile(lines: readonly string[], readToTheEnd: boolean): void {
    this._journal.commandFile(lines, readToTheEnd);
  }

  private _announceTarget(dbName: string, dbId: string | number): string {
    const state = this._ctx.getInstanceState?.();
    this._connection.announcedNotStarted = state === 'SHUTDOWN';
    return connectedToTarget(state, dbName, dbId);
  }

  launchTarget(target: string): string {
    this.connect(target);
    const state = this._ctx.getInstanceState?.();
    const line = this._announceTarget(state === 'NOMOUNT' ? this._ctx.getSpfileParam('db_name') ?? this._ctx.dbName : this._ctx.dbName, this._ctx.dbId.value);
    this._journal.launched(line);
    return line;
  }

  private _blockLine(line: string, trimmed: string): Result<string[], RmanError> {
    const opening = this._block === null;
    const block = this._block ?? new BlockBody(runBodySyntaxError);
    const body = opening || (block.statements.length === 0 && trimmed.startsWith('{')) ? withoutBlockOpening(line) : line;
    const brace = closingBraceAt(body);
    this._block = brace < 0 ? block : null;
    if (brace < 0) {
      const refused = block.add(body);
      if (refused === null) return ok([]);
      this._block = null;
      return err(refused);
    }
    if (opening && this._state !== 'CONNECTED' && this._state !== 'RUNNING_JOB') return err(notConnectedToTargetError(trimmed, this.wallNow()));
    const unclosed = block.close(body, brace);
    return unclosed === null ? this._runBlock([...block.statements]) : err(unclosed);
  }

  private _captureScriptLine(raw: string, typed: string): Result<string[], RmanError> {
    const capture = this._scriptCapture!;
    const brace = closingBraceAt(raw);
    capture.text.push(brace < 0 ? typed : typed.slice(0, brace + 1));
    if (brace >= 0) {
      this._scriptCapture = null;
      const unclosed = capture.body.close(raw, brace);
      if (unclosed !== null) return err(unclosed);
      const statement = `${capture.verb} SCRIPT ${capture.name}${capture.comment ? ` COMMENT ${capture.comment}` : ''} ${capture.text.join('\n')}`;
      if (!this._targetConnected() && !this._answeredByCatalog(statement)) return err(notConnectedToTargetError(statement, this.wallNow()));
      return this._dispatchAudited(statement);
    }
    const refused = capture.body.add(raw);
    if (refused === null) return ok([]);
    this._scriptCapture = null;
    return err(refused);
  }

  isTargetConnected(): boolean {
    return this._targetConnected();
  }

  private _targetConnected(): boolean {
    return this._state === 'CONNECTED' || this._state === 'RUNNING_JOB';
  }

  private _instanceMounted(): boolean {
    const state = this._ctx.getInstanceState?.();
    return state === undefined || state === 'MOUNT' || state === 'OPEN';
  }

  private _controlFileMounted(): boolean {
    return this._targetConnected() && this._instanceMounted();
  }

  private _answeredByCatalog(statement: string): boolean {
    if (this._recoveryCatalog === null) return false;
    return CATALOG_STATEMENT.test(statement) || (this._setDbid.value !== undefined && CATALOGED_REPOSITORY_STATEMENT.test(statement));
  }

  takeResyncNotice(): readonly string[] {
    const notice = this._resyncNotice;
    this._resyncNotice = [];
    return notice;
  }

  private _synchronizeBefore(statement: string): RmanError | null {
    const catalog = this._recoveryCatalog;
    if (catalog === null || !REPOSITORY_STATEMENT.test(statement)) return null;
    const synchronized = catalog.resync(false);
    if (synchronized.ok === false) {
      return RESOLVES_ITS_DATABASE.test(statement) ? null : databaseNotCatalogedError(statement, this.wallNow(), this._ctx.dbName, errorLines(synchronized.error));
    }
    if (synchronized.value.structural) this._resyncNotice = FULL_RESYNC_LINES;
    return null;
  }

  private _synchronizeAfter(statement: string): readonly string[] {
    const catalog = this._recoveryCatalog;
    if (catalog === null || CATALOG_STATEMENT.test(statement)) return [];
    const configured = /^CONFIGURE\b/i.test(statement);
    const synchronized = catalog.resync(configured);
    if (synchronized.ok === false || !(configured || (synchronized.value.structural && /^(?:ALTER|SQL)\b/i.test(statement)))) return [];
    return [...(synchronized.value.newIncarnation ? [rmanBareMessage(RMAN_ERRORS.RMAN_08005)] : []), ...FULL_RESYNC_LINES];
  }

  private _connectCatalog(line: string): Result<string[], RmanError> {
    const identifier = /@(\S+)/.exec(line)?.[1]?.replace(/;$/, '');
    if (!identifier) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_01009_CONNECT_CATALOG));
    }
    const refused = this._clientLogonRefusal('catalog');
    if (refused !== null) return err(refused);
    if (this._recoveryCatalog !== null) return err(rmanFailure(RMAN_ERRORS.RMAN_06167));
    const credentials = credentialsOf(line, false);
    const outcome = this._ctx.connectPeer?.(identifier, credentials);
    if (!outcome || outcome.ok === false) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_04004, outcome && outcome.ok === false ? outcome.error : NO_IDENTIFIER));
    }
    this._recoveryCatalog = new RecoveryCatalog(
      { run: statement => outcome.runSql(statement), query: statement => outcome.querySql(statement) },
      {
        dbName: () => (this._targetConnected() ? this._ctx.getSpfileParam('db_name') ?? this._ctx.dbName : ''),
        mounted: () => this._controlFileMounted(),
        knownDbId: () => (this._controlFileMounted() ? this._ctx.dbId.value : this._setDbid.value ?? null),
        query: statement => this._ctx.querySqlStatement?.(statement) ?? { ok: false, error: ORACLE_ERRORS.ORA_01034 },
      },
      (credentials?.username ?? '').replace(/"/g, '').toUpperCase(),
    );
    return ok(['connected to recovery catalog database']);
  }

  private _catalogedDatafiles(): ReadonlyArray<DatafileInfo> {
    const database = this._recoveryCatalog?.locate();
    if (database?.ok !== true || this._recoveryCatalog === null) return [];
    return this._recoveryCatalog.schemaAt(database.value, null).datafiles.map(row => ({
      fileNo: Number(row['FILE#']), sizeBytes: Number(row.BYTES), tablespace: String(row.TABLESPACE_NAME), path: String(row.NAME),
    }));
  }

  private _connectAuxiliary(line: string): Result<string[], RmanError> {
    const refused = this._clientLogonRefusal('auxiliary');
    if (refused !== null) return err(refused);
    const identifier = /@(\S+)/.exec(line)?.[1]?.replace(/;$/, '');
    if (!identifier) {
      this._auxiliary = this._ctx.connectLocalPeer?.() ?? null;
      this._auxiliaryConnected = true;
      return ok([this._announceAuxiliary(this._auxiliary ?? this._ctx)]);
    }
    const outcome = this._ctx.connectPeer?.(identifier, credentialsOf(line));
    if (!outcome || outcome.ok === false) {
      return err(rmanFailure(RMAN_ERRORS.RMAN_04006_AUXILIARY, outcome && outcome.ok === false ? outcome.error : NO_IDENTIFIER));
    }
    this._auxiliary = outcome.context;
    this._auxiliaryConnected = true;
    return ok([this._announceAuxiliary(outcome.context)]);
  }

  private _announceAuxiliary(auxiliary: IRmanOracleContext): string {
    const state = auxiliary.getInstanceState?.();
    return connectedToAuxiliary(state, state === 'NOMOUNT' ? auxiliary.getSpfileParam('db_name') ?? auxiliary.dbName : auxiliary.dbName, auxiliary.dbId.value);
  }

  private _clientLogonRefusal(connection: RmanConnection): RmanError | null {
    const oracleError = this._options.clientNls === undefined ? null : rmanClientLogonError(this._options.clientNls);
    return oracleError === null ? null : rmanSessionLogonFailure(connection, oracleError);
  }

  private _bequeathLogonRefusal(line: string): RmanError | null {
    if (!OS_AUTHENTICATED_TARGET.test(line)) return null;
    const oracleError = this._options.bequeathLogonError?.();
    return oracleError === undefined ? null : rmanSessionLogonFailure('target', oracleError);
  }

  private _cmdCtx() {
    return {
      bus:     this._bus,
      engine:  this._engine,
      catalog: this._repository,
      recoveryCatalog: this._recoveryCatalog,
      auxiliary: this._auxiliary,
      auxiliaryConnected: this._auxiliaryConnected,
      ctx:     this._targetConnected() ? this._ctx : this._detachedContext,
      targetConnected: this._targetConnected(),
      policy:  this._config.snapshot().retentionPolicy,
      config:  this._config,
      pool:    this._pool,
      userChannels: this._userChannels,
      setNewname:   this._setNewname,
      setMaxCorrupt: this._setMaxCorrupt,
      setDbid:      this._setDbid,
      connection:   this._connection,
      setBackupCopies: this._setBackupCopies,
      setAutobackupFormat: this._setAutobackupFormat,
      setEcho:      this._setEcho,
      setNumberWidth: this._setNumberWidth,
      setCommandId: (id: string) => {
        this._journal.setCommandId(id, this._blockDepth > 0);
        if (this._blockDepth > 0) this.channelSessions.identifyCommands(id);
      },
      setUntil:     this._setUntil,
      runBlock:     (lines: string[], scriptName?: string) => this._runBlock(lines, scriptName),
      failures:     this._failures,
      ask:          (question: DeletionPreview) => { this._suspendedDeletion = question; },
      owedAutobackup: this._owedAutobackup,
    };
  }

  private readonly _auditedOperations = new Set<string>();
  private _targetUser = 'SYS';

  private readonly _setNumberWidth = { value: DEFAULT_NUMBER_WIDTH };

  private _failedJob: RmanError | null = null;

  private _dispatchAudited(command: string): Result<string[], RmanError> {
    this._failedJob = null;
    this._journal.begin(command);
    const uncataloged = this._synchronizeBefore(command);
    const answered: Result<string[], RmanError> = uncataloged === null ? this._dispatcher.dispatch(command, this._cmdCtx()) : err(uncataloged);
    const synchronized = uncataloged === null ? this._synchronizeAfter(command) : [];
    const dispatched = answered.ok ? ok([...answered.value, ...synchronized]) : answered;
    const result: Result<string[], RmanError> = dispatched.ok && this._failedJob ? err(this._failedJob) : dispatched;
    this._journal.end(result.ok === false);
    const audited = isRmanParseRefusal(result) || (/^CHANGE\b/i.test(command.trim()) && matchedNothing(result)) ? null : classifyRmanCommand(command);
    if (audited && this._ctx.recordAudit) {
      for (const entry of audited) {
        const key = `${entry.operation}|${entry.objectType}|${entry.deviceType}`;
        if (this._auditedOperations.has(key)) continue;
        this._auditedOperations.add(key);
        this._ctx.recordAudit({ ...entry, session: this._journal.sessionRow, user: this._targetUser, returncode: 0 });
      }
    }
    return dispatched;
  }

  private _emitBlockOutput(lines: ReadonlyArray<string>): void {
    if (lines.length > 0) this._bus.emit({ type: 'PROGRESS_UPDATED', jobId: 'run-block', stepName: 'block_output', pct: 0, message: lines.join('\n') });
  }

  /** Execute every accumulated line of a RUN { ... } block in order. */
  private _runBlock(lines: string[], scriptName?: string): Result<string[], RmanError> {
    if (this._state !== 'CONNECTED' && this._state !== 'RUNNING_JOB') {
      return err(rmanFailure(RMAN_ERRORS.RMAN_03002_NO_TARGET));
    }
    const output: string[] = [];
    let printed = false;
    const firstJob = lines.findIndex(command => JOB_STATEMENT.test(command));
    const interleaved = firstJob >= 0 && lines.slice(firstJob + 1).some(command => !JOB_STATEMENT.test(command));
    this._engine.scriptName = scriptName ?? null;
    const outermost = this._blockDepth === 0;
    if (outermost) this._owedAutobackup ??= {};
    this._blockDepth += 1;
    try {
      for (const [index, cmd] of lines.entries()) {
        if (!BACKUP_STATEMENT.test(cmd)) this._runOwedAutobackup();
        const asked = /^DELETE\b/i.test(cmd) && !/\bNOPROMPT\b/i.test(cmd) ? this._dispatcher.preview(cmd, this._cmdCtx()) : null;
        if (asked?.ok === true && asked.value !== null) {
          const shown = asked.value;
          const rest = lines.slice(index + 1);
          const resume = (): Result<string[], RmanError> => this._runBlock(rest, scriptName);
          const followedBy = (done: Result<string[] | void, RmanError>): Result<string[], RmanError> => {
            if (done.ok === false) return done;
            const more = resume();
            return more.ok === false ? more : ok([...(Array.isArray(done.value) ? done.value : []), ...more.value]);
          };
          this._suspendedDeletion = { listing: [], proceed: () => followedBy(shown.proceed()), declined: resume };
          output.push(...shown.listing);
          return ok(output);
        }
        const r: Result<string[], RmanError> = /^SET\s+(?:ECHO|DECRYPTION|ENCRYPTION)\b/i.test(cmd) ? err(rmanStack(RMAN_ERRORS.RMAN_03032)) : this._dispatchAudited(cmd);
        const jobFailed = r.ok && this._failedJob !== null;
        if (r.ok === false || jobFailed) {
          if (this._owedAutobackup !== undefined) this._owedAutobackup.job = undefined;
          const released = [...this._userChannels.keys()];
          for (const [alias, handle] of [...this._userChannels]) {
            this._pool.release(handle);
            this._userChannels.delete(alias);
          }
          if (r.ok === true) {
            if (interleaved) this._emitBlockOutput(r.value);
            else output.push(...r.value);
            return ok(output);
          }
          if (!interleaved) {
            const separator = output.at(-1) === '' ? [] : [''];
            const shown = [...output, ...(released.length > 0 && output.length > 0 ? [...separator, ...released.map(name => `released channel: ${name}`)] : [])];
            return shown.length === 0 ? r : err({ ...r.error, preamble: [...shown, ...(r.error.preamble ?? [])] });
          }
          if (released.length > 0 && printed) this._emitBlockOutput(['', ...released.map(name => `released channel: ${name}`)]);
          return r;
        }
        if (r.value.length > 0) printed = true;
        const separated = JOB_STATEMENT.test(cmd) || r.value.length === 0 || r.value.at(-1) === '' || index === lines.length - 1 ? r.value : [...r.value, ''];
        if (interleaved) this._emitBlockOutput(separated);
        else output.push(...separated);
      }
      if (outermost) this._runOwedAutobackup();
      for (const [alias, handle] of [...this._userChannels]) {
        this._pool.release(handle);
        this._userChannels.delete(alias);
        this._bus.emit({ type: 'CHANNEL_RELEASED', channelId: alias, implicit: true });
      }
      return ok(output);
    } finally {
      this._engine.scriptName = null;
      this._blockDepth -= 1;
      if (this._blockDepth === 0 && this._suspendedDeletion === null) {
        this._owedAutobackup = undefined;
        this._journal.endBlock();
      }
      if (this._suspendedDeletion === null) {
        this._setNewname.clear();
        this._setBackupCopies.value = undefined;
        this._setMaxCorrupt.clear();
        this._setUntil.untilTime = undefined;
        this._setUntil.untilScn  = undefined;
        this._setUntil.untilRestorePoint = undefined;
      }
    }
  }

  private _runOwedAutobackup(): void {
    const owed = this._owedAutobackup?.job;
    if (owed === undefined) return;
    this._owedAutobackup = {};
    this._engine.run(owed);
  }

  getBanner(): string[] {
    return [
      '',
      `${RMAN_RELEASE_LINE} on ${formatBannerTime(this.wallNow())}`,
      ORACLE_HOME_VERSION_LINE,
      '',
      ORACLE_TOOLS_COPYRIGHT_LINE,
      '',
    ];
  }

  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this.channelSessions.close();
    this._journal.close();
    if (this._state !== 'DISCONNECTED') this._transition('DISCONNECTED');
    this._bus.emit({ type: 'DISCONNECTED' });
    for (const u of this._unsubs) u();
    this._aggregations.dispose();
    this._bridge?.stop();
    this._pool.dispose();
    this._ctx.disconnect?.();
    // Only dispose the catalog we created — external (device-scoped)
    // catalogs survive across sessions and are owned by their registry.
    if (this._ownsCatalog) this._catalog.dispose();
    this._bus.dispose();
  }

  // ── Internal wiring ──────────────────────────────────────────────

  private _wireReactiveStreams(): void {
    this._unsubs.push(
      this._bus.jobStarted$.subscribe((event) => {
        if (this._state === 'CONNECTED') this._transition('RUNNING_JOB');
        this._journal.jobStarted(event.operation);
      }),
      this._bus.jobCompleted$.subscribe((event) => {
        if (this._state === 'RUNNING_JOB') this._transition('CONNECTED');
        this._journal.jobEnded(event.operation, false);
      }),
      this._bus.jobFailed$.subscribe((event) => {
        this._failedJob = event.error;
        if (this._state === 'RUNNING_JOB') this._transition('CONNECTED');
        this._journal.jobEnded(event.operation, true);
      }),
      this._bus.events$.subscribe((event) => {
        if (event.type === 'VALIDATION_REPORT' && event.bytesRead !== undefined) this._journal.read(event.bytesRead);
      }),
      this._pool.allocations$.subscribe(e => this._bus.emit(e)),
      this._pool.releases$.subscribe(e   => this._bus.emit(e)),
      this._catalog.changes$.subscribe(e => this._bus.emit(e)),
    );
  }

  private _transition(to: RmanSessionState): void {
    const from = this._state;
    if (from === to) return;
    this._state = to;
    this._bus.emit({ type: 'SESSION_STATE_CHANGED', from, to });
  }
}

// ── Static factory ────────────────────────────────────────────────────

export namespace RmanSession {
  /**
   * Build a session with sensible defaults; auto-connects when "target"
   * appears in `args`. Returns the session + the RMAN banner.
   */
  export function create(
    args: string[],
    ctx: IRmanOracleContext,
    customise?: (builder: RmanSessionOptionsBuilder) => void,
  ): { session: RmanSession; banner: string[] } {
    const builder = new RmanSessionOptionsBuilder().withDbId(ctx.dbId);
    customise?.(builder);
    const session = new RmanSession(builder.build(), ctx);
    const banner = session.getBanner();
    const targetIdx = args.findIndex(a => a.toUpperCase() === 'TARGET');
    if (targetIdx !== -1) {
      banner.push(session.launchTarget(args[targetIdx + 1] ?? '/'));
      banner.push('');
    }
    return { session, banner };
  }
}
