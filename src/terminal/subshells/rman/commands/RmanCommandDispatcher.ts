/**
 * RmanCommandDispatcher — pattern-matching invoker for IRmanCommand.
 *
 * First registered regex that matches wins. registerCommand() is the
 * Open/Closed extension point.
 */

import { ORACLE_ERRORS } from '@/database/oracle/OracleConfig';
import { ok, err, type Result } from '../core/Result';
import type { RmanError } from '../core/RmanError';
import type { IRmanCommand, RmanCommandContext } from './types';
import { BackupCommand } from './BackupCommand';
import { RestoreCommand, RestoreArchivelogCommand } from './RestoreCommand';
import { FlashbackCommand } from './FlashbackCommand';
import { ARCHIVED_LOG_FILTER_PATTERN, ARCHIVED_LOG_RANGE_PATTERN, ARCHIVED_LOG_SCN_RANGE_PATTERN, ARCHIVED_LOG_TIME_OR_LIKE_PATTERN } from '../core/archivedLogRange';
import { RecoverCommand } from './RecoverCommand';
import { pluggableNameError, pluggableNameOf } from '../core/pluggableName';
import type { RmanJob } from '../job/types';
import { CrosscheckCommand } from './CrosscheckCommand';
import { CrosscheckSelectionCommand } from './CrosscheckSelectionCommand';
import { DeleteCommand, type DeletionPreview } from './DeleteCommand';
import { LIST_BACKUP_SCOPE, ListBackupCommand } from './ListBackupCommand';
import { ReportCommand } from './ReportCommand';
import { ShowCommand } from './ShowCommand';
import { HelpCommand } from './HelpCommand';
import { ConfigureCommand } from './ConfigureCommand';
import { AllocateChannelCommand } from './AllocateChannelCommand';
import { ReleaseChannelCommand } from './ReleaseChannelCommand';
import { CatalogCommand, UncatalogByNameCommand } from './CatalogCommand';
import { ConvertCommand } from './ConvertCommand';
import { DebugOffCommand, ScriptFileCommand, SendCommand } from './SessionUtilityCommands';
import { DuplicateCommand } from './DuplicateCommand';
import { ChangeCommand } from './ChangeCommand';
import { ChangeArchivelogStatusCommand, ChangeCopyStatusCommand } from './ChangeCopyCommands';
import { ListBackupFilteredCommand } from './ListBackupFilteredCommand';
import { SetCommand } from './SetCommand';
import { HostCommand } from './HostCommand';
import { SwitchCommand } from './SwitchCommand';
import { AdviseFailureCommand, ChangeFailureCommand, ListFailureCommand, RepairFailureCommand } from './FailureCommands';
import { ValidateCommand } from './ValidateCommand';
import {
  CatalogPrivilegeCommand, ConfirmedCatalogCommand, CreateCatalogCommand, ListDbUniqueNameCommand,
  RegisterDatabaseCommand, ResyncCatalogCommand, UnregisterDatabaseCommand,
} from './RecoveryCatalogCommands';
import { SwitchDatafileCommand, ResetDatabaseCommand, SqlMacroCommand } from './DatabaseStateCommands';
import {
  ShutdownCommand, StartupCommand,
} from './InstanceControlCommands';
import { BlockRecoverCommand } from './BlockRecoverCommand';
import { RestoreSystemCommand } from './RestoreSystemCommands';
import {
  CreateScriptCommand, ReplaceScriptCommand, DeleteScriptCommand,
  PrintScriptCommand, ExecuteScriptCommand, ListScriptNamesCommand,
} from './ScriptCommands';
import { parseListBackup } from '../core/listBackupGrammar';
import { RMAN_ERRORS, RMAN_LIST_KEYWORDS, retentionPolicyLines, rmanFailure, rmanMessage, rmanStack, rmanStackAfter } from '../core/RmanMessages';
import { formatFailureTime, rmanWall } from '../core/pureUtils';
import { JobBuilder } from '../job/JobBuilder';
import { isSqlStatement } from '../core/sqlStatement';
import { DescribeCommand, SqlStatementCommand } from './SqlStatementCommand';
import { backupTailVerdict, listArchivelogTailError, listCopyTailError, recoverableArchivelogTailError, spoolLogWordError, listBackupClauseOrderError, listSyntaxError, unknownWordSyntaxError } from '../core/storedScriptSyntax';

function quotedBareTags(line: string): string {
  return /^(?:BACKUP|RUN|CREATE|REPLACE|SQL)\b/i.test(line) ? line : line.replace(/\bTAG\s+(?!['"])([A-Za-z_][\w$#]*)(?=\s|;|$)/gi, "TAG '$1'");
}

function typedBackupLine(line: string): string {
  return logSequenceAliasRemoved(quotedBareTags(line.trim())).replace(/^(BACKUP)\s+DEVICE\s+TYPE\s+DISK\s+/i, '$1 ');
}

function logSequenceAliasRemoved(line: string): string {
  return /\bARCHIVELOG\b/i.test(line) ? line.replace(/\bLOGSEQ\b/gi, 'SEQUENCE') : line;
}

const QUOTED_TEXT = `(?:'[^']*'|"[^"]*")`;
const STATEMENT_SYNONYMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(RESTORE)\s*\(\s*([^()]*?)\s*\)/i, '$1 $2'],
  [/^(LIST)\s+DEVICE\s+TYPE\s+DISK\s+(?=BACKUP)/i, '$1 '],
  [/^(REPORT)\s+DEVICE\s+TYPE\s+DISK\s+(?=\S)/i, '$1 '],
  [/^(REPORT\s+(?:SCHEMA|UNRECOVERABLE))\s+DEVICE\s+TYPE\s+DISK\b/i, '$1'],
  [/^(LIST)\s+BACKUPSET(?=\s+(?!\d)|\s*;?$)/i, '$1 BACKUP'],
  [/^LIST\s+DATAFILECOPY\s+ALL\s*;?$/i, 'LIST COPY OF DATABASE'],
  [/^(LIST)\s+RECOVERABLE\s+BACKUP(?:SET)?\s*;?$/i, '$1 BACKUP RECOVERABLE'],
  [/^(LIST)\s+RECOVERABLE\s+(ARCHIVELOG\s+ALL)\s*;?$/i, '$1 $2'],
  [/^LIST\s+RECOVERABLE\s+COPY(\s+OF\s+(?:DATABASE|DATAFILE\s+\d+|TABLESPACE\s+\S+|CONTROLFILE))?\s*;?$/i, 'LIST COPY$1 RECOVERABLE'],
  [/^(BACKUP\s+VALIDATE(?:\s+CHECK\s+LOGICAL)?)\s+SKIP\s+(\w+)\s+DATABASE\b/i, '$1 DATABASE SKIP $2'],
  [/^(BACKUP)\s+DEVICE\s+TYPE\s+DISK\s+/i, '$1 '],
];

const QUOTED_NAME = `(?:'[^']*'|"[^"]*")`;
const DATAFILE_COPY_NAMES = `(?:\\d+|${QUOTED_NAME})(?:\\s*,\\s*(?:\\d+|${QUOTED_NAME}))*`;
const DATAFILE_COPY_CHOICE = `ALL|(?:LIKE|TAG) ${QUOTED_NAME}|${DATAFILE_COPY_NAMES}`;

function filesPerSetClausesLast(text: string): string {
  if (!/^BACKUP\b/i.test(text)) return text;
  const clauses = [...text.matchAll(/\s+(?:FILESPERSET|COPIES)\s+\d+\b/gi)].map(match => match[0]);
  return clauses.length === 0 ? text : text.replace(/\s+(?:FILESPERSET|COPIES)\s+\d+\b/gi, '') + clauses.join('');
}

const HOLDS_SCRIPT_BODY = /^(?:CREATE|REPLACE)\s+(?:GLOBAL\s+)?SCRIPT\b/i;

function singleSpaced(statement: string): string {
  if (HOLDS_SCRIPT_BODY.test(statement)) return statement;
  return statement.replace(/'[^']*'|"[^"]*"|\s+/g, token => (/^\s/.test(token) ? ' ' : token));
}

function normalizedBackupLine(line: string): string {
  return filesPerSetClausesLast(STATEMENT_SYNONYMS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), logSequenceAliasRemoved(quotedBareTags(singleSpaced(line.trim())))).replace(/^(BACKUP)\s+AS\s+(COMPRESSED\s+)?BACKUPSET\s+(.*)$/i,
    (_, verb: string, compressed: string | undefined, rest: string) => `${verb} ${rest}${compressed ? ' COMPRESSED' : ''}`));
}

interface DispatchEntry {
  pattern: RegExp;
  command: IRmanCommand<unknown>;
}

const DEVICE_FIRST_OF_OTHER_WORDS = 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, spfile, tablespace, ;';
const DEVICE_FIRST_OF_DATABASE_WORDS = 'application, archivelog, controlfile, database, database root, datafile, foreign, plugin file, pluggable, raftlog, root, skip, spfile, tablespace, double-quoted-string, identifier, single-quoted-string, ;';

const LIST_WORDS: ReadonlySet<string> = new Set(RMAN_LIST_KEYWORDS.split(', ').concat('failure'));

function pluggableRefusalJob(verb: string, refusal: string): RmanJob | null {
  switch (verb) {
    case 'restore': return JobBuilder.refused(JobBuilder.restoreDatabase({}), refusal);
    case 'recover': return JobBuilder.refused(JobBuilder.recoverDatabase({}), refusal);
    case 'validate': return JobBuilder.refused(JobBuilder.validate({ scope: 'DATABASE' }), refusal);
    case 'crosscheck': return JobBuilder.refused(JobBuilder.crosscheck('BACKUP'), refusal);
    case 'delete': return JobBuilder.refused(JobBuilder.deleteExpired(), refusal);
    default: return null;
  }
}

const CONTROL_FILE_LISTING = /^(LIST|REPORT)\b(?!\s+(?:ALL\s+|GLOBAL\s+)?(?:FAILURE|SCRIPT|OPEN|CLOSED|HIGH|LOW|CRITICAL|\d))/i;
const POLICY_DRIVEN_REPORT = /^REPORT\s+(?:OBSOLETE|NEED\s+BACKUP)\b(?!.*\b(?:REDUNDANCY|RECOVERY\s+WINDOW|DAYS|INCREMENTAL)\b)/i;

export class RmanCommandDispatcher {
  private readonly _entries: DispatchEntry[] = [];
  private readonly _sql = new SqlStatementCommand();

  constructor() { this._registerDefaults(); }

  registerCommand(pattern: RegExp, command: IRmanCommand<unknown>): void {
    this._entries.push({ pattern, command });
  }

  recognizes(line: string): boolean {
    const trimmed = normalizedBackupLine(line);
    return isSqlStatement(line) || this._entries.some(({ pattern }) => pattern.test(trimmed.toUpperCase()));
  }

  dispatch(line: string, cmdCtx: RmanCommandContext): Result<string[], RmanError> {
    if (isSqlStatement(line)) return this._sql.execute([line], cmdCtx);
    const trimmed = normalizedBackupLine(line);
    const allocated = new Set([...(cmdCtx.userChannels?.keys() ?? [])].map(name => name.toUpperCase()));
    const backupTail = backupTailVerdict(typedBackupLine(line), allocated);
    if (backupTail?.kind === 'syntax') return err(backupTail.error);
    if (backupTail !== null) {
      const refusal = rmanMessage(backupTail.kind === 'pluggable' ? RMAN_ERRORS.RMAN_06813 : RMAN_ERRORS.RMAN_06033, backupTail.name);
      const refused = cmdCtx.engine.run(JobBuilder.backupDatabase({ refusal }));
      return refused.ok ? ok([]) : (refused as Result<string[], RmanError>);
    }
    const pluggable = pluggableNameOf(trimmed);
    if (pluggable !== null) {
      const refused = pluggableRefusalJob(pluggable.verb, rmanMessage(RMAN_ERRORS.RMAN_06813, pluggable.name));
      if (refused === null) return err(pluggableNameError(pluggable.verb, pluggable.name, rmanWall(cmdCtx.ctx)));
      const run = cmdCtx.engine.run(refused);
      return run.ok ? ok([]) : (run as Result<string[], RmanError>);
    }
    const requestedDevice = /^BACKUP\s+DEVICE\s+TYPE\s+(DISK|SBT)\b/i.exec(line.trim())?.[1]?.toUpperCase() ?? cmdCtx.config?.snapshot().defaultDeviceType ?? 'DISK';
    if (/^BACKUP\b/i.test(line.trim()) && !/^BACKUP\s+VALIDATE\b/i.test(line.trim()) && requestedDevice !== 'DISK') {
      const failed = cmdCtx.engine.run(JobBuilder.onTape(JobBuilder.backupDatabase({}), requestedDevice));
      return failed.ok ? ok([]) : (failed as Result<string[], RmanError>);
    }
    if (new RegExp(`^LIST\\s+(?:EXPIRED\\s+)?ARCHIVELOG\\s+${ARCHIVED_LOG_RANGE_PATTERN}\\s+DEVICE\\s+TYPE\\s+\\w+$`, 'i').test(trimmed)) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_06142));
    }
    if (/^LIST\s+DEVICE\s+TYPE\s+\w+\s+(?:ARCHIVELOG|COPY)\b/i.test(trimmed)) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_06142));
    }
    if (/^VALIDATE\s+PLUGGABLE\s+DATABASE\s+ROOT\s*;?$/i.test(trimmed)) {
      return err(rmanStack(RMAN_ERRORS.RMAN_00558, rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, 'database root', 'database'), rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, 20)));
    }
    const copyTail = listCopyTailError(line);
    if (copyTail !== null) return err(copyTail);
    const failureAt = rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'list', formatFailureTime(rmanWall(cmdCtx.ctx)));
    if (/^LIST\s+EXPIRED\s+EXPIRED\b/i.test(trimmed)) return err(rmanStack(failureAt, rmanMessage(RMAN_ERRORS.RMAN_06543, 'expired', 'expired')));
    if (/^LIST\s+PREPLUGIN\s+BACKUP\b/i.test(trimmed)) return err(rmanStack(failureAt, RMAN_ERRORS.RMAN_07546));
    const recoverableTail = recoverableArchivelogTailError(line);
    if (recoverableTail !== null) return err(recoverableTail);
    const deviceFirst = /^LIST\s+(?:DEVICE\s+TYPE\s+(?:DISK|SBT)|RECOVERABLE)\s+BACKUP(?:SET)?\s+(?!OF\b)([^\s;]+)/i.exec(line.trim());
    if (deviceFirst !== null) {
      return err(rmanStack(RMAN_ERRORS.RMAN_00558, rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, deviceFirst[1].toLowerCase(), 'of, ;'), rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, deviceFirst[0].length - deviceFirst[1].length + 1)));
    }
    const deviceFirstOf = /^LIST\s+(?:DEVICE\s+TYPE\s+(?:DISK|SBT)|RECOVERABLE)\s+BACKUP(?:SET)?\s+OF\s+(DATABASE|CONTROLFILE|SPFILE|ARCHIVELOG\s+ALL)\s+([^\s;]+)/i.exec(line.trim());
    if (deviceFirstOf !== null) {
      const expected = /^DATABASE$/i.test(deviceFirstOf[1]) ? DEVICE_FIRST_OF_DATABASE_WORDS : DEVICE_FIRST_OF_OTHER_WORDS;
      return err(rmanStack(RMAN_ERRORS.RMAN_00558, rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, deviceFirstOf[2].toLowerCase(), expected), rmanMessage(RMAN_ERRORS.RMAN_01007_AT, 1, deviceFirstOf[0].length - deviceFirstOf[2].length + 1)));
    }
    if (/^BACKUP\s+(?:VALIDATE\s+)?ARCHIVELOG\b.*\bPLUS\s+ARCHIVELOG$/i.test(trimmed)) {
      return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, 'backup plus archivelog', formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_06042));
    }
    const forName = /^(SHOW|LIST|REPORT\s+SCHEMA)\b(.*?)\s+FOR\s+DB_UNIQUE_NAME\s+\S+$/i.exec(trimmed);
    if (forName !== null && !cmdCtx.recoveryCatalog) {
      const withoutClause = `${forName[1]}${forName[2]}`;
      if (this.recognizes(withoutClause) || parseListBackup(withoutClause)?.kind === 'request') {
        return err(rmanStack(rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, forName[1].split(/\s/)[0].toLowerCase(), formatFailureTime(rmanWall(cmdCtx.ctx))), RMAN_ERRORS.RMAN_05037));
      }
    }
    const listBackup = parseListBackup(trimmed);
    if (listBackup?.kind === 'syntax') return err(listBackup.error);
    const readsControlFile = cmdCtx.recoveryCatalog ? null : CONTROL_FILE_LISTING.exec(trimmed);
    if (readsControlFile !== null && cmdCtx.ctx.getInstanceState?.() === 'NOMOUNT' && (listBackup?.kind === 'request' || this.recognizes(trimmed))) {
      const policy = POLICY_DRIVEN_REPORT.test(trimmed) ? retentionPolicyLines(cmdCtx.policy.describe()) : [];
      return err(rmanStackAfter(policy, rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, readsControlFile[1].toLowerCase(), formatFailureTime(rmanWall(cmdCtx.ctx))), ORACLE_ERRORS.ORA_01507));
    }
    if (listBackup?.kind === 'request') {
      const { request } = listBackup;
      const args = [request.scope, request.completed, request.recoverable ? 'RECOVERABLE' : undefined, request.device === undefined ? undefined : `DEVICE TYPE ${request.device}`, request.tag].filter((x): x is string => x !== undefined);
      return new ListBackupFilteredCommand(request.view).execute(args, cmdCtx);
    }
    for (const { pattern, command } of this._entries) {
      // Test the upper-cased line so command keywords are case-insensitive,
      // but if there are capture groups, re-run against the original line
      // to preserve user-typed argument case.
      const m = trimmed.toUpperCase().match(pattern);
      if (m) {
        const capturedRaw = trimmed.match(pattern);
        const args = (capturedRaw ?? m).slice(1).filter((x): x is string => x !== undefined);
        const r = command.execute(args, /^BACKUP\s+AS\s+(?:COMPRESSED\s+BACKUPSET|BACKUPSET|COPY)\b/i.test(line.trim()) ? { ...cmdCtx, explicitBackupType: true } : cmdCtx);
        if (!r.ok) return r as Result<string[], RmanError>;
        const value = r.value;
        return ok(Array.isArray(value) ? (value as string[]) : []);
      }
    }
    return err(this.unrecognizedError(trimmed));
  }

  unrecognizedError(trimmed: string): RmanError {
    const spoolWord = spoolLogWordError(trimmed);
    if (spoolWord !== null) return spoolWord;
    const archivelogTail = listArchivelogTailError(trimmed, ARCHIVED_LOG_RANGE_PATTERN);
    if (archivelogTail !== null) return archivelogTail;
    const clauseOrder = listBackupClauseOrderError(trimmed);
    if (clauseOrder !== null) return clauseOrder;
    const unknownWord = unknownWordSyntaxError(trimmed);
    if (unknownWord !== null) return unknownWord;
    const listWord = /^LIST\s+(\S+)/i.exec(trimmed)?.[1];
    if (listWord !== undefined && !LIST_WORDS.has(listWord.toLowerCase())) {
      return listSyntaxError(listWord.toLowerCase(), trimmed.indexOf(listWord) + 1);
    }
    return rmanFailure(RMAN_ERRORS.RMAN_01009_UNKNOWN_COMMAND, trimmed);
  }

  previews(line: string): boolean {
    return /^(?:DELETE|CHANGE|CATALOG|REPAIR)\b/i.test(line) && !/\bNOPROMPT\b/i.test(line);
  }

  preview(line: string, cmdCtx: RmanCommandContext): Result<DeletionPreview | null, RmanError> {
    const trimmed = normalizedBackupLine(line);
    if (!this.previews(trimmed)) return ok(null);
    for (const { pattern, command } of this._entries) {
      if (!(command instanceof DeleteCommand || command instanceof CatalogCommand || command instanceof ChangeFailureCommand || command instanceof RepairFailureCommand)) continue;
      const matched = trimmed.toUpperCase().match(pattern);
      if (matched === null) continue;
      const args = (trimmed.match(pattern) ?? matched).slice(1).filter((x): x is string => x !== undefined);
      return command.preview(args, cmdCtx);
    }
    return ok(null);
  }

  private _registerDefaults(): void {
    this._entries.push(
      { pattern: /^CREATE CATALOG(?: TABLESPACE "?([\w$#]+)"?)?$/i,                 command: new CreateCatalogCommand() },
      { pattern: /^DROP CATALOG$/i,                                              command: new ConfirmedCatalogCommand('DROP') },
      { pattern: /^UPGRADE CATALOG(?: TABLESPACE "?[\w$#]+"?)?$/i,                 command: new ConfirmedCatalogCommand('UPGRADE') },
      { pattern: /^CREATE VIRTUAL (?:PRIVATE )?CATALOG$/i,                        command: new CatalogPrivilegeCommand('CREATE VIRTUAL CATALOG') },
      { pattern: /^GRANT (?:CATALOG FOR (?:PLUGGABLE )?DATABASE \S+|REGISTER(?: DATABASE)?) TO (\S+)$/i, command: new CatalogPrivilegeCommand('GRANT') },
      { pattern: /^REVOKE (?:ALL PRIVILEGES|CATALOG FOR (?:PLUGGABLE )?DATABASE \S+|REGISTER(?: DATABASE)?) FROM (\S+)$/i, command: new CatalogPrivilegeCommand('REVOKE') },
      { pattern: /^REGISTER DATABASE$/i,                                         command: new RegisterDatabaseCommand() },
      { pattern: /^UNREGISTER DATABASE((?:\s+\S+)?(?:\s+NOPROMPT)?)$/i,          command: new UnregisterDatabaseCommand() },
      { pattern: /^LIST DB_UNIQUE_NAME (?:OF DATABASE|ALL)$/i,                           command: new ListDbUniqueNameCommand() },
      { pattern: /^SHUTDOWN(?:\s+(IMMEDIATE|ABORT|NORMAL|TRANSACTIONAL))?$/i,     command: new ShutdownCommand() },
      { pattern: /^STARTUP((?:\s+FORCE)?(?:\s+DBA)?(?:\s+(?:NOMOUNT|MOUNT|OPEN))?(?:\s+PFILE\s*=\s*'[^']+')?)$/i, command: new StartupCommand() },
      { pattern: /^DESC(?:RIBE)?\s+(\S+)$/i, command: new DescribeCommand() },
      { pattern: /^SWITCH DATAFILE (ALL|\d+)$/i,                                 command: new SwitchDatafileCommand() },
      { pattern: /^RESET DATABASE(?: TO INCARNATION (\d+))?$/i,                  command: new ResetDatabaseCommand() },
      { pattern: /^SQL ("[^"]+"|'[^']+')$/i,                                     command: new SqlMacroCommand() },
      { pattern: /^SQL ([^;]+)$/i,                                               command: new SqlMacroCommand() },
      // Block-level recovery
      { pattern: /^BLOCKRECOVER DATAFILE (\d+)$/i,                                    command: new BlockRecoverCommand('NO_BLOCK') },
      { pattern: /^(?:BLOCKRECOVER|RECOVER) (DATAFILE \d+ BLOCK \d+(?:\s*,\s*\d+)*(?:\s+DATAFILE \d+ BLOCK \d+(?:\s*,\s*\d+)*)*)(?: FROM (BACKUPSET|DATAFILECOPY|TAG (?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)))?(?: RESTORE UNTIL (TIME (?:'[^']*'|"[^"]*")|SCN \d+|SEQUENCE \d+(?: THREAD \d+)?))?$/i,        command: new BlockRecoverCommand('BY_BLOCK') },
      { pattern: /^(?:BLOCKRECOVER|RECOVER) CORRUPTION LIST$/i,                   command: new BlockRecoverCommand('CORRUPTION_LIST') },
      { pattern: /^RECOVER COPY OF DATABASE(?:\s+WITH TAG\s+'([^']+)')?(?:\s+UNTIL TIME\s+'[^']+')?$/i, command: new BlockRecoverCommand('COPY_OF_DATABASE') },
      { pattern: /^RECOVER COPY OF DATAFILE (\d+)(?:\s+WITH TAG\s+'([^']+)')?$/i, command: new BlockRecoverCommand('COPY_OF_DATAFILE') },
      // Stored scripts
      { pattern: /^CREATE SCRIPT (\S+?)\s*(?:COMMENT\s+'([^']*)'\s*)?\{([\s\S]*)\}\s*;?$/i,  command: new CreateScriptCommand() },
      { pattern: /^CREATE GLOBAL SCRIPT (\S+?)\s*(?:COMMENT\s+'([^']*)'\s*)?\{([\s\S]*)\}\s*;?$/i,  command: new CreateScriptCommand('global') },
      { pattern: /^REPLACE SCRIPT (\S+?)\s*(?:COMMENT\s+'([^']*)'\s*)?\{([\s\S]*)\}\s*;?$/i, command: new ReplaceScriptCommand() },
      { pattern: /^REPLACE GLOBAL SCRIPT (\S+?)\s*(?:COMMENT\s+'([^']*)'\s*)?\{([\s\S]*)\}\s*;?$/i, command: new ReplaceScriptCommand('global') },
      { pattern: /^CREATE SCRIPT (\S+)\s*(?:COMMENT\s+'([^']*)'\s*)?FROM\s+FILE\s+'([^']+)'$/i, command: new CreateScriptCommand('local', true) },
      { pattern: /^CREATE GLOBAL SCRIPT (\S+)\s*(?:COMMENT\s+'([^']*)'\s*)?FROM\s+FILE\s+'([^']+)'$/i, command: new CreateScriptCommand('global', true) },
      { pattern: /^REPLACE SCRIPT (\S+)\s*(?:COMMENT\s+'([^']*)'\s*)?FROM\s+FILE\s+'([^']+)'$/i, command: new ReplaceScriptCommand('local', true) },
      { pattern: /^REPLACE GLOBAL SCRIPT (\S+)\s*(?:COMMENT\s+'([^']*)'\s*)?FROM\s+FILE\s+'([^']+)'$/i, command: new ReplaceScriptCommand('global', true) },
      { pattern: /^PRINT SCRIPT (\S+) TO FILE '([^']+)'$/i,                       command: new PrintScriptCommand() },
      { pattern: /^PRINT GLOBAL SCRIPT (\S+) TO FILE '([^']+)'$/i,                command: new PrintScriptCommand('global') },
      { pattern: /^DELETE SCRIPT (\S+)$/i,                                       command: new DeleteScriptCommand() },
      { pattern: /^DELETE GLOBAL SCRIPT (\S+)$/i,                                command: new DeleteScriptCommand('global') },
      { pattern: /^PRINT SCRIPT (\S+)$/i,                                        command: new PrintScriptCommand() },
      { pattern: /^PRINT GLOBAL SCRIPT (\S+)$/i,                                 command: new PrintScriptCommand('global') },
      { pattern: /^EXECUTE SCRIPT (\S+|'[^']+')$/i,                              command: new ExecuteScriptCommand() },
      { pattern: /^EXECUTE GLOBAL SCRIPT (\S+|'[^']+')$/i,                       command: new ExecuteScriptCommand('global') },
      { pattern: /^LIST SCRIPT NAMES$/i,                                         command: new ListScriptNamesCommand() },
      { pattern: /^LIST GLOBAL SCRIPT NAMES$/i,                                  command: new ListScriptNamesCommand('global') },
      { pattern: /^LIST ALL SCRIPT NAMES$/i,                                     command: new ListScriptNamesCommand('all') },
      // VALIDATE / CONTROLFILE / INCREMENTAL — match before plain "BACKUP DATABASE"
      { pattern: /^BACKUP VALIDATE CHECK LOGICAL DATABASE$/i,      command: new ValidateCommand('DATABASE', true, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE CHECK LOGICAL TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*)$/i, command: new ValidateCommand('TABLESPACE', true, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE CHECK LOGICAL DATAFILE (\d+(?:\s*,\s*\d+)*)$/i,   command: new ValidateCommand('DATAFILE', true, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE DATABASE PLUS ARCHIVELOG$/i,    command: new ValidateCommand('DATABASE', false, 'BACKUP', true) },
      { pattern: /^BACKUP VALIDATE TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*) PLUS ARCHIVELOG$/i, command: new ValidateCommand('TABLESPACE', false, 'BACKUP', true) },
      { pattern: /^BACKUP VALIDATE DATAFILE (\d+(?:\s*,\s*\d+)*) PLUS ARCHIVELOG$/i,   command: new ValidateCommand('DATAFILE', false, 'BACKUP', true) },
      { pattern: /^BACKUP VALIDATE CURRENT CONTROLFILE PLUS ARCHIVELOG$/i, command: new ValidateCommand('CONTROLFILE', false, 'BACKUP', true) },
      { pattern: /^BACKUP VALIDATE SPFILE PLUS ARCHIVELOG$/i,        command: new ValidateCommand('SPFILE', false, 'BACKUP', true) },
      { pattern: /^BACKUP VALIDATE CURRENT CONTROLFILE$/i,         command: new ValidateCommand('CONTROLFILE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE SPFILE$/i,                      command: new ValidateCommand('SPFILE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE ARCHIVELOG ALL$/i,              command: new ValidateCommand('ARCHIVELOG', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE DATABASE$/i,                    command: new ValidateCommand('DATABASE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE DATABASE SKIP (INACCESSIBLE|READONLY|OFFLINE)$/i, command: new ValidateCommand('DATABASE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE CHECK LOGICAL DATABASE SKIP (INACCESSIBLE|READONLY|OFFLINE)$/i, command: new ValidateCommand('DATABASE', true, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*) SKIP (INACCESSIBLE|READONLY|OFFLINE)$/i, command: new ValidateCommand('TABLESPACE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*)$/i,            command: new ValidateCommand('TABLESPACE', false, 'BACKUP') },
      { pattern: /^BACKUP VALIDATE DATAFILE (\d+(?:\s*,\s*\d+)*)$/i,              command: new ValidateCommand('DATAFILE', false, 'BACKUP') },
      { pattern: /^BACKUP CURRENT CONTROLFILE(.*)$/i,              command: new BackupCommand('controlfile') },
      { pattern: /^BACKUP AS COPY CURRENT CONTROLFILE(.*)$/i,        command: new BackupCommand('controlfile', false, false, true) },
      { pattern: /^BACKUP INCREMENTAL LEVEL (\d) FOR RECOVER OF COPY WITH TAG '([^']+)' DATABASE(.*)$/i, command: new BackupCommand('incrementalForRecoverOfCopy') },
      { pattern: /^BACKUP INCREMENTAL LEVEL (\d) FOR RECOVER OF COPY DATABASE(.*)$/i, command: new BackupCommand('incrementalForRecoverOfCopyNoTag') },
      { pattern: /^BACKUP INCREMENTAL LEVEL (\d)(?:\s+(CUMULATIVE))? DATABASE(.*)$/i, command: new BackupCommand('incremental') },
      { pattern: /^BACKUP INCREMENTAL LEVEL (\d)(?:\s+(CUMULATIVE))? TABLESPACE\s+([\w$#]+(?:\s*,\s*[\w$#]+)*)(.*)$/i, command: new BackupCommand('incrementalTablespace') },
      { pattern: /^BACKUP INCREMENTAL LEVEL (\d)(?:\s+(CUMULATIVE))? DATAFILE\s+(\d+(?:\s*,\s*\d+)*)(.*)$/i, command: new BackupCommand('incrementalDatafile') },
      { pattern: /^BACKUP COMPRESSED BACKUPSET DATABASE(.*)$/i,    command: new BackupCommand('database', true) },
      { pattern: /^BACKUP NOT BACKED UP (\d+) TIMES DATABASE(.*)$/i, command: new BackupCommand('database', false, true) },
      { pattern: /^BACKUP AS COPY DATABASE(.*)$/i,                 command: new BackupCommand('database',   false, false, true) },
      { pattern: /^BACKUP AS COPY TABLESPACE ([\w$#]+(?:\s*,\s*[\w$#]+)*)(\s+TAG\b.*|\s+TO\s+DESTINATION\b.*|\s+FORMAT\b.*|\s+FILESPERSET\b.*|)$/i,
                                                                   command: new BackupCommand('tablespace', false, false, true) },
      { pattern: /^BACKUP AS COPY DATAFILE (\d+(?:\s*,\s*\d+)*)(\s+TAG\b.*|\s+TO\s+DESTINATION\b.*|\s+FORMAT\b.*|\s+FILESPERSET\b.*|)$/i,
                                                                   command: new BackupCommand('datafile',   false, false, true) },
      { pattern: /^BACKUP DATABASE(.*)$/i,                         command: new BackupCommand('database') },
      { pattern: /^BACKUP ARCHIVELOG ALL(.*)$/i,                   command: new BackupCommand('archivelog') },
      { pattern: new RegExp(`^BACKUP ARCHIVELOG ((?:${ARCHIVED_LOG_SCN_RANGE_PATTERN}(?!.*\\bTHREAD\\b)|(?:FROM SEQUENCE|UNTIL SEQUENCE|SEQUENCE) \\d+).*)$`, 'i'), command: new BackupCommand('archivelog') },
      { pattern: /^BACKUP TABLESPACE ([\w$#]+(?:\s*,\s*[\w$#]+)*)(\s+PLUS\s+ARCHIVELOG\b.*|\s+TAG\b.*|\s+TO\s+DESTINATION\b.*|\s+FORMAT\b.*|\s+FILESPERSET\b.*|\s+COPIES\b.*|\s+MAXSETSIZE\b.*|\s+SECTION\s+SIZE\b.*|\s+COMPRESSED\b.*|\s+KEEP\b.*|\s+DELETE\b.*|\s+INCLUDE\b.*|(?:\s+SKIP\s+(?:READONLY|OFFLINE|INACCESSIBLE))+\b.*|\s+NOT\s+BACKED\s+UP\s+SINCE\s+TIME\b.*|\s+NOT\s+BACKED\s+UP\s+\d+\s+TIMES\b.*|)$/i,
                                                                   command: new BackupCommand('tablespace') },
      { pattern: /^BACKUP DATAFILE (\d+(?:\s*,\s*\d+)*)(\s+PLUS\s+ARCHIVELOG\b.*|\s+TAG\b.*|\s+TO\s+DESTINATION\b.*|\s+FORMAT\b.*|\s+FILESPERSET\b.*|\s+COPIES\b.*|\s+MAXSETSIZE\b.*|\s+SECTION\s+SIZE\b.*|\s+COMPRESSED\b.*|\s+KEEP\b.*|\s+DELETE\b.*|\s+INCLUDE\b.*|(?:\s+SKIP\s+(?:READONLY|OFFLINE|INACCESSIBLE))+\b.*|\s+NOT\s+BACKED\s+UP\s+SINCE\s+TIME\b.*|\s+NOT\s+BACKED\s+UP\s+\d+\s+TIMES\b.*|)$/i,
                                                                   command: new BackupCommand('datafile')   },
      { pattern: /^BACKUP SPFILE(.*)$/i,                           command: new BackupCommand('spfile')     },
      { pattern: /^(BACKUP (?:RECOVERY (?:AREA|FILES)|DB_RECOVERY_FILE_DEST)(?:\s.*)?)$/i,   command: new BackupCommand('recoveryArea') },
      { pattern: new RegExp(`^BACKUP BACKUPSET (ALL|\\d+(?:\\s*,\\s*\\d+)*|FROM TAG (?:'[^']+'|"[^"]+"|[\\w$#]+)|COMPLETED\\s+(?:(?:AFTER|BEFORE)\\s+${QUOTED_TEXT}|BETWEEN\\s+${QUOTED_TEXT}\\s+AND\\s+${QUOTED_TEXT}))((?:\\s+(?:NOT BACKED UP \\d+ TIMES|DELETE INPUT|FORMAT\\s+${QUOTED_TEXT}|TO DESTINATION\\s+${QUOTED_TEXT}))*)$`, 'i'), command: new BackupCommand('backupsets') },
      { pattern: /^BACKUP COPY OF DATABASE(.*)$/i,                 command: new BackupCommand('copyOfDatabase') },
      { pattern: /^BACKUP COPY OF DATAFILE (\d+(?:\s*,\s*\d+)*)(.*)$/i, command: new BackupCommand('copyOfDatafile') },
      { pattern: /^BACKUP COPY OF TABLESPACE ([\w$#]+(?:\s*,\s*[\w$#]+)*)(.*)$/i, command: new BackupCommand('copyOfTablespace') },
      { pattern: /^BACKUP DATAFILECOPY ALL(.*)$/i,                 command: new BackupCommand('datafilecopyAll') },
      { pattern: /^BACKUP DATAFILECOPY '([^']+)'(.*)$/i,           command: new BackupCommand('datafilecopyName') },
      { pattern: /^BACKUP CONTROLFILECOPY ALL(.*)$/i,              command: new BackupCommand('controlfilecopyAll') },
      // RESTORE CONTROLFILE / SPFILE — précédent les autres RESTORE pour ne pas
      // matcher la pattern DATABASE accidentellement
      { pattern: /^RESTORE CONTROLFILE((?: TO '[^']+')?(?: FROM (?:AUTOBACKUP|'[^']+'))?(?: (?:RECOVERY AREA|DB_RECOVERY_FILE_DEST) '[^']+'| DB_(?:UNIQUE_)?NAME '[^']+')*(?: UNTIL (?:SCN \d+|RESTORE POINT (?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)))?(?: VALIDATE| PREVIEW)?)$/i, command: new RestoreSystemCommand('controlfile') },
      { pattern: /^RESTORE SPFILE((?: TO (?:PFILE )?'[^']+')?(?: FROM (?:AUTOBACKUP|'[^']+'))?(?: (?:RECOVERY AREA|DB_RECOVERY_FILE_DEST) '[^']+'| DB_(?:UNIQUE_)?NAME '[^']+')*(?: UNTIL (?:SCN \d+|RESTORE POINT (?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)))?(?: VALIDATE| PREVIEW)?)$/i,       command: new RestoreSystemCommand('spfile') },
      { pattern: /^FLASHBACK DATABASE TO (BEFORE RESETLOGS|(?:BEFORE )?(?:SCN \d+|TIME (?:'[^']*'|"[^"]*")|SEQUENCE \d+(?: THREAD \d+)?|RESTORE POINT (?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*))(?: PREVIEW(?: SUMMARY)?| VALIDATE HEADER)?)$/i, command: new FlashbackCommand() },
      { pattern: new RegExp(`^RESTORE ARCHIVELOG ((?:ALL|FROM SEQUENCE \\d+(?: UNTIL SEQUENCE \\d+)?|UNTIL SEQUENCE \\d+|SEQUENCE \\d+|${ARCHIVED_LOG_TIME_OR_LIKE_PATTERN})(?: THREAD \\d+)?|${ARCHIVED_LOG_SCN_RANGE_PATTERN})((?: (?:VALIDATE|PREVIEW(?: SUMMARY| RECALL)?(?: RECALL)?))*)$`, 'i'), command: new RestoreArchivelogCommand() },
      { pattern: /^RESTORE (DATABASE)(?:\s+(.*))?$/i,     command: new RestoreCommand() },
      { pattern: /^RESTORE (TABLESPACE) ([^\s,]+(?:\s*,\s*[^\s,]+)*)(?:\s+(.*))?$/i, command: new RestoreCommand() },
      { pattern: /^RESTORE (DATAFILE) (\d+(?:\s*,\s*\d+)*)(?:\s+(.*))?$/i,   command: new RestoreCommand() },
      { pattern: /^RECOVER (DATABASE)(?:\s+(.*))?$/i,        command: new RecoverCommand() },
      { pattern: /^RECOVER (TABLESPACE) ([^\s,]+(?:\s*,\s*[^\s,]+)*)(?:\s+(.*))?$/i, command: new RecoverCommand() },
      { pattern: /^RECOVER (DATAFILE) (\d+(?:\s*,\s*\d+)*)(?:\s+(.*))?$/i,   command: new RecoverCommand() },
      { pattern: /^LIST RESTORE POINT (ALL|'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)$/i,    command: new ListBackupCommand('RESTORE_POINT') },
      { pattern: /^LIST EXPIRED COPY$/i,         command: new ListBackupCommand('EXPIRED_COPY') },
      { pattern: /^LIST EXPIRED COPY(?: OF (DATABASE|DATAFILE \d+|TABLESPACE \S+|CONTROLFILE))? RECOVERABLE$/i, command: new ListBackupCommand('EXPIRED_COPY_RECOVERABLE') },
      { pattern: new RegExp(`^LIST DATAFILECOPY (${DATAFILE_COPY_NAMES}|LIKE ${QUOTED_NAME})$`, 'i'), command: new ListBackupCommand('DATAFILECOPY_NAMED') },
      { pattern: /^LIST EXPIRED DATAFILECOPY ALL$/i, command: new ListBackupCommand('EXPIRED_DATAFILECOPY') },
      { pattern: /^LIST RAFTLOG ALL$/i, command: new ListBackupCommand('RAFTLOG') },
      { pattern: /^LIST DATAFILECOPY TAG ('[^']*')$/i, command: new ListBackupCommand('DATAFILECOPY_TAG') },
      { pattern: /^LIST EXPIRED EXPIRED\b.*$/i, command: new ListBackupCommand('RAFTLOG') },
      { pattern: /^LIST PREPLUGIN BACKUP\b.*$/i, command: new ListBackupCommand('RAFTLOG') },
      { pattern: /^LIST FOREIGN ARCHIVELOG ALL$/i, command: new ListBackupCommand('FOREIGN_ARCHIVELOG') },
      { pattern: /^LIST BACKUP OF PLUGGABLE DATABASE (\S+)$/i, command: new ListBackupCommand('PLUGGABLE') },
      { pattern: new RegExp(`^LIST BACKUP (OF (?:${LIST_BACKUP_SCOPE})) (COMPLETED (?:BEFORE|AFTER|BETWEEN) .+)$`, 'i'), command: new ListBackupFilteredCommand('DETAIL') },
      { pattern: /^LIST BACKUP LIKE '[^']*'$/i, command: new ListBackupCommand('LIKE_REFUSED') },
      { pattern: new RegExp(`^LIST COPY(?: (OF (?:DATABASE|DATAFILE \\d+|TABLESPACE [A-Za-z_][\\w$#]*|CONTROLFILE)))?( RECOVERABLE)?((?: (?:TAG (?:'[^']*'|"[^"]*"|[A-Za-z_][\\w$#]*)|LIKE '[^']*'|COMPLETED (?:(?:BEFORE|AFTER) (?:'[^']*'|"[^"]*")|BETWEEN (?:'[^']*'|"[^"]*") AND (?:'[^']*'|"[^"]*"))))+)( RECOVERABLE)?$`, 'i'), command: new ListBackupCommand('COPY_FILTERED') },
      { pattern: new RegExp(`^LIST COPY OF ARCHIVELOG (?:ALL|FROM SEQUENCE \\d+)( TAG (?:'[^']*'|"[^"]*"|[A-Za-z_][\\w$#]*))( RECOVERABLE)?$`, 'i'), command: new ListBackupCommand('ARCHIVELOG_COPY_TAGGED') },
      { pattern: /^LIST BACKUP SUMMARY$/i,       command: new ListBackupCommand('SUMMARY') },
      { pattern: new RegExp(`^LIST BACKUP (OF (?:${LIST_BACKUP_SCOPE})) SUMMARY$`, 'i'),        command: new ListBackupFilteredCommand('SUMMARY') },
      { pattern: new RegExp(`^LIST BACKUP (OF (?:${LIST_BACKUP_SCOPE})) TAG '([^']+)'$`, 'i'),    command: new ListBackupFilteredCommand('DETAIL') },
      { pattern: new RegExp(`^LIST BACKUP (OF ARCHIVELOG ${ARCHIVED_LOG_RANGE_PATTERN}) TAG '([^']+)'$`, 'i'), command: new ListBackupFilteredCommand('DETAIL') },
      { pattern: /^LIST BACKUP$/i,               command: new ListBackupCommand('DETAIL') },
      { pattern: /^LIST BACKUP (COMPLETED\s+.+)$/i, command: new ListBackupCommand('DETAIL') },
      { pattern: /^LIST BACKUP BY FILE$/i,                                   command: new ListBackupCommand('BY_FILE') },
      { pattern: new RegExp(`^LIST BACKUP OF (${LIST_BACKUP_SCOPE.replace('ARCHIVELOG ALL', `ARCHIVELOG ${ARCHIVED_LOG_RANGE_PATTERN}`)})$`, 'i'), command: new ListBackupCommand('OF') },
      { pattern: /^LIST FAILURE( .*)?$/i,            command: new ListFailureCommand() },
      { pattern: /^ADVISE FAILURE( .*)?$/i,          command: new AdviseFailureCommand() },
      { pattern: /^REPAIR FAILURE((?: USING ADVISE OPTION \d+)?(?: PREVIEW| NOPROMPT)?)$/i, command: new RepairFailureCommand() },
      { pattern: /^CHANGE FAILURE( (?:ALL|CRITICAL|HIGH|LOW|UNKNOWN|\d+(?:\s*,\s*\d+)*)(?: EXCLUDE FAILURE \d+(?:\s*,\s*\d+)*)?) (CLOSED|PRIORITY (?:HIGH|LOW))(?: NOPROMPT)?$/i, command: new ChangeFailureCommand() },
      { pattern: new RegExp(`^LIST ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN}${ARCHIVED_LOG_FILTER_PATTERN}|${ARCHIVED_LOG_TIME_OR_LIKE_PATTERN})$`, 'i'), command: new ListBackupCommand('ARCHIVELOG') },
      { pattern: /^LIST EXPIRED BACKUP(?:\s+(SUMMARY))?$/i,       command: new ListBackupCommand('EXPIRED') },
      { pattern: new RegExp(`^LIST EXPIRED (ARCHIVELOG ${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new ListBackupCommand('EXPIRED') },
      { pattern: new RegExp(`^LIST COPY(?:\\s+OF\\s+(DATABASE|DATAFILE\\s+\\d+|TABLESPACE\\s+\\S+|CONTROLFILE|ARCHIVELOG ${ARCHIVED_LOG_RANGE_PATTERN}))?$`, 'i'), command: new ListBackupCommand('COPY') },
      { pattern: new RegExp(`^LIST COPY(?:\\s+OF\\s+(DATABASE|DATAFILE\\s+\\d+|TABLESPACE\\s+\\S+|CONTROLFILE|ARCHIVELOG ${ARCHIVED_LOG_RANGE_PATTERN}))?\\s+RECOVERABLE$`, 'i'), command: new ListBackupCommand('COPY_RECOVERABLE') },
      { pattern: /^LIST BACKUP TAG '?([^'\s]+)'?$/i, command: new ListBackupCommand('TAG') },
      { pattern: /^LIST BACKUPSET (\d+(?:\s*,\s*\d+)*)$/i, command: new ListBackupCommand('BACKUPSET') },
      { pattern: /^LIST INCARNATION(?:\s+OF DATABASE(?:\s+(?:'([^']*)'|"([^"]*)"|([A-Za-z_][\w$#]*)))?)?$/i, command: new ListBackupCommand('INCARNATION') },
      // VALIDATE (12c+) — distinct from BACKUP VALIDATE
      { pattern: /^VALIDATE CHECK LOGICAL DATABASE$/i,     command: new ValidateCommand('DATABASE', true) },
      { pattern: /^VALIDATE CHECK LOGICAL TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*)$/i, command: new ValidateCommand('TABLESPACE', true) },
      { pattern: /^VALIDATE CHECK LOGICAL DATAFILE (\d+(?:\s*,\s*\d+)*)$/i,   command: new ValidateCommand('DATAFILE', true) },
      { pattern: /^VALIDATE CHECK LOGICAL BACKUPSET (\d+)$/i,  command: new ValidateCommand('BACKUPSET', true) },
      { pattern: /^VALIDATE CURRENT CONTROLFILE$/i,          command: new ValidateCommand('CONTROLFILE') },
      { pattern: /^VALIDATE SPFILE$/i,                        command: new ValidateCommand('SPFILE') },
      { pattern: /^VALIDATE DATAFILECOPY ALL$/i,              command: new ValidateCommand('DATAFILECOPY') },
      { pattern: /^VALIDATE DATAFILECOPY '([^']+)'$/i,        command: new ValidateCommand('DATAFILECOPY') },
      { pattern: /^VALIDATE COPY OF DATAFILE (\d+)$/i,        command: new ValidateCommand('COPY_OF_DATAFILE') },
      { pattern: /^VALIDATE COPY OF TABLESPACE (\S+)$/i,      command: new ValidateCommand('COPY_OF_TABLESPACE') },
      { pattern: /^VALIDATE DATABASE(?: ROOT)?$/i,            command: new ValidateCommand('DATABASE') },
      { pattern: /^VALIDATE DATABASE SKIP (INACCESSIBLE|READONLY|OFFLINE)$/i, command: new ValidateCommand('DATABASE') },
      { pattern: /^VALIDATE PLUGGABLE DATABASE ('[^']*'|"[^"]*"|(?!ROOT$)[A-Za-z_][\w$#]*)$/i, command: new ValidateCommand('PLUGGABLE') },
      { pattern: /^VALIDATE COPY OF DATABASE$/i,          command: new ValidateCommand('COPY_OF_DATABASE') },
      { pattern: /^VALIDATE CONTROLFILECOPY ALL$/i,       command: new ValidateCommand('CONTROLFILECOPY') },
      { pattern: /^VALIDATE CONTROLFILECOPY '([^']+)'$/i, command: new ValidateCommand('CONTROLFILECOPY') },
      { pattern: /^(VALIDATE ARCHIVELOG ALL)$/i,          command: new ValidateCommand('ARCHIVELOG') },
      { pattern: /^(VALIDATE (?:RECOVERY AREA|DB_RECOVERY_FILE_DEST))$/i, command: new ValidateCommand('RECOVERY_AREA') },
      { pattern: /^(VALIDATE RECOVERY FILES)$/i,          command: new ValidateCommand('RECOVERY_FILES') },
      { pattern: /^VALIDATE TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*)$/i,          command: new ValidateCommand('TABLESPACE') },
      { pattern: /^VALIDATE TABLESPACE ([^\s,]+(?:\s*,\s*[^\s,]+)*) SKIP (INACCESSIBLE|READONLY|OFFLINE)$/i, command: new ValidateCommand('TABLESPACE') },
      { pattern: /^VALIDATE DATAFILE (\d+) BLOCK (\d+(?:\s*,\s*\d+)*)$/i, command: new ValidateCommand('DATAFILE_BLOCK') },
      { pattern: /^VALIDATE DATAFILE (\d+(?:\s*,\s*\d+)*)$/i,            command: new ValidateCommand('DATAFILE') },
      { pattern: /^VALIDATE DATAFILE (\d+(?:\s*,\s*\d+)*) SECTION SIZE (\d+(?:\s*[KMG])?)$/i, command: new ValidateCommand('DATAFILE') },
      { pattern: /^VALIDATE BACKUPSET (\d+)$/i,           command: new ValidateCommand('BACKUPSET') },
      { pattern: /^REPORT SCHEMA(?:\s+(AT\s+(?:TIME|SCN|SEQUENCE)\s+.+))?$/i, command: new ReportCommand('SCHEMA') },
      { pattern: /^REPORT NEED BACKUP(?:\s+(.+))?$/i,                                 command: new ReportCommand('NEED_BACKUP') },
      { pattern: /^REPORT OBSOLETE(?:\s+(.+))?$/i,                                    command: new ReportCommand('OBSOLETE') },
      { pattern: /^REPORT UNRECOVERABLE(?: DATABASE)?$/i, command: new ReportCommand('UNRECOVERABLE') },
      { pattern: /^REPORT UNRECOVERABLE ((?:TABLESPACE|DATAFILE) \S.*)$/i, command: new ReportCommand('UNRECOVERABLE') },
      { pattern: /^CROSSCHECK BACKUP$/i,         command: new CrosscheckCommand() },
      { pattern: /^CROSSCHECK BACKUP\s+((?:(?:OF (?:DATABASE|ARCHIVELOG ALL|CONTROLFILE|DATAFILE \d+|TABLESPACE \S+)|TAG '[^']+'|COMPLETED (?:BEFORE|AFTER|BETWEEN) '[^']+'(?: AND '[^']+')?)\s*)+)$/i, command: new CrosscheckSelectionCommand('FILTER') },
      { pattern: /^CROSSCHECK BACKUPSET (\d+(?:\s*,\s*\d+)*)$/i, command: new CrosscheckSelectionCommand('BACKUPSET') },
      { pattern: /^CROSSCHECK BACKUPPIECE '([^']+)'$/i, command: new CrosscheckSelectionCommand('BACKUPPIECE') },
      { pattern: new RegExp(`^CROSSCHECK (?:COPY OF )?ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN}|${ARCHIVED_LOG_TIME_OR_LIKE_PATTERN})$`, 'i'), command: new CrosscheckSelectionCommand('ARCHIVELOG') },
      { pattern: /^CROSSCHECK COPY (OF (?:DATAFILE \d+|TABLESPACE \S+))$/i, command: new CrosscheckSelectionCommand('COPY') },
      { pattern: /^CROSSCHECK COPY OF CONTROLFILE(?:\s+TAG\s+'?([^'\s]+)'?)?(?:\s+(COMPLETED\s+(?:BEFORE|AFTER|BETWEEN)\s+.+))?$/i, command: new CrosscheckSelectionCommand('CONTROLFILE_COPY') },
      { pattern: /^CROSSCHECK COPY OF SPFILE$/i, command: new CrosscheckSelectionCommand('COPY_SPFILE') },
      { pattern: /^CROSSCHECK COPY\s+(COMPLETED\s+(?:BEFORE|AFTER|BETWEEN)\s+.+)$/i, command: new CrosscheckSelectionCommand('COPY_COMPLETED') },
      { pattern: /^CROSSCHECK CONTROLFILECOPY\s+TAG\s+'?([^'\s]+)'?$/i, command: new CrosscheckSelectionCommand('CONTROLFILECOPY_TAG') },
      { pattern: /^CROSSCHECK CONTROLFILECOPY\s+'([^']+)'$/i, command: new CrosscheckSelectionCommand('CONTROLFILECOPY_NAME') },
      { pattern: /^CROSSCHECK COPY\s+TAG\s+'?([^'\s]+)'?$/i, command: new CrosscheckSelectionCommand('COPY_TAG') },
      { pattern: /^DELETE (?:NOPROMPT )?EXPIRED BACKUP$/i,           command: new DeleteCommand('EXPIRED') },
      { pattern: new RegExp(`^DELETE (?:NOPROMPT )?EXPIRED ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new DeleteCommand('EXPIRED_ARCHIVELOG') },
      { pattern: /^DELETE (?:NOPROMPT )?COPY(?:\s+(OF (?:DATAFILE \d+|TABLESPACE \S+|CONTROLFILE)(?: TAG '[^']+')?|TAG '[^']+'))?$/i, command: new DeleteCommand('COPY') },
      { pattern: /^DELETE (?:NOPROMPT )?EXPIRED COPY(?:\s+(OF (?:DATAFILE \d+|TABLESPACE \S+|CONTROLFILE)(?: TAG '[^']+')?|TAG '[^']+'))?$/i, command: new DeleteCommand('EXPIRED_COPY') },
      { pattern: new RegExp(`^DELETE (?:NOPROMPT )?COPY OF ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new DeleteCommand('ARCHIVELOG') },
      { pattern: new RegExp(`^DELETE FORCE (?:NOPROMPT )?COPY OF ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new DeleteCommand('ARCHIVELOG', false, false, true) },
      { pattern: /^DELETE (?:NOPROMPT )?OBSOLETE(?:\s+(.+))?$/i,     command: new DeleteCommand('OBSOLETE') },
      { pattern: /^DELETE (?:NOPROMPT )?BACKUP TAG '([^']+)'$/i,     command: new DeleteCommand('BY_TAG') },
      { pattern: /^DELETE (?:NOPROMPT )?BACKUPSET ([\d, ]+)$/i,       command: new DeleteCommand('BY_BSKEY') },
      { pattern: /^DELETE (?:NOPROMPT )?BACKUP (COMPLETED\s+.+)$/i, command: new DeleteCommand('COMPLETED') },
      { pattern: /^DELETE (?:NOPROMPT )?BACKUP$/i,                    command: new DeleteCommand('ALL') },
      { pattern: new RegExp(`^DELETE (?:NOPROMPT )?ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new DeleteCommand('ARCHIVELOG') },
      { pattern: new RegExp(`^DELETE FORCE (?:NOPROMPT )?ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN})$`, 'i'), command: new DeleteCommand('ARCHIVELOG', false, false, true) },
      { pattern: /^SHOW ALL$/i,                       command: new ShowCommand('ALL') },
      { pattern: /^SHOW RETENTION POLICY$/i,          command: new ShowCommand('RETENTION_POLICY') },
      { pattern: /^SHOW DEFAULT DEVICE TYPE$/i,       command: new ShowCommand('DEFAULT_DEVICE_TYPE') },
      { pattern: /^SHOW CONTROLFILE AUTOBACKUP$/i,    command: new ShowCommand('CONTROLFILE_AUTOBACKUP') },
      { pattern: /^SHOW CONTROLFILE AUTOBACKUP FORMAT$/i,   command: new ShowCommand('CONTROLFILE_AUTOBACKUP_FORMAT') },
      { pattern: /^SHOW BACKUP OPTIMIZATION$/i,       command: new ShowCommand('BACKUP_OPTIMIZATION') },
      { pattern: /^SHOW DEVICE TYPE$/i,               command: new ShowCommand('DEVICE_TYPE') },
      { pattern: /^SHOW DATAFILE BACKUP COPIES$/i,    command: new ShowCommand('DATAFILE_BACKUP_COPIES') },
      { pattern: /^SHOW ARCHIVELOG BACKUP COPIES$/i,  command: new ShowCommand('ARCHIVELOG_BACKUP_COPIES') },
      { pattern: /^SHOW MAXSETSIZE$/i,                command: new ShowCommand('MAXSETSIZE') },
      { pattern: /^SHOW ENCRYPTION FOR DATABASE$/i,   command: new ShowCommand('ENCRYPTION_FOR_DATABASE') },
      { pattern: /^SHOW ENCRYPTION FOR TABLESPACE$/i, command: new ShowCommand('ENCRYPTION_FOR_TABLESPACE') },
      { pattern: /^SHOW ENCRYPTION USING$/i,          command: new ShowCommand('ENCRYPTION_ALGORITHM') },
      { pattern: /^SHOW COMPRESSION USING$/i,         command: new ShowCommand('COMPRESSION_ALGORITHM') },
      { pattern: /^SHOW AUXILIARY CHANNEL(?:\s+FOR DEVICE TYPE (?:DISK|SBT))?$/i, command: new ShowCommand('AUXILIARY_CHANNEL') },
      { pattern: /^SHOW ENCRYPTION ALGORITHM$/i,      command: new ShowCommand('ENCRYPTION_ALGORITHM') },
      { pattern: /^SHOW COMPRESSION ALGORITHM$/i,     command: new ShowCommand('COMPRESSION_ALGORITHM') },
      { pattern: /^SHOW SNAPSHOT CONTROLFILE NAME$/i,      command: new ShowCommand('SNAPSHOT_CONTROLFILE') },
      { pattern: /^SHOW EXCLUDE$/i,                   command: new ShowCommand('EXCLUDE') },
      { pattern: /^SHOW AUXNAME$/i,                   command: new ShowCommand('AUXNAME') },
      { pattern: /^SHOW DB_UNIQUE_NAME$/i,            command: new ShowCommand('DB_UNIQUE_NAME') },
      { pattern: /^SHOW ARCHIVELOG DELETION POLICY$/i, command: new ShowCommand('ARCHIVELOG_DELETION_POLICY') },
      { pattern: /^SHOW CHANNEL(?:\s+FOR DEVICE TYPE (DISK|SBT))?$/i, command: new ShowCommand('CHANNEL') },
      { pattern: /^CHANGE ARCHIVELOG ALL CROSSCHECK$/i, command: new CrosscheckCommand('ARCHIVELOG') },
      { pattern: new RegExp(`^CHANGE ARCHIVELOG (${ARCHIVED_LOG_RANGE_PATTERN}) (UNAVAILABLE|AVAILABLE)$`, 'i'), command: new ChangeArchivelogStatusCommand() },
      { pattern: /^CHANGE COPY (ALL|OF DATAFILE \d+|OF TABLESPACE \S+|OF CONTROLFILE|TAG '[^']+') (UNAVAILABLE|AVAILABLE)$/i, command: new ChangeCopyStatusCommand() },
      { pattern: /^CROSSCHECK COPY$/i,                command: new CrosscheckCommand('COPY') },
      { pattern: new RegExp(`^CROSSCHECK DATAFILECOPY (${DATAFILE_COPY_CHOICE})(?: DEVICE TYPE DISK)?$`, 'i'), command: new CrosscheckSelectionCommand('DATAFILECOPY') },
      { pattern: /^CROSSCHECK (?:DATAFILECOPY ALL|COPY OF DATABASE)$/i,    command: new CrosscheckCommand('DATAFILECOPY') },
      { pattern: /^HELP$/i,                      command: new HelpCommand() },
      // CONFIGURE — capture the everything after the keyword in args[0]
      { pattern: /^CONFIGURE (.+)$/i,            command: new ConfigureCommand() },
      // Explicit channels (inside RUN blocks)
      { pattern: /^ALLOCATE CHANNEL (\S+) DEVICE TYPE (DISK|SBT)(?:\s+(.*))?$/i,          command: new AllocateChannelCommand() },
      { pattern: /^ALLOCATE AUXILIARY CHANNEL (\S+) DEVICE TYPE (DISK|SBT)(?:\s+(.*))?$/i, command: new AllocateChannelCommand() },
      { pattern: /^RELEASE CHANNEL (\S+)$/i,                                              command: new ReleaseChannelCommand() },
      // Manual catalog registration (DEF-RMAN-16)
      { pattern: /^@@?\s*(\S+)$/i, command: new ScriptFileCommand() },
      { pattern: /^SEND\s+(?:((?:DEVICE TYPE \S+|CHANNEL \S+))\s+)?('[^']*')$/i, command: new SendCommand() },
      { pattern: /^DEBUG OFF$/i, command: new DebugOffCommand() },
      { pattern: /^CONVERT DATAFILE ('[^']+'(?:\s*,\s*'[^']+')*)(?:\s+(?:FROM PLATFORM '[^']+'|FORMAT '[^']+'|DB_FILE_NAME_CONVERT\s*\([^)]*\)))*$/i, command: new ConvertCommand('DATAFILE') },
      { pattern: /^CONVERT TABLESPACE (\S+(?:\s*,\s*\S+)*) TO PLATFORM '[^']+'(?:\s+(?:FORMAT '[^']+'|DB_FILE_NAME_CONVERT\s*\([^)]*\)|PARALLELISM \d+))*$/i, command: new ConvertCommand('TABLESPACE') },
      { pattern: /^CONVERT DATABASE NEW DATABASE '[^']+' TO PLATFORM '[^']+'(?:\s+(?:FORMAT '[^']+'|DB_FILE_NAME_CONVERT\s*\([^)]*\)|PARALLELISM \d+))*$/i, command: new ConvertCommand('DATABASE') },
      { pattern: /^CATALOG DATAFILECOPY (.+)$/i, command: new CatalogCommand('DATAFILECOPY') },
      { pattern: /^CATALOG CONTROLFILECOPY (.+)$/i, command: new CatalogCommand('CONTROLFILECOPY') },
      { pattern: /^CATALOG BACKUPPIECE (.+)$/i,  command: new CatalogCommand('BACKUPPIECE')  },
      { pattern: /^CATALOG ARCHIVELOG (.+)$/i,   command: new CatalogCommand('ARCHIVELOG')   },
      { pattern: /^CATALOG START WITH ('[^']+')( NOPROMPT)?$/i, command: new CatalogCommand('START_WITH') },
      { pattern: /^CATALOG (?:RECOVERY AREA|DB_RECOVERY_FILE_DEST)( NOPROMPT)?$/i, command: new CatalogCommand('RECOVERY_AREA') },
      // DUPLICATE DATABASE (DEF-RMAN-17) — wide pattern catches every Oracle clause
      { pattern: /^DUPLICATE (?:TARGET )?DATABASE TO (\S+)(?:\s+(.*))?$/i, command: new DuplicateCommand() },
      { pattern: /^DUPLICATE (?:TARGET )?DATABASE FOR STANDBY(?:\s+(.+))?$/i, command: new DuplicateCommand('STANDBY') },
      // CHANGE BACKUP|BACKUPSET: status and keep attributes; DELETE and UNCATALOG go through the confirmation of DELETE
      { pattern: /^CHANGE COPY (OF (?:DATAFILE \d+|TABLESPACE \S+)) DELETE$/i,    command: new DeleteCommand('COPY') },
      { pattern: /^CHANGE COPY (OF (?:DATAFILE \d+|TABLESPACE \S+)) UNCATALOG$/i, command: new DeleteCommand('COPY', true) },
      { pattern: new RegExp(`^CHANGE DATAFILECOPY (${DATAFILE_COPY_CHOICE}) DELETE$`, 'i'), command: new DeleteCommand('COPY', false, true) },
      { pattern: new RegExp(`^CHANGE DATAFILECOPY (${DATAFILE_COPY_CHOICE}) UNCATALOG$`, 'i'), command: new DeleteCommand('COPY', true, true) },
      { pattern: new RegExp(`^CHANGE DATAFILECOPY (${DATAFILE_COPY_CHOICE}) CROSSCHECK$`, 'i'), command: new CrosscheckSelectionCommand('DATAFILECOPY') },
      { pattern: new RegExp(`^CHANGE DATAFILECOPY (${DATAFILE_COPY_CHOICE}) (UNAVAILABLE|AVAILABLE)$`, 'i'), command: new ChangeCopyStatusCommand(true) },
      { pattern: new RegExp(`^DELETE (?:NOPROMPT )?DATAFILECOPY (${DATAFILE_COPY_CHOICE})(?: DEVICE TYPE DISK)?$`, 'i'), command: new DeleteCommand('COPY', false, true) },
      { pattern: new RegExp(`^DELETE (?:NOPROMPT )?EXPIRED DATAFILECOPY (${DATAFILE_COPY_CHOICE})(?: DEVICE TYPE DISK)?$`, 'i'), command: new DeleteCommand('EXPIRED_COPY', false, true) },
      { pattern: /^CHANGE BACKUPPIECE ('[^']+') UNCATALOG$/i,       command: new UncatalogByNameCommand('BACKUPPIECE') },
      { pattern: /^CHANGE ARCHIVELOG ('[^']+') UNCATALOG$/i,        command: new UncatalogByNameCommand('ARCHIVELOG') },
      { pattern: /^CHANGE ARCHIVELOG ALL UNCATALOG$/i,              command: new UncatalogByNameCommand('ARCHIVELOG_ALL') },
      { pattern: /^CHANGE CONTROLFILECOPY ('[^']+') UNCATALOG$/i,   command: new UncatalogByNameCommand('CONTROLFILECOPY') },
      { pattern: /^CHANGE BACKUPSET (\d+(?:\s*,\s*\d+)*) DELETE$/i,   command: new DeleteCommand('BY_BSKEY') },
      { pattern: /^CHANGE BACKUPSET (\d+(?:\s*,\s*\d+)*) UNCATALOG$/i, command: new DeleteCommand('BY_BSKEY', true) },
      { pattern: /^CHANGE BACKUP TAG '([^']+)' DELETE$/i,                command: new DeleteCommand('BY_TAG') },
      { pattern: /^CHANGE BACKUP TAG '([^']+)' UNCATALOG$/i,             command: new DeleteCommand('BY_TAG', true) },
      { pattern: /^CHANGE (BACKUPPIECE \d+(?:\s*,\s*\d+)*)\s+(UNAVAILABLE|AVAILABLE)$/i, command: new ChangeCommand() },
      { pattern: /^CHANGE (BACKUPSET \d+(?:\s*,\s*\d+)*|BACKUP(?:\s+(?:TAG '[^']+'|OF (?:DATABASE|TABLESPACE \S+|DATAFILE \d+)|COMPLETED (?:BEFORE|AFTER) '[^']+'))*)\s+(UNAVAILABLE|AVAILABLE|NOKEEP|KEEP FOREVER|KEEP UNTIL TIME '[^']+')$/i, command: new ChangeCommand() },
      // SET NEWNAME (RUN-block binding consumed by RESTORE / DUPLICATE)
      { pattern: /^SET NEWNAME FOR DATAFILE (\d+) TO ('[^']+')$/i,  command: new SetCommand('NEWNAME') },
      { pattern: /^SET NEWNAME FOR TABLESPACE (\S+) TO ('[^']+')$/i,  command: new SetCommand('NEWNAME_TABLESPACE') },
      { pattern: /^SET NEWNAME FOR DATABASE TO ('[^']+')$/i,  command: new SetCommand('NEWNAME_DATABASE') },
      // SET UNTIL — PITR precursor inherited by later RESTORE/RECOVER in
      // the same RUN block
      { pattern: /^HOST(?:\s+('[^']*'|"[^"]*"))?$/i,                             command: new HostCommand() },
      { pattern: /^SWITCH DATABASE TO COPY$/i,                            command: new SwitchCommand('DATABASE') },
      { pattern: /^SWITCH TABLESPACE (\S+) TO COPY$/i,                       command: new SwitchCommand('TABLESPACE') },
      { pattern: /^SWITCH DATAFILE (\d+) TO COPY$/i,                         command: new SwitchCommand('DATAFILE') },
      { pattern: /^SET DBID\s+(\d+)$/i,                                   command: new SetCommand('DBID') },
      { pattern: /^SET COMMAND ID TO (?:'([^']*)'|"([^"]*)")$/i,               command: new SetCommand('COMMAND_ID') },
      { pattern: /^SET NUMWIDTH\s+(\d+)$/i,                              command: new SetCommand('NUMWIDTH') },
      { pattern: /^SET BACKUP COPIES\s+(\d+)$/i,                         command: new SetCommand('BACKUP_COPIES') },
      { pattern: /^SET ARCHIVELOG DESTINATION TO '([^']*)'$/i,           command: new SetCommand('ARCHIVELOG_DESTINATION') },
      { pattern: /^SET AUTOLOCATE (ON|OFF)$/i,                           command: new SetCommand('AUTOLOCATE') },
      { pattern: /^SET NOCFAU$/i,                                        command: new SetCommand('NOCFAU') },
      { pattern: /^SET DECRYPTION IDENTIFIED BY\s+(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)(?:\s*,\s*(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*))*$/i, command: new SetCommand('DECRYPTION') },
      { pattern: /^SET ENCRYPTION(?=\s+\S)(?:\s+(?:ON|OFF))?(?:\s+IDENTIFIED BY\s+(?:'[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)(?:\s+ONLY)?)?(?:\s+FOR ALL TABLESPACES)?(?:\s+ALGORITHM\s+'[^']*')?$/i, command: new SetCommand('ENCRYPTION') },
      { pattern: /^SET ECHO (ON|OFF)$/i,                                  command: new SetCommand('ECHO') },
      { pattern: /^SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE (?:DISK|SBT) TO '([^']+)'$/i, command: new SetCommand('AUTOBACKUP_FORMAT') },
      { pattern: /^SET MAXCORRUPT FOR DATAFILE (\d+) TO (\d+)$/i,    command: new SetCommand('MAXCORRUPT') },
      { pattern: /^SET UNTIL (SCN|TIME|SEQUENCE)\s+(.+)$/i,              command: new SetCommand('UNTIL') },
      { pattern: /^SET UNTIL RESTORE POINT\s+('[^']*'|"[^"]*"|[A-Za-z_][\w$#]*)$/i, command: new SetCommand('UNTIL_RESTORE_POINT') },
      // RESYNC CATALOG — recopie le repertoire du fichier de controle
      // dans la base de catalogue que CONNECT CATALOG a resolue.
      { pattern: /^RESYNC CATALOG$/i,                               command: new ResyncCatalogCommand() },
    );
  }
}
