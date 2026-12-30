/**
 * SQLPlusSession — Simulates the Oracle SQL*Plus command-line interface.
 *
 * Handles:
 *   - SQL> prompt with multi-line input (terminated by ;)
 *   - SET commands (LINESIZE, PAGESIZE, SERVEROUTPUT, TIMING, FEEDBACK, etc.)
 *   - SHOW commands (USER, PARAMETER, SGA, ALL, ERRORS)
 *   - DESC[RIBE] table
 *   - CONNECT username/password
 *   - EXIT / QUIT
 *   - HELP
 *   - Column-formatted output with headers and separators
 *   - / (re-execute last statement)
 *   - @ and START (run a script from the device VFS, SET ECHO honored)
 *   - SPOOL (real capture written through the injected SqlPlusFileIO)
 *   - PROMPT, ACCEPT (simulated)
 */


import { asTypeInstance } from '../functions/TypeInstance';
import { noteRowsBeforeFailure, rowsBeforeFailure, rowsDeliveredBefore } from '../../engine/executor/FetchedBeforeFailure';
import { printedLinesOfFailure } from '../plsql/DbmsOutputBuffer';
import { CSV_MARKUP_OFF, csvText, describeCsvMarkup, parseMarkup, type CsvMarkup } from './SqlPlusMarkup';
import { PasswordDialog } from './PasswordDialog';
import { ReportPosition } from './ReportPosition';
import { spelledName, writtenName } from '../naming/QuotedNames';
import type { StartupOutcome } from '../security/audit/InstanceLifecycleAudit';
import { getSqlPlusColumnWidthMode } from '@/store/sqlPlusColumnWidthMode';
import { PARAMETER_NAME_LENGTH, PARAMETER_TYPE_NAME_LENGTH, PARAMETER_TYPE_NAMES, PARAMETER_VALUE_LENGTH, paramType, effectiveParameterValues, parameterBytes, parameterDisplay } from '../views/_params';
import { hostBannerTime, hostNowDate, hostNowMs, withHostClock, type OracleHostClock } from '../time/OracleHostClock';

import { OracleDatabase } from '../OracleDatabase';
import type { StoredUnitErrors } from '../OracleCatalog';
import { OracleExecutor } from '../OracleExecutor';
import { through, settle } from '../../engine/executor/Continuation';
import { DEFAULT_OS_CONTEXT, type OsSecurityContext } from '../security/types';
import type { AdministrativeRole } from '../security/OracleSession';
import { anonymousBlockFailed, type ResultSet, type ColumnMeta } from '../../engine/executor/ResultSet';
import { ORACLE_CONFIG, ORACLE_ERRORS, diagnosticHome, oracleError, oracleErrorCode } from '../OracleConfig';
import { ADMINISTRATIVE_USERS } from '../security/PrivilegeEnforcer';
import { archiveLogListDestination, localArchiveDestination } from '../storage/ArchivedLogNaming';
import { anonymousBlockOfExecute } from '../cursor/cursorLifecycle';
import { INVALID_LOGON, logonIsMalformed, SqlPlusLoginDialog } from './SqlPlusLoginDialog';
import { SQLPLUS_COMPATIBILITY, SQLPLUS_COPYRIGHT_LINE, SQLPLUS_RELEASE_LINE, SQLPLUS_RELEASE_NUMBER, SQLPLUS_VERSION_LINE } from './SqlPlusRelease';
import { SHOW_ERRORS_OBJECT_TYPES, SHOW_ERRORS_USAGE, SQLPLUS_OPTIONS, sqlplusOptionNamed } from './SqlPlusOptions';
import { identifierNamed, objectNameAsTyped, objectNameParts } from './SqlPlusObjectName';
import { defineListing, type SqlPlusDefineValue } from './SqlPlusDefine';
import { DEFAULT_PAGE_LABEL, UNDEFINED_TITLE, runTitleCommand, titleListing, type SqlPlusTitle } from './SqlPlusTitle';
import { readsUserProfile, restrictedCommandLabel, type SqlPlusRestrictLevel } from './SqlPlusRestriction';
import { OracleError } from '../../engine/types/DatabaseError';
import { MEDIA_RECOVERY_COMPLETE, type RecoveryRunner } from './RecoveryRunner';
import { MediaRecovery, managedRecoveryRequest } from '../storage/MediaRecovery';
import type { HostCommandRunner } from './HostCommandRunner';

import { QueryResultRenderer, type ColumnFormat, type RenderSettings } from './QueryResultRenderer';
import { ReportSpecs } from './ReportSpecs';
import {
  builtInColumnFormats, columnListing, findColumnFormat, parseColumnOptions, SHOW_CON_ID_COLUMN, SHOW_CON_NAME_COLUMN, SHOW_EDITION_COLUMN, SHOW_ERRORS_COLUMNS,
  SHOW_PARAMETER_COLUMNS, SHOW_PDBS_COLUMNS, SHOW_RECYCLEBIN_COLUMNS, SHOW_SGA_COLUMNS, SHOW_SPPARAMETER_COLUMNS,
} from './ColumnCommand';
import { SQLPLUS_SGA_QUERY } from '../security/audit/InstanceLifecycleAudit';
import { oracleVarchar2, parseOracleType } from '../../engine/catalog/DataType';
import { describeServerOutput, formatServerOutput, parseServerOutput, type ServerOutputFormat } from './ServerOutput';
import { CONTINUE_WITHOUT_TRANSACTION, NO_SUCH_FILE, decideExit, osMessage, parseWhenever, wheneverCondition, type ContinueTransaction, type ErrorAction, type ExitStatusContext, type OsError } from './SqlPlusExitStatus';
import { bindDeclarationLines, bindDisplayType, declareBindType } from './SqlPlusBindVariable';
import type { OracleNetSession } from '@/network/oracle-net/OracleNetClient';
const DEFAULT_PAGESIZE = 14;
const CONNECTION_LOST_ERRORS = ['ORA-03113', 'ORA-03114', 'ORA-03135', 'ORA-12571'];
const SESSION_PARAMETER_STATEMENT = /^\s*ALTER\s+SESSION\s+(?:SET|CLOSE)\b/i;
const STATEMENT_PARSED_BY_THE_SERVER = /^\s*(?:CREATE|ALTER|DROP|EXPLAIN)\b/i;
const INSTANCE_LIFECYCLE_STATEMENT = /^\s*(?:STARTUP|SHUTDOWN)\b/i;
const SERVER_TERMINATION_CODES: ReadonlySet<string> = new Set(['ORA-00028', 'ORA-00045', 'ORA-02396', 'ORA-02399']);
const SEVERED_CONNECTION_CODES: ReadonlySet<string> = new Set(['ORA-03113', 'ORA-03135']);

function connectionWasLost(answer: OracleNetResponse): boolean {
  return answer.status === OracleNetCallStatus.Error
    && CONNECTION_LOST_ERRORS.some((code) => answer.error.startsWith(code));
}
import {
  OracleNetCallId, OracleNetCallStatus, encodeRequest, encodeResponse, oracleNetTraffic, oracleNetClientIdentity,
  type OracleNetExecuteRequest, type OracleNetRequest, type OracleNetResponse,
} from '@/network/oracle-net/wire/OracleNetCall';
import { clientNlsOf } from '../nls/ClientNls';
import { clientCharacterSetIn, receivedDescription, type ClientCharacterSet } from '../nls/ClientCharacterSet';
import { DEFAULT_MESSAGE_LANGUAGE, messageTranslatorOf, type MessageTranslator } from '../nls/MessageLanguage';
import { bindMapOf, oracleNetResultOf, resultSetOf, wireBindsOf, type SqlPlusBinds } from '../listener/OracleNetResultSet';
import { openDbLinkSession, type DbLinkSession, type DbLinkTarget } from '../DbLinkSession';
import {
  AUTOTRACE_OFF, AUTOTRACE_USAGE, EXPLAINED_ROWS_REMOVAL, PLAN_DISPLAY_QUERY, SESSION_IDENTIFIER_QUERY, STATISTIC_NUMBERS_QUERY,
  describeAutotrace, describesOnly, explainPlanStatement, explainReport, failedExplainReport, parseAutotrace,
  statisticValuesOf, statisticValuesQuery, statisticsReport, tracedStatement, tracedStatisticsOf, withoutStatistics,
  type AutotraceSetting, type TracedStatement, type TracedStatistics,
} from './Autotrace';
import { callOverOracleNet } from '@/network/oracle-net/OracleNetSqlClient';
import { renderDateFormat } from '../functions/dateFormatModel';
import { binaryFloatingLiteral, binaryFloatingTypeNamed } from '../functions/binaryFloating';
import { LocatedStatementFailure, locateStatementError } from './ErrorPosition';
import { dictionaryColumns, relationCatalogOf, relationColumns, type DescribedColumn } from './RelationColumns';
import type { DirectPathReply, DirectPathRequest } from '../sqlloader/DirectPathLoad';
import { describedColumnsTable, describeObject, type DescribedArgument, type DescribedObject, type DescribedSubprogram } from './DescribeObject';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { blanksToTabs } from './TerminalTabs';
import { scanSubstitutions, verifyListing, type ScannedText } from './SqlPlusSubstitution';
export type { ColumnFormat } from './QueryResultRenderer';

type StoredLogon = { readonly username: string; readonly password: string } | { readonly error: string };

export interface SQLPlusSettings {
  linesize: number;
  pagesize: number;
  serveroutput: boolean;
  serveroutputSize: number | null;
  serveroutputFormat: ServerOutputFormat;
  feedback: boolean;
  feedbackRows: number;
  feedbackOnly: boolean;
  timing: boolean;
  time: boolean;
  heading: boolean;
  echo: boolean;
  verify: boolean;
  autocommit: number;
  numformat: string;
  colsep: string;
  trimspool: boolean;
  trimout: boolean;
  tab: boolean;
  pause: string | null;
  termout: boolean;
  define: string;
  concat: string;
  escape: string;
  scan: boolean;
  sqlprompt: string;
  wrap: boolean;
  underline: string;
  headsep: string;
  recsep: 'WRAP' | 'EACH' | 'OFF';
  recsepchar: string;
  newpage: number | 'NONE';
  null_display: string;
  numwidth: number;
  describeDepth: number;
  describeLinenum: boolean;
  describeIndent: boolean;
  long: number;
  longchunksize: number;
  arraysize: number;
  sqlterminator: string;
  sqlcase: SqlCase;
  suffix: string;
  cmdsep: string;
  sqlprefix: string;
  sqlblanklines: boolean;
  autotrace: AutotraceSetting;
  csv: CsvMarkup;
}

type SqlCase = 'MIXED' | 'LOWER' | 'UPPER';

const SQL_CASES: ReadonlyArray<readonly [SqlCase, number]> = [['MIXED', 3], ['LOWER', 2], ['UPPER', 2]];

const SQL_CASE_CONVERSIONS: Record<SqlCase, (text: string) => string> = {
  MIXED: text => text,
  LOWER: text => text.toLowerCase(),
  UPPER: text => text.toUpperCase(),
};

const DEFAULT_SQL_TERMINATOR = ';';

const DEFAULT_COMMAND_SEPARATOR = ';';

const DEFAULT_SQL_PREFIX = '#';
const DEFAULT_CONCAT = '.';

const MAXIMUM_ARRAYSIZE = 5000;

const SHOW_OPTION_WORD = /^[A-Za-z0-9]+/;

const SQL_CONTINUE_PROMPT = '> ';

const HTML_MARKUP_LINES: readonly string[] = [
  `markup HTML OFF HEAD "<style type='text/css'> body {font:10pt Arial,Helvetica,sans-serif; color:black; background:White;} p {font:10pt Arial,Helvetica,sans-serif; color:black; background:White;} table,tr,td {font:10pt Arial,Helvetica,sans-serif; color:Black; background:#f7f7e7; padding:0px 0px 0px 0px; margin:0px 0px 0px 0px;} th {font:bold 10pt Arial,Helvetica,sans-serif; color:#336699; background:#cccc99; padding:0px 0px 0px 0px;} h1 {font:16pt Arial,Helvetica,Geneva,sans-serif; color:#336699; background-color:White; border-bottom:1px solid #cccc99; margin-top:0pt; margin-bottom:0pt; padding:0px 0px 0px 0px;-`,
  `} h2 {font:bold 10pt Arial,Helvetica,Geneva,sans-serif; color:#336699; background-color:White; margin-top:4pt; margin-bottom:0pt;} a {font:9pt Arial,Helvetica,sans-serif; color:#663300; background:#ffffff; margin-top:0pt; margin-bottom:0pt; vertical-align:top;}</style><title>SQL*Plus Report</title>" BODY "" TABLE "border='1' width='90%' align='center' summary='Script output'" SPOOL OFF ENTMAP ON PREFORMAT OFF`,
];

const SEPARATOR_CHARACTER_REFUSED = /^[A-Za-z0-9\s]$/;

const MAXIMUM_NEWPAGE = 999;
const MAXIMUM_LINESIZE = 32767;
const MAXIMUM_PAGESIZE = 50000;
const MAXIMUM_NUMWIDTH = 128;

const CLIENT_RAISED_CODES: ReadonlySet<number> = new Set([
  oracleErrorCode(ORACLE_ERRORS.ORA_01005), oracleErrorCode(ORACLE_ERRORS.ORA_01012), oracleErrorCode(ORACLE_ERRORS.ORA_03113),
  oracleErrorCode(ORACLE_ERRORS.ORA_03114), oracleErrorCode(ORACLE_ERRORS.ORA_03135),
]);
const ORACLE_NET_CODES = { first: 12150, last: 12699 };

function raisedByOracleClient(message: string): boolean {
  const code = oracleErrorCode(message);
  return CLIENT_RAISED_CODES.has(code) || (code >= ORACLE_NET_CODES.first && code <= ORACLE_NET_CODES.last);
}

const FRENCH_DESCRIBE_HEADINGS = { name: 'Nom', nullable: 'NULL ?', type: 'Type' };
const ERROR_BLOCK_END: readonly string[] = ['', ''];
const NO_LONGER_CONNECTED = 'Warning: You are no longer connected to ORACLE.';
const EDITION_QUERY = "SELECT SYS_CONTEXT('USERENV', 'CURRENT_EDITION_NAME') FROM DUAL";
const ERROR_PLACE_LENGTH = 81;
const ERROR_TEXT_LENGTH = 4000;
const RECYCLED_TYPE_LENGTH = 25;
const DROP_TIME_LENGTH = 19;
const SGA_LABEL_LENGTH = 24;
const SGA_UNIT_LENGTH = 5;
const CONTEXT_VALUE_LENGTH = 256;
const PDB_STATE_LENGTH = 10;
const PDBS_QUERY = 'SELECT CON_ID, NAME, OPEN_MODE, RESTRICTED FROM V$PDBS ORDER BY CON_ID';
const SHOW_SPPARAMETER_QUERY = 'SELECT SID, NAME, TYPE, DISPLAY_VALUE FROM V$SPPARAMETER WHERE NAME LIKE';
const RECYCLEBIN_TABLES_QUERY = "SELECT ORIGINAL_NAME, OBJECT_NAME, TYPE, DROPTIME FROM USER_RECYCLEBIN WHERE TYPE = 'TABLE' ORDER BY ORIGINAL_NAME, DROPTIME DESC, DROPSCN";
const ORACLE_ERROR_LINE = /^ORA-\d{5}:/;
const CLIENT_ERROR_LINE = /^SP2-\d{4}:/;

function instanceReportLines(report: readonly string[]): string[] {
  if (report.length === 1 && report[0] === ORACLE_ERRORS.ORA_01081) return [...report];
  if (report.includes(ORACLE_ERRORS.ORA_27041) || report.includes(ORACLE_ERRORS.ORA_01078)) return [...report];
  return report.flatMap((line, index) => (
    ORACLE_ERROR_LINE.test(line) && !ORACLE_ERROR_LINE.test(report[index + 1] ?? '') ? [line, ...ERROR_BLOCK_END] : [line]
  ));
}

const UNKNOWN_COMMAND_ECHO_LENGTH = 10;
const UNKNOWN_COMMAND_HINT_AFTER = 4;

function unknownOption(command: string, typed: string): string {
  return typed.length > UNKNOWN_COMMAND_ECHO_LENGTH
    ? oracleError(ORACLE_ERRORS.SP2_0735, command, typed.slice(0, UNKNOWN_COMMAND_ECHO_LENGTH))
    : oracleError(ORACLE_ERRORS.SP2_0158, command, typed);
}

const TRAILING_BLANKS = / +$/;

const INTEGER_TEXT = /^[+-]?\d+$/;

const onOffSetting = (value: string): boolean | null => {
  const typed = value.toUpperCase();
  return typed === 'ON' ? true : typed === 'OFF' ? false : null;
};

const twoDigits = (value: number): string => String(value).padStart(2, '0');

function elapsedLine(milliseconds: number): string {
  const centiseconds = Math.round(milliseconds / 10);
  const seconds = Math.floor(centiseconds / 100);
  return `Elapsed: ${twoDigits(Math.floor(seconds / 3600))}:${twoDigits(Math.floor(seconds / 60) % 60)}:${twoDigits(seconds % 60)}.${twoDigits(centiseconds % 100)}`;
}

const MAXIMUM_SPACE = 10;

const NEWPAGE_USAGE = 'Usage: SET NEWP[AGE] { 1 | n | NONE }';

const AUTOCOMMIT_USAGE = 'Usage: SET AUTO[COMMIT] { OFF | ON | IMM[EDIATE] | n }';
const MAXIMUM_AUTOCOMMIT = 2000000000;
const AUTOCOMMIT_IMMEDIATE = 1;
const AUTOCOMMIT_COUNTED = /^\s*(?:INSERT|UPDATE|DELETE|MERGE|BEGIN|DECLARE|EXEC(?:UTE)?)\b/i;
const TRANSACTION_END = /^\s*(?:COMMIT|ROLLBACK)\b/i;
const COMMIT_COMPLETE = 'Commit complete.';

type AutocommitOutcome = { committed: false } | { committed: true; failure: unknown };

function autocommitSetting(typed: string): number | null {
  const word = typed.toUpperCase();
  if (word === 'OFF') return 0;
  if (word === 'ON' || (word.length >= 3 && 'IMMEDIATE'.startsWith(word))) return AUTOCOMMIT_IMMEDIATE;
  return INTEGER_TEXT.test(word) ? Number(word) : null;
}

const DESCRIBE_USAGE = 'Usage: DESCRIBE [schema.]object[@db_link]';
const SET_DESCRIBE_USAGE = 'Usage: SET DESCRIBE [DEPTH {1|n|ALL}] [LINENUM {ON|OFF}] [INDENT {ON|OFF}]';

const COMPILATION_WARNING = /^Warning: .+ with compilation errors\.$/;
const BLOCK_TERMINATOR = '.';
const DEFAULT_ESCAPE_CHARACTER = '\\';

const RECORD_SEPARATOR_MODES: readonly { readonly keyword: string; readonly shortest: number; readonly setting: SQLPlusSettings['recsep'] }[] = [
  { keyword: 'WRAPPED', shortest: 2, setting: 'WRAP' },
  { keyword: 'EACH', shortest: 2, setting: 'EACH' },
  { keyword: 'OFF', shortest: 3, setting: 'OFF' },
];

const unquoted = (text: string): string => text.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');

const INTERACTIVE_HOST_LAUNCHER = /^(?:su(?:\s+(?:-|-l|--login))?(?:\s+[A-Za-z0-9_.-]+)?|sudo\s+-[is]\S*(?:\s+[A-Za-z0-9_.-]+)?|bash|sh)\s*$/;

type CommandMatcher = (upper: string, trimmed: string) => boolean;

interface SqlPlusCommand {
  name: string;
  matches: CommandMatcher;
  run(trimmed: string, upper: string): SQLPlusResult;
  readsTerminator?: true;
  keepsTypedText?: true;
  speech?: 'errors' | 'none';
}

const PLAIN_SQL_STATEMENT = /^\s*(?:select|insert|update|delete|merge|with|drop|truncate|alter|grant|revoke|comment|rename|analyze|create\s+(?:global\s+temporary\s+table|table|(?:or\s+replace\s+)?(?:force\s+)?view|(?:unique\s+|bitmap\s+)?index|sequence|user|role|public\s+synonym|synonym))\b/i;

export function strayTerminatorOffset(sql: string): number | null {
  if (!PLAIN_SQL_STATEMENT.test(sql)) return null;
  let quote: string | null = null;
  for (let index = 0; index < sql.length; index++) {
    const character = sql[index];
    if (quote !== null) { if (character === quote) quote = null; continue; }
    if (character === "'" || character === '"') quote = character;
    else if (character === '-' && sql[index + 1] === '-') { const end = sql.indexOf('\n', index); if (end < 0) return null; index = end; }
    else if (character === '/' && sql[index + 1] === '*') { const end = sql.indexOf('*/', index + 2); if (end < 0) return null; index = end + 1; }
    else if (character === ';') return sql.slice(index + 1).trim() === '' ? null : index;
  }
  return null;
}

const withoutCommandTerminator = (line: string, terminator: string): string => (terminator !== '' && line.endsWith(terminator) ? line.slice(0, -terminator.length).trimEnd() : line);

export interface SQLPlusResult {
  output: string[];
  exit: boolean;
  needsMoreInput: boolean;
  prompt: string;
  hostShell?: boolean;
  hostShellCommand?: string;
  continuation?: () => SQLPlusResult;
  waiting?: boolean;
  pendingInput?: { readonly kind: 'password'; readonly promptText: string };
  logonFailed?: boolean;
  exitCode?: number;
  spooled?: string[];
  restOfLineIgnored?: boolean;
}

/**
 * Filesystem surface for SPOOL / @script — resolution of relative paths
 * and read/write against the device VFS. Injected by the sub-shell
 * wiring (SqlPlusSubShell) so this session never touches Equipment.
 */
export interface SqlPlusFileIO {
  /** Resolve a possibly-relative path against the shell's cwd. */
  resolve(path: string): string;
  read(path: string): string | null;
  write(path: string, content: string): boolean;
}

/**
 * CREATE statements that introduce a PL/SQL unit. Their source embeds
 * semicolons, so they are collected until the terminating slash rather
 * than executed at the first `;` like plain SQL. CREATE TYPE is left
 * to the SQL path: its spec form (AS OBJECT/TABLE OF/VARRAY) carries
 * no PL/SQL body and executes as a single statement here.
 */
const STORED_UNIT_START = /^CREATE\s+(OR\s+REPLACE\s+)?(EDITIONABLE\s+|NONEDITIONABLE\s+)?(PROCEDURE|FUNCTION|PACKAGE(\s+BODY)?|TRIGGER|TYPE(\s+BODY)?)\b/i;
const ANONYMOUS_BLOCK_START = /^(BEGIN|DECLARE)\b/i;

function bufferLineRange(selector: string, lineCount: number, currentLine: number): { first: number; last: number } | { refusal: string } {
  const lineNumber = (word: string): number | null =>
    word === '*' ? currentLine + 1 : /^L(?:A(?:ST?)?)?$/i.test(word) ? lineCount : /^[+-]?\d+$/.test(word) ? Number(word) : null;
  const words = selector.trim().split(/\s+/);
  const first = lineNumber(words[0]);
  if (first === null) return { refusal: ORACLE_ERRORS.SP2_0224 };
  const last = words.length === 1 ? first : lineNumber(words[1]);
  if (last === null) return { refusal: ORACLE_ERRORS.SP2_0225 };
  if (first > last) return { refusal: ORACLE_ERRORS.SP2_0622 };
  if (first < 1 || last > lineCount) return { refusal: first === last ? ORACLE_ERRORS.SP2_0226 : ORACLE_ERRORS.SP2_0226_RANGE };
  return { first: first - 1, last: last - 1 };
}

function errorMarker(echoed: string, width: number): string {
  return `${[...echoed.slice(0, width)].map(character => (character === '\t' ? '\t' : ' ')).join('')}*`;
}

export function opensStoredUnit(text: string): boolean {
  return STORED_UNIT_START.test(text.trimStart());
}

export function opensPlsqlBlock(text: string): boolean {
  const start = text.trimStart();
  return ANONYMOUS_BLOCK_START.test(start) || STORED_UNIT_START.test(start);
}

const CONNECTED = 'Connected.';
const CONNECTED_TO_IDLE_INSTANCE = 'Connected to an idle instance.';

interface ServerGreeting {
  readonly previousLogon: string | null;
  readonly versionBanner: readonly string[] | null;
}

function lastLogonText(timestampTz: string, language: string): string {
  const match = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)? ([+-]\d{2}:\d{2})$/.exec(timestampTz);
  if (match === null) return timestampTz;
  return `${renderDateFormat(new Date(`${match[1].replace(' ', 'T')}Z`), 'Dy Mon DD YYYY HH24:MI:SS', 'timestamp', { language }).replace(/ {2,}/g, ' ')} ${match[2]}`;
}


function argumentTable(parameters: readonly DescribedArgument[]): string[] {
  if (parameters.length === 0) return [];
  return [
    ' Argument Name                  Type                    In/Out Default?',
    ' ------------------------------ ----------------------- ------ --------',
    ...parameters.map(p => ` ${p.name.padEnd(30)} ${p.dataType.padEnd(23)} ${padToWidth(p.mode === 'IN OUT' ? 'IN/OUT' : p.mode, 6)}${p.hasDefault ? ' DEFAULT' : ''}`),
  ];
}

function endsWithContinuationMark(line: string): boolean {
  return line.length > 1 && line.endsWith('-') && !line.trimStart().startsWith('--');
}

function sessionUserOf(asSysdba: boolean, administrativeRole: AdministrativeRole | undefined, username: string): string {
  if (asSysdba) return 'SYS';
  if (administrativeRole === undefined) return username.toUpperCase();
  return administrativeRole === 'SYSOPER' ? 'PUBLIC' : administrativeRole;
}

const STORED_CODE = /^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?(?:PROCEDURE|FUNCTION|PACKAGE|TYPE|TRIGGER)\b/i;

const FETCH_FAILURES: readonly number[] = [1436, 31600, 31603, 31608];
const XML_FETCH_FAILURES: readonly number[] = [19032, 19041, 19042, 19202, 19207, 31011];

export class SQLPlusSession {
  private db: OracleDatabase;
  private executor: OracleExecutor | null = null;
  private sid: number = 0;
  private settings: SQLPlusSettings;
  private sqlBuffer: string = '';
  private lineNumber: number = 0;
  private lastStatement: string = '';
  private editLine = 0;
  private plsqlMode: boolean = false;
  /** Collecting PL/SQL unit DDL (CREATE PACKAGE/PROCEDURE/…): only the
   *  terminating slash executes — END; lines belong to the unit. */
  private plsqlUnitMode: boolean = false;
  private plsqlDepth: number = 0;
  private connected: boolean = false;
  private severedBy: string | null = null;
  private connectionPrivilege: AdministrativeRole | null = null;
  private currentUser: string = '';
  /** Active SPOOL capture (absolute path + everything shown so far). */
  private spool: { path: string; lines: string[] } | null = null;
  private lastSqlCode = 0;
  private statementsSinceCommit = 0;
  private lastOsCode = 0;
  private sqlErrorAction: ErrorAction = CONTINUE_WITHOUT_TRANSACTION;
  private osErrorAction: ErrorAction = CONTINUE_WITHOUT_TRANSACTION;
  private silent = false;
  private readonly reportPosition = new ReportPosition(DEFAULT_PAGESIZE);

  setMarkup(csv: CsvMarkup): void {
    this.settings.csv = csv;
  }

  setSilent(silent: boolean): void {
    this.silent = silent;
  }
  /** Set by SPOOL OFF so the closing command itself lands in the file. */
  private spoolClosing = false;
  private spoolRenderings: Array<{ screen: string; spooled: string }> = [];
  /** Device VFS surface for SPOOL/@ — injected by the sub-shell. */
  private fileIO: SqlPlusFileIO | null = null;
  private restrictLevel: SqlPlusRestrictLevel = 0;
  private environmentVariable: (name: string) => string | undefined = () => undefined;
  private successfulLogons = 0;
  private commandLineStartPending = false;
  private separatedCommandPending = false;
  /** Prompt displayed before the line being processed (spool echo). */
  private lastPromptShown: string | null = null;
  /** User-defined substitution variables (DEFINE) */
  private defines: Map<string, SqlPlusDefineValue> = new Map();
  private topTitle: SqlPlusTitle = UNDEFINED_TITLE;
  private bottomTitle: SqlPlusTitle = UNDEFINED_TITLE;
  private reportHeader: SqlPlusTitle = UNDEFINED_TITLE;
  private reportFooter: SqlPlusTitle = UNDEFINED_TITLE;
  /** Bind variables (VARIABLE / PRINT) */
  private bindVariables: Map<string, { type: string; value: unknown }> = new Map();
  private blockSource: { executed: string; written: string; entersBuffer: boolean } | null = null;

  private referencedBinds(statement: string): string[] {
    const withoutLiterals = statement.replace(/'(?:[^']|'')*'/g, "''");
    const names = new Set<string>();
    for (const match of withoutLiterals.matchAll(/(?<![:\w]):\s*([A-Za-z_]\w*)/g)) {
      if (this.bindVariables.has(match[1].toUpperCase())) names.add(match[1].toUpperCase());
    }
    return [...names];
  }

  private bindLiteral(value: unknown, type: string): string {
    if (value === null || value === undefined) return 'NULL';
    const floating = binaryFloatingTypeNamed(type);
    if (floating !== null && typeof value === 'number') return binaryFloatingLiteral(value, floating);
    if (typeof value === 'number' || /^(NUMBER|INTEGER|BINARY_)/i.test(type)) return String(value);
    return `'${String(value).replace(/'/g, "''")}'`;
  }

  private statementBinds: SqlPlusBinds | null = null;
  private bindHeadings: Array<{ literal: string; original: string; type: string | null }> = [];

  private relabelBindColumns(result: ResultSet): ResultSet {
    if (this.bindHeadings.length === 0) return result;
    const columns = result.columns.map(column => {
      if (column.alias) return column;
      for (const { literal, original, type } of this.bindHeadings) {
        const pattern = new RegExp(`(?<![\\w.'])${literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w.'])`, 'i');
        if (!pattern.test(column.name)) continue;
        const dataType = type === null ? column.dataType : { ...column.dataType, precision: bindDisplayType(type).precision };
        return { ...column, name: column.name.replace(pattern, original), dataType };
      }
      return column;
    });
    return { ...result, columns };
  }

  private withBinds(statement: string, isBlock: boolean): string {
    this.bindHeadings = [];
    const names = this.referencedBinds(statement);
    if (/^\s*EXPLAIN\s+PLAN\b/i.test(statement)) return statement;
    if (names.length === 0) return statement;
    const returningTail = isBlock ? null : /\bRETURN(?:ING)?\b[\s\S]*?\bINTO\b([\s\S]*)$/i.exec(statement);
    const outputsFrom = returningTail === null ? Infinity : statement.length - returningTail[1].length;
    const replaced = statement.replace(/('(?:[^']|'')*')|(?<![:\w]):\s*([A-Za-z_]\w*)/g, (whole, literal: string | undefined, name: string | undefined, offset: number) => {
      if (literal !== undefined || name === undefined || offset >= outputsFrom) return whole;
      const bind = this.bindVariables.get(name.toUpperCase());
      if (!bind) return whole;
      if (isBlock) return whole;
      const rendered = this.bindLiteral(bind.value, bind.type);
      const outside = statement.replace(/('(?:[^']|'')*')|(?<![:\w]):\s*([A-Za-z_]\w*)/g, (m, lit: string | undefined) => (lit !== undefined ? m : ' '));
      if (rendered !== 'NULL' && !outside.includes(rendered)) {
        this.bindHeadings.push({ literal: rendered, original: `:${name.toUpperCase()}`, type: rendered.startsWith("'") ? bind.type : null });
      }
      return rendered;
    });
    this.statementBinds = new Map(names.map(name => [name, this.bindVariables.get(name) as { type: string; value: never }]));
    return replaced;
  }

  private firstUndeclaredBind(statement: string): string | null {
    const withoutLiterals = statement.replace(/'(?:[^']|'')*'/g, "''");
    let last: string | null = null;
    for (const match of withoutLiterals.matchAll(/(?<![:\w]):\s*([A-Za-z_]\w*)/g)) {
      if (!this.bindVariables.has(match[1].toUpperCase()) && !this.bindVariables.has(match[1])) last = match[1].toUpperCase();
    }
    return last;
  }
  /** Column formatting rules (COLUMN ... FORMAT) */
  private columnFormats: Map<string, ColumnFormat> = builtInColumnFormats();
  private readonly reportSpecs = new ReportSpecs();
  /** Optional host-shell executor for HOST / `!` commands. */
  private hostRunner: HostCommandRunner | null = null;
  private recoveryRunner: RecoveryRunner | null = null;
  /** Oracle Net client for CONNECT @identifier — injected by the terminal layer. */
  private tnsResolver: ((identifier: string) =>
    { ok: true; db: OracleDatabase; session?: OracleNetSession; descriptor: { service: string } }
    | { ok: false; error: string }) | null = null;
  private connectIdentifier: string | null = null;
  private storedLogons: ((connectString: string) => StoredLogon | null) | null = null;
  private connectService: string | null = null;
  /** Password from the last successful login/CONNECT — kept only so a
   *  transparent TAF reconnect (see executeSql) can re-authenticate
   *  against a newly-resolved address without prompting the user again,
   *  exactly like a real Oracle client caches it for that purpose. */
  private lastPassword: string = '';
  private logonGreeting: ServerGreeting | null = null;
  /**
   * OS identity of the process that launched sqlplus. Drives bequeath
   * (`/ AS SYSDBA`) group checks and the OSUSER/MACHINE audit columns.
   * Defaults to the engine's privileged context for engine-level tests;
   * the terminal sub-shell injects the real shell user via setOsContext.
   */
  private osCtx: OsSecurityContext = DEFAULT_OS_CONTEXT;
  private transport: import('../OracleDatabase').ConnectTransport = 'beq';
  private netSession: OracleNetSession | null = null;
  private statisticsSession: { readonly link: DbLinkSession; readonly sid: number; readonly statistics: TracedStatistics } | null = null;
  private serverCurrentSchema: string | null = null;
  private clientOnly = false;
  private bequeathRefusal: string | null = null;
  private failoverEnabled = false;

  private readonly commands: SqlPlusCommand[];

  private readonly localDb: OracleDatabase;

  constructor(db: OracleDatabase, localDb: OracleDatabase = db) {
    this.db = db;
    this.localDb = localDb;
    this.settings = this.defaultSettings();
    this.commands = this.buildCommands();
  }

  private defaultSettings(): SQLPlusSettings {
    return {
      linesize: 80,
      pagesize: DEFAULT_PAGESIZE,
      serveroutput: false,
      serveroutputSize: null,
      csv: CSV_MARKUP_OFF,
      serveroutputFormat: 'WORD_WRAPPED',
      feedback: true,
      feedbackRows: 6,
      feedbackOnly: false,
      timing: false,
      time: false,
      heading: true,
      echo: false,
      verify: true,
      autocommit: 0,
      numformat: '',
      colsep: ' ',
      trimspool: false,
      trimout: true,
      tab: false,
      pause: null,
      termout: true,
      define: '&',
      concat: DEFAULT_CONCAT,
      escape: '',
      scan: true,
      sqlprompt: 'SQL> ',
      wrap: true,
      underline: '-',
      headsep: '|',
      recsep: 'WRAP',
      recsepchar: ' ',
      newpage: 1,
      numwidth: 10,
      describeDepth: 1,
      describeLinenum: false,
      describeIndent: true,
      long: 80,
      longchunksize: 80,
      null_display: '',
      arraysize: 15,
      sqlterminator: DEFAULT_SQL_TERMINATOR,
      sqlcase: 'MIXED',
      suffix: 'sql',
      cmdsep: '',
      sqlprefix: DEFAULT_SQL_PREFIX,
      sqlblanklines: false,
      autotrace: AUTOTRACE_OFF,
    };
  }

  /** Access the underlying OracleDatabase for VFS sync. */
  getDatabase(): OracleDatabase | null {
    return this.connected ? this.db : null;
  }

  /** Wire a HOST executor (typically delegated to the underlying device). */
  setHostCommandRunner(runner: HostCommandRunner | null): void {
    this.hostRunner = runner;
  }

  private recover(statement: string): string[] {
    const instance = this.db.instance;
    const managed = managedRecoveryRequest(statement);
    if (managed !== null) {
      const answer = managed === 'START' ? instance.startManagedRecovery() : instance.stopManagedRecovery();
      return [answer === 'Database altered.' ? MEDIA_RECOVERY_COMPLETE : answer];
    }
    if (this.recoveryRunner === null) return [ORACLE_ERRORS.ORA_01034];
    try {
      return this.recoveryRunner.recover(new MediaRecovery(this.db.storage, instance).rmanStatementFor(statement));
    } catch (failure) {
      if (failure instanceof OracleError) return `${failure.code}: ${failure.message.replace(/^ORA-\d+: /, '')}`.split('\n');
      throw failure;
    }
  }

  setRecoveryRunner(runner: RecoveryRunner | null): void {
    this.recoveryRunner = runner;
    this.db.instance.setRecoveryRunner(runner);
  }

  /** Wire the device VFS surface used by SPOOL and @script. */
  setFileIO(io: SqlPlusFileIO | null): void {
    this.fileIO = io;
  }

  setRestrictLevel(level: SqlPlusRestrictLevel): void {
    this.restrictLevel = level;
  }

  setEnvironment(lookup: (name: string) => string | undefined): void {
    this.environmentVariable = lookup;
    this.knownCharacterSet = null;
  }

  runProfiles(): SQLPlusResult {
    return this.onScreen(this.runProfileScripts());
  }

  private runProfileScripts(): SQLPlusResult {
    const home = this.environmentVariable('ORACLE_HOME') || ORACLE_CONFIG.HOME;
    const profiles = [`${home}/sqlplus/admin/glogin.sql`];
    if (readsUserProfile(this.restrictLevel)) {
      const directories = (this.environmentVariable('ORACLE_PATH') ?? '').split(':').filter((directory) => directory !== '');
      const userProfile = directories.map((directory) => `${directory.replace(/\/+$/, '')}/login.sql`).find((path) => this.readFile(path) !== null);
      if (userProfile !== undefined) profiles.push(userProfile);
    }
    const output: string[] = [];
    for (const path of profiles) {
      const content = this.readFile(path);
      if (content === null) continue;
      const ran = this.runScriptLines(content, false);
      output.push(...ran.output);
      if (ran.exit) return { ...ran, output };
    }
    return { output, exit: false, needsMoreInput: this.collecting(), prompt: this.collecting() ? this.linePrompt() : this.promptText() };
  }

  processStartScript(name: string): SQLPlusResult {
    this.commandLineStartPending = true;
    try {
      return this.processLine(`@${name}`);
    } finally {
      this.commandLineStartPending = false;
    }
  }

  /**
   * Bind the launching shell's OS identity. Every subsequent login —
   * including in-session CONNECT — authenticates with this context,
   * exactly like a real sqlplus process inherits its uid/groups.
   */
  setOsContext(ctx: OsSecurityContext): void {
    this.osCtx = ctx;
  }

  /** Enter the named container after connecting if it is an open PDB of
   *  the bound database (a PDB-service connection lands there). */
  setTransport(transport: import('../OracleDatabase').ConnectTransport): void {
    this.transport = transport;
  }

  /**
   * Wire the Oracle Net client used by CONNECT user/pass@identifier.
   * Injected by the terminal layer (which knows the device and the
   * network registry) — this session never touches Equipment. When the
   * resolution lands on another database (a remote host across the
   * simulated network), the session re-binds to it, like a real
   * SQL*Plus CONNECT hops servers.
   */
  setStoredLogons(lookup: (connectString: string) => StoredLogon | null): void {
    this.storedLogons = lookup;
  }

  setTnsResolver(resolver: (identifier: string) =>
    { ok: true; db: OracleDatabase; session?: OracleNetSession; descriptor: { service: string } }
    | { ok: false; error: string }): void {
    this.tnsResolver = resolver;
  }

  setNetSession(session: OracleNetSession | null): void {
    this.netSession = session;
  }

  setFailoverEnabled(enabled: boolean): void {
    this.failoverEnabled = enabled;
  }

  private reopenNetSessionAfterLoss(): boolean {
    if (!this.failoverEnabled || !this.tnsResolver || !this.connectIdentifier) return false;
    this.netSession?.close();
    this.netSession = null;
    const recheck = this.tnsResolver(this.connectIdentifier);
    if (!recheck.ok || !recheck.session) return false;
    this.netSession = recheck.session;
    this.db = recheck.db;
    const answer = this.callOverOracleNet({
      call: OracleNetCallId.Logon,
      body: {
        username: this.asSysdba ? (this.currentUser || 'SYS') : this.currentUser,
        password: this.lastPassword,
        privilege: this.connectionPrivilege ?? undefined,
        identity: oracleNetClientIdentity(this.osCtx),
      },
    });
    if (answer.status === OracleNetCallStatus.Error) {
      this.netSession = null;
      return false;
    }
    this.serverCurrentSchema = null;
    return true;
  }

  serverDatabase(): OracleDatabase | null {
    return this.netSession ? null : this.db;
  }

  instanceDownLines(): readonly string[] {
    return this.db.instanceDownLines();
  }

  queryServer(sql: string, cursorText?: string): ResultSet {
    return this.netSession ? this.executeOverOracleNet(sql, cursorText) : this.db.executeSql(this.executor, sql, cursorText);
  }

  describeOnServer(objectName: string): DescribedObject {
    return this.netSession ? this.describeOverOracleNet(objectName) : describeObject(this.db, this.executor, this.getCurrentSchema(), objectName);
  }

  directPathOnServer(request: DirectPathRequest): DirectPathReply {
    if (this.netSession === null) return this.executor!.serveDirectPath(request);
    const answer = this.callOverOracleNet({ call: OracleNetCallId.DirectPath, body: request });
    if (answer.status === OracleNetCallStatus.Error) throw new Error(answer.error);
    return answer.result?.directPath ?? {};
  }

  private knownCharacterSet: ClientCharacterSet | null = null;

  private characterSet(): ClientCharacterSet {
    if (this.knownCharacterSet === null) {
      this.knownCharacterSet = clientCharacterSetIn(clientNlsOf(this.environmentVariable));
    }
    return this.knownCharacterSet;
  }

  private fromServer(): (text: string) => string {
    const characterSet = this.characterSet();
    return (text) => characterSet.fromServer(text);
  }

  private shownLines(lines: readonly string[]): string[] {
    const characterSet = this.characterSet();
    return lines.map((line) => characterSet.shown(line));
  }

  private onScreen(result: SQLPlusResult): SQLPlusResult {
    return { ...result, output: this.shownLines(result.output), prompt: this.characterSet().shown(result.prompt) };
  }

  private receivedResult(result: ResultSet): ResultSet {
    const fromServer = this.fromServer();
    const received = (value: unknown): unknown => (typeof value === 'string' ? fromServer(value) : value);
    return {
      ...result,
      columns: result.columns.map((column) => ({ ...column, name: fromServer(column.name), ...(column.alias === undefined ? {} : { alias: fromServer(column.alias) }) })),
      rows: result.rows.map((row) => row.map(received) as typeof row),
      ...(result.message === undefined ? {} : { message: fromServer(result.message) }),
      ...(result.serverOutputLines === undefined ? {} : { serverOutputLines: result.serverOutputLines.map(fromServer) }),
      ...(result.printedBefore === undefined ? {} : { printedBefore: result.printedBefore.map(fromServer) }),
      ...(result.warnings === undefined ? {} : { warnings: result.warnings.map(fromServer) }),
      ...(result.implicitResults === undefined ? {} : { implicitResults: result.implicitResults.map((implicit) => this.receivedResult(implicit)) }),
    };
  }

  private bindsForServer(): SqlPlusBinds | null {
    if (this.statementBinds === null) return null;
    const characterSet = this.characterSet();
    return new Map([...this.statementBinds].map(([name, bind]) => [name, { ...bind, value: (typeof bind.value === 'string' ? characterSet.toServer(bind.value) : bind.value) }]));
  }

  private receiveBinds(sent: SqlPlusBinds | null): void {
    const fromServer = this.fromServer();
    for (const [name, { value }] of sent ?? []) {
      const bind = this.statementBinds?.get(name);
      if (bind !== undefined) bind.value = typeof value === 'string' ? fromServer(value) : value;
    }
  }

  private executeOnServer(sql: string, cursorText?: string): ResultSet {
    return this.receivedResult(this.queryServer(this.characterSet().toServer(sql), cursorText));
  }

  private autocommitAfter(statement: string): AutocommitOutcome {
    if (TRANSACTION_END.test(statement)) this.statementsSinceCommit = 0;
    if (this.settings.autocommit === 0 || !AUTOCOMMIT_COUNTED.test(statement)) return { committed: false };
    if (++this.statementsSinceCommit < this.settings.autocommit) return { committed: false };
    this.statementsSinceCommit = 0;
    try {
      this.executeOnServer('COMMIT');
      return { committed: true, failure: null };
    } catch (err: unknown) {
      return { committed: true, failure: err };
    }
  }

  private wireServerOutput(): Pick<OracleNetExecuteRequest, 'serverOutput'> {
    if (!this.settings.serveroutput) return {};
    const limit = this.settings.serveroutputSize;
    return { serverOutput: limit === null ? {} : { limit } };
  }

  private executeOverOracleNet(sql: string, cursorText?: string, binds: SqlPlusBinds | null = null): ResultSet {
    const body = { sql, ...(cursorText === undefined ? {} : { cursorText }), ...(binds === null ? {} : { binds: wireBindsOf(binds) }), ...this.wireServerOutput() };
    let answer = this.callOverOracleNet({
      call: OracleNetCallId.Execute,
      body,
    });
    if (connectionWasLost(answer) && this.reopenNetSessionAfterLoss()) {
      answer = this.callOverOracleNet({
        call: OracleNetCallId.Execute,
        body,
      });
    }
    if (answer.status === OracleNetCallStatus.Error) {
      const failure = Object.assign(new LocatedStatementFailure({ message: answer.error, offset: answer.position ?? null, parse: answer.parse ?? false }), { printedBefore: answer.printedBefore });
      if (answer.fetchedBefore !== undefined) noteRowsBeforeFailure(failure, { query: null, result: resultSetOf(answer.fetchedBefore) });
      throw failure;
    }
    const result = answer.result;
    if (!result) {
      throw new Error('ORA-03113: end-of-file on communication channel');
    }
    for (const [name, { value }] of bindMapOf(result.binds ?? [])) {
      const bind = binds?.get(name);
      if (bind !== undefined) bind.value = value;
    }
    if (result.currentSchema !== undefined) this.serverCurrentSchema = result.currentSchema;
    if (result.nlsLanguage !== undefined) this.serverLanguage = result.nlsLanguage;
    return resultSetOf(result);
  }

  private currentContainer(): { name: string; id: number } {
    if (this.netSession === null) return this.executor ? this.executor.getCurrentContainer() : { name: 'CDB$ROOT', id: 1 };
    const [name, id] = this.executeOverOracleNet("SELECT SYS_CONTEXT('USERENV', 'CON_NAME'), SYS_CONTEXT('USERENV', 'CON_ID') FROM DUAL").rows[0] ?? [];
    return { name: String(name ?? 'CDB$ROOT'), id: Number(id ?? 1) };
  }

  private callOverOracleNet(request: OracleNetRequest): OracleNetResponse {
    return callOverOracleNet(this.netSession, request);
  }

  setConnectIdentifier(identifier: string | null, service: string | null = null): void {
    this.connectIdentifier = identifier;
    this.connectService = service;
  }

  /**
   * Get the banner displayed when SQL*Plus starts.
   */
  getBanner(clientClock: OracleHostClock = this.db.instance.hostClock()): string[] {
    return this.shownLines([
      '',
      `${SQLPLUS_RELEASE_LINE} on ` + this.characterSet().fromServer(hostBannerTime(clientClock, this.clientLanguage())),
      SQLPLUS_VERSION_LINE,
      '',
      SQLPLUS_COPYRIGHT_LINE,
      '',
    ]);
  }

  /**
   * Attempt to connect with username/password.
   * Returns output lines.
   */
  refuseBequeath(error: string): void {
    this.bequeathRefusal = error;
  }

  setClientOnly(clientOnly: boolean): void {
    this.clientOnly = clientOnly;
  }

  private pendingAccept: { name: string; fallback: string | null; numeric: boolean; prompt: string; hidden: boolean } | null = null;
  private pendingSubstitution: { sql: string; names: { name: string; persist: boolean }[]; answered: number; command?: boolean } | null = null;

  private scanned(text: string): ScannedText {
    return scanSubstitutions(text, this.settings, name => this.definedValue(name));
  }

  private handleAccept(args: string): SQLPlusResult {
    const words = args.match(/'[^']*'|"[^"]*"|\S+/g) ?? [];
    if (words.length === 0) return this.ok(['SP2-0146: Missing variable name']);
    const unquote = (text: string): string => text.replace(/^'(.*)'$/s, '$1').replace(/^"(.*)"$/s, '$1');
    let fallback: string | null = null;
    let promptText: string | null = null;
    let numeric = false;
    let hidden = false;
    for (let index = 1; index < words.length; index++) {
      const word = words[index].toUpperCase();
      if (/^NUM(?:B(?:E(?:R)?)?)?$/.test(word)) numeric = true;
      if (word === 'HIDE') hidden = true;
      if (/^DEF(?:A(?:U(?:L(?:T)?)?)?)?$/.test(word) && words[index + 1] !== undefined) fallback = unquote(words[++index]);
      else if (/^PRO(?:M(?:P(?:T)?)?)?$/.test(word) && words[index + 1] !== undefined) promptText = unquote(words[++index]);
      else if (/^FOR(?:M(?:A(?:T)?)?)?$/.test(word)) index++;
    }
    this.pendingAccept = { name: words[0].toUpperCase(), fallback, numeric, prompt: promptText ?? '', hidden };
    return hidden ? { ...this.ok(), pendingInput: { kind: 'password', promptText: promptText ?? '' } } : this.ok();
  }

  private connectDialog: SqlPlusLoginDialog | null = null;
  private passwordDialog: PasswordDialog | null = null;

  private passwordCommand(account: string): SQLPlusResult {
    if (!this.connected) return this.ok(this.clientTexts([ORACLE_ERRORS.SP2_0640, oracleError(ORACLE_ERRORS.SP2_0641, 'PASSWORD')]));
    const self = this.currentUser;
    const target = account === '' ? self : unquoted(account);
    this.passwordDialog = new PasswordDialog(target, target.toUpperCase() === self);
    return this.askingPassword([this.clientText(`Changing password for ${target}`)]);
  }

  private askingPassword(output: string[]): SQLPlusResult {
    return { ...this.ok(output), pendingInput: { kind: 'password', promptText: this.clientText(this.passwordDialog!.question()) } };
  }

  private answerPasswordDialog(line: string): SQLPlusResult {
    const dialog = this.passwordDialog!;
    const answer = dialog.accept(line);
    if (answer.kind === 'ask') return this.askingPassword([]);
    this.passwordDialog = null;
    if (answer.kind === 'mismatch') return this.ok(this.clientTexts([ORACLE_ERRORS.SP2_0650, 'Password unchanged']));
    const refused = (reason: string): SQLPlusResult => this.ok(this.clientTexts(['ERROR:', ...reason.split('\n'), '', '', 'Password unchanged']));
    if (answer.kind === 'empty') return refused(ORACLE_ERRORS.ORA_00988);
    const old = answer.oldPassword === undefined ? '' : ` REPLACE "${answer.oldPassword}"`;
    try {
      this.queryServer(`ALTER USER "${dialog.username.toUpperCase()}" IDENTIFIED BY "${answer.newPassword}"${old}`);
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure);
      return refused(oracleErrorCode(reason) === oracleErrorCode(ORACLE_ERRORS.ORA_01918) ? ORACLE_ERRORS.ORA_01017 : reason);
    }
    return this.ok([this.clientText('Password changed')]);
  }

  private pendingReadPrompt(): string | null {
    if (this.passwordDialog !== null) return this.clientText(this.passwordDialog.question());
    if (this.connectDialog !== null) return this.silent ? '' : this.clientText(this.connectDialog.prompt());
    if (this.pendingSubstitution !== null) return this.clientText(`Enter value for ${this.pendingSubstitution.names[this.pendingSubstitution.answered].name.toLowerCase()}: `);
    return this.pendingAccept === null ? null : this.pendingAccept.prompt;
  }

  private answerRead(line: string): SQLPlusResult {
    if (this.passwordDialog !== null) return this.answerPasswordDialog(line);
    if (this.connectDialog !== null) return this.answerConnectDialog(line);
    return this.pendingSubstitution !== null ? this.answerSubstitution(line) : this.answerAccept(line);
  }

  private readIsHidden(): boolean {
    return this.passwordDialog !== null || this.pendingAccept?.hidden === true || this.connectDialog?.askingPassword() === true;
  }

  private openConnectDialog(logon: string): SQLPlusResult {
    this.connectDialog = new SqlPlusLoginDialog(null);
    return logon === '' ? this.ok() : this.answerConnectDialog(logon);
  }

  private answerConnectDialog(line: string): SQLPlusResult {
    const reply = this.connectDialog!.accept(line);
    if (reply.kind === 'ask-password') return { ...this.ok(), pendingInput: { kind: 'password', promptText: this.clientText(reply.promptText) } };
    this.connectDialog = null;
    if (reply.kind === 'invalid') return this.ok(this.clientTexts(INVALID_LOGON));
    if (reply.kind === 'no-user') return this.ok(this.errorReport([ORACLE_ERRORS.ORA_01017]));
    return this.connectCommand(reply.args.join(' '));
  }

  private connectCommand(args: string): SQLPlusResult {
    const logons = this.successfulLogons;
    const handled = this.handleConnect(args);
    const connected = this.silent ? { ...handled, output: handled.output.filter(line => line !== CONNECTED && line !== CONNECTED_TO_IDLE_INSTANCE) } : handled;
    const told = { ...connected, output: this.clientTexts(connected.output) };
    return this.successfulLogons === logons || this.passwordChange !== null ? told : this.followedByProfiles(told);
  }

  private followedByProfiles(result: SQLPlusResult): SQLPlusResult {
    if (result.exit) return result;
    const profiles = this.runProfileScripts();
    return { ...profiles, output: [...result.output, ...profiles.output] };
  }

  endOfInput(): SQLPlusResult {
    if (this.pendingSubstitution !== null) {
      this.pendingSubstitution = null;
      return this.ok(['', ORACLE_ERRORS.SP2_0546]);
    }
    this.pendingAccept = null;
    this.connectDialog = null;
    this.passwordDialog = null;
    return this.exitSession([], '');
  }

  private answerAccept(line: string): SQLPlusResult {
    const pending = this.pendingAccept!;
    this.pendingAccept = null;
    const value = line.trim() === '' && pending.fallback !== null ? pending.fallback : line.trim();
    this.defines.set(pending.name, pending.numeric && /^-?\d+(?:\.\d+)?$/.test(value) ? { text: value.padStart(this.settings.numwidth), number: Number(value) } : { text: value });
    return this.ok();
  }

  private answerSubstitution(line: string): SQLPlusResult {
    const pending = this.pendingSubstitution!;
    const entry = pending.names[pending.answered];
    this.defines.set(entry.name, { text: line.trim() });
    pending.answered++;
    if (pending.answered < pending.names.length) return this.ok();
    this.pendingSubstitution = null;
    const result = pending.command === true ? this.processLineInner(pending.sql) : this.executeSql(pending.sql);
    for (const name of pending.names) if (!name.persist) this.defines.delete(name.name);
    return result;
  }

  private passwordChange: { readonly username: string; readonly password: string; readonly proxyUser?: string; readonly viaCommandLine: boolean; first: string | null; wasConnected: boolean } | null = null;

  pendingPasswordPrompt(): { readonly kind: 'password'; readonly promptText: string } | null {
    if (this.passwordChange === null) return null;
    return { kind: 'password', promptText: this.clientText(this.passwordChange.first === null ? 'New password: ' : 'Retype new password: ') };
  }

  private answerPasswordChange(line: string): SQLPlusResult {
    const change = this.passwordChange!;
    const done = (output: string[], logonFailed: boolean): SQLPlusResult => {
      const leftSession = change.wasConnected && !this.connected && output.includes('Password unchanged');
      this.passwordChange = null;
      return { output: this.clientTexts(leftSession ? [...output, NO_LONGER_CONNECTED] : output), exit: false, needsMoreInput: false, prompt: this.promptText(), logonFailed };
    };
    if (change.first === null) {
      change.first = line;
      return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText(), pendingInput: this.pendingPasswordPrompt()! };
    }
    if (change.first !== line) return done([ORACLE_ERRORS.SP2_0650, 'Password unchanged'], change.viaCommandLine);
    if (line === '') return done(['ERROR:', ORACLE_ERRORS.ORA_00988, '', 'Password unchanged'], change.viaCommandLine);
    const logons = this.successfulLogons;
    const outcome = this.login(change.username, change.password, false, change.proxyUser, line);
    if (this.connected) {
      const changed = done(['Password changed', '', ...outcome], false);
      return this.successfulLogons === logons ? changed : this.followedByProfiles(changed);
    }
    return done([...outcome, '', 'Password unchanged'], change.viaCommandLine);
  }

  private osAuthenticatedUser(): string {
    return `${this.db.instance.getParameter('os_authent_prefix') ?? ''}${this.osCtx.osUser}`.toUpperCase();
  }

  logOnAsOsUser(): string[] {
    return this.shownLines(this.greeted(this.login(this.osAuthenticatedUser(), '', false, undefined, undefined, undefined, true)));
  }

  logOn(username: string, password: string, asSysdba: boolean = false, administrativeRole?: Exclude<AdministrativeRole, 'SYSDBA'>): string[] {
    return this.shownLines(this.greeted(this.login(username, password, asSysdba, undefined, undefined, administrativeRole)));
  }

  private greeted(output: string[]): string[] {
    if (!this.connected || this.logonGreeting === null) return output;
    const { previousLogon, versionBanner } = this.logonGreeting;
    const greeting = this.silent ? [] : versionBanner === null ? [this.clientText(CONNECTED_TO_IDLE_INSTANCE), ''] : [
      ...(previousLogon === null ? [] : [this.clientText(`Last Successful login time: ${lastLogonText(previousLogon, this.language())}`)]),
      '', this.clientText('Connected to:'), ...versionBanner, '',
    ];
    return output.flatMap((line) => (line === CONNECTED || line === CONNECTED_TO_IDLE_INSTANCE ? greeting : [line]));
  }

  private resetServerOutput(): void {
    this.settings.serveroutput = false;
    this.settings.serveroutputSize = null;
    this.settings.serveroutputFormat = 'WORD_WRAPPED';
  }

  login(username: string, password: string, asSysdba: boolean = false, proxyUser?: string, newPassword?: string, administrativeRole?: Exclude<AdministrativeRole, 'SYSDBA'>, identifiedByOs = false): string[] {
    this.severedBy = null;
    const output: string[] = [];
    const clientNls = clientNlsOf(this.environmentVariable);
    if (clientNls.kind === 'invalid-environment') return ['ERROR:', ORACLE_ERRORS.ORA_12705];
    this.osCtx = { ...this.osCtx, nls: clientNls.kind === 'set' ? clientNls.nls : undefined };
    if (this.clientOnly && this.transport !== 'tcp') return ['ERROR:', this.serverText(ORACLE_ERRORS.ORA_12560)];
    if (!identifiedByOs && !asSysdba && administrativeRole === undefined && username !== '' && password === '' && newPassword === undefined) return ['ERROR:', this.serverText(ORACLE_ERRORS.ORA_01005)];

    if (this.connected) output.push(...this.disconnect());
    this.logonGreeting = null;

    this.lastPassword = password;
    if (this.netSession) {
      const answer = this.callOverOracleNet({
        call: OracleNetCallId.Logon,
        body: {
          username: asSysdba ? (username || 'SYS') : username,
          password,
          privilege: asSysdba ? 'SYSDBA' : administrativeRole,
          identity: oracleNetClientIdentity(this.osCtx),
          proxyUser,
          newPassword,
        },
      });
      if (answer.status === OracleNetCallStatus.Error) {
        output.push('ERROR:');
        output.push(...this.serverText(answer.error).split('\n'));
        this.offerPasswordChange(answer.error, username, password, asSysdba, proxyUser, newPassword);
        return output;
      }
      this.connectionPrivilege = asSysdba ? 'SYSDBA' : administrativeRole ?? null;
      this.sessionOpened();
      this.currentUser = sessionUserOf(asSysdba, administrativeRole, username);
      this.logonGreeting = answer.result?.logon ?? null;
      output.push(CONNECTED);
      return output;
    }
    try {
      let result: { sid: number; executor: OracleExecutor; previousLogon?: string | null };
      if (asSysdba) {
        // Remote (Oracle Net) SYSDBA authenticates against the password
        // file with the supplied credentials; a local bequeath
        // connection uses the OS dba group instead.
        result = this.db.connectAsSysdba(this.osCtx, {
          username: username || 'SYS', password, transport: this.transport,
        });
        this.connectionPrivilege = 'SYSDBA';
      } else if (administrativeRole !== undefined) {
        result = this.db.connectAsRole(administrativeRole, this.osCtx, { username: username || administrativeRole, password, transport: this.transport });
        this.connectionPrivilege = administrativeRole;
      } else {
        result = this.db.connect(username, password, this.osCtx, this.transport, proxyUser, newPassword);
        this.connectionPrivilege = null;
      }
      this.executor = result.executor;
      this.sid = result.sid;
      this.enterConnectService();
      this.sessionOpened();
      this.currentUser = sessionUserOf(asSysdba, administrativeRole, username);
      const idle = this.db.instance.state === 'SHUTDOWN';
      this.logonGreeting = { previousLogon: result.previousLogon ?? null, versionBanner: idle ? null : this.db.instance.getVersionBanner() };

      if (this.executor) {
        this.executor.updateContext({
          serverOutput: this.settings.serveroutput,
          serverOutputLimit: this.settings.serveroutputSize,
          feedback: this.settings.feedback,
          timing: this.settings.timing,
        });
        // Phase 7: bind sessionId for oracle.session.*/transaction.*/dml.*/ddl.* events.
        this.executor.setSessionId(String(this.sid));
        this.executor.recordSqlPlusLogonCalls();
      }
      // Phase 7: emit oracle.session.connected on the same bus as the instance.
      this.db.instance.getBus().publish({
        topic: 'oracle.session.connected',
        payload: {
          deviceId: this.db.instance.getDeviceId(),
          sid: this.db.instance.config.sid,
          sessionId: String(this.sid),
          schema: this.currentUser,
          role: asSysdba ? 'SYSDBA' : undefined,
        },
      });

      output.push(idle ? CONNECTED_TO_IDLE_INSTANCE : CONNECTED);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      output.push(`ERROR:`);
      output.push(...this.serverText(msg).split('\n'));
      this.offerPasswordChange(msg, username, password, asSysdba, proxyUser, newPassword);
    }

    return output;
  }

  private offerPasswordChange(message: string, username: string, password: string, asSysdba: boolean, proxyUser: string | undefined, newPassword: string | undefined): void {
    if (asSysdba || newPassword !== undefined || oracleErrorCode(message) !== 28001) return;
    this.passwordChange = { username, password, proxyUser, viaCommandLine: !this.loginFromConnect, first: null, wasConnected: false };
  }

  get passwordChangeOffered(): boolean {
    return this.passwordChange !== null;
  }

  passwordChangeHeader(): string[] {
    return this.passwordChange === null ? [] : ['', '', this.clientText(`Changing password for ${this.passwordChange.username}`)];
  }

  private loginFromConnect = false;

  disconnect(): string[] {
    this.fetchedTypeVersions.clear();
    this.closeStatisticsSession();
    let refusedLogoff: string | null = null;
    if (this.netSession) {
      refusedLogoff = this.leaveOracleNetSession();
    } else if (this.connected && this.sid) {
      refusedLogoff = this.db.disconnect(this.sid);
      // Phase 7: announce the disconnect on the bus.
      this.db.instance.getBus().publish({
        topic: 'oracle.session.disconnected',
        payload: {
          deviceId: this.db.instance.getDeviceId(),
          sid: this.db.instance.config.sid,
          sessionId: String(this.sid),
        },
      });
    }
    this.executor = null;
    this.sid = 0;
    this.connected = false;
    this.currentUser = '';
    this.serverCurrentSchema = null;
    this.connectionPrivilege = null;
    return refusedLogoff === null ? [] : ['ERROR:', ...refusedLogoff.split('\n'), '', ''];
  }

  private leaveOracleNetSession(): string | null {
    const answer = this.connected ? this.callOverOracleNet({ call: OracleNetCallId.Logoff, body: {} }) : null;
    this.netSession?.close();
    this.netSession = null;
    this.db = this.localDb;
    return answer?.status === OracleNetCallStatus.Error ? answer.error : null;
  }

  private takeLeave(): string[] {
    const farewell = this.farewellLines();
    const { translator, characterSet } = { translator: this.translator(), characterSet: this.characterSet() };
    const complications = this.disconnect();
    const told = complications.length === 0 || farewell.length === 0 ? farewell : [...farewell.slice(0, -1), `${farewell.at(-1)} (with complications)`];
    return [...complications, ...told.map((line) => characterSet.fromServer(translator.clientText(line)))];
  }

  private leaveCurrentConnection(): void {
    if (this.connected || this.netSession) this.disconnect();
  }

  /**
   * Transparent TAF reconnect: an ADDRESS_LIST resolution just returned a
   * different, still-reachable database than the one this session was
   * bound to (see executeSql's per-statement recheck) — rebind to it with
   * the same credentials the session originally connected with, exactly
   * like a real Oracle client's FAILOVER_MODE reconnects without
   * prompting. On failure the stale executor is left in place; the next
   * statement's recheck will surface the failure via `!recheck.ok`.
   */
  private enterConnectService(): void {
    if (this.transport === 'tcp' && this.connectService !== null) this.db.bindSessionToService(this.sid, this.connectService);
  }

  private changeInstanceState(command: string): SQLPlusResult {
    const before = this.db.instance.startupTime;
    const result = this.executeSql(command);
    if (this.netSession !== null || !this.connected || this.connectionPrivilege === null) return result;
    if (this.db.instance.state === 'SHUTDOWN') {
      if (before !== null) this.db.attachToIdleInstance(this.sid);
      return result;
    }
    if (this.db.instance.startupTime === before) return result;
    const failure = result.output.find(line => /^ORA-\d{5}:/.test(line));
    const outcome: StartupOutcome = {
      requested: /\bNOMOUNT\b/i.test(command) ? 'NOMOUNT' : /\bMOUNT\b/i.test(command) ? 'MOUNT' : undefined,
      reached: this.db.instance.state, returncode: failure === undefined ? 0 : oracleErrorCode(failure),
    };
    this.db.attachToIdleInstance(this.sid);
    this.db.abandonIdleSession(this.sid, outcome);
    this.reconnect(true);
    this.executor?.setSessionId(String(this.sid));
    this.db.auditSessionAfterStartup(this.sid, outcome);
    return result;
  }

  private failoverReconnect(newDb: OracleDatabase): void {
    this.db = newDb;
    this.reconnect(false);
  }

  private reconnect(followsStartup: boolean): void {
    try {
      const privilege = this.connectionPrivilege;
      const result = privilege === 'SYSDBA'
        ? this.db.connectAsSysdba(this.osCtx, {
            username: this.currentUser || 'SYS', password: this.lastPassword, transport: this.transport, followsStartup,
          })
        : privilege !== null
          ? this.db.connectAsRole(privilege, this.osCtx, { username: privilege, password: this.lastPassword, transport: this.transport, followsStartup })
          : this.db.connect(this.currentUser, this.lastPassword, this.osCtx, this.transport);
      this.executor = result.executor;
      this.sid = result.sid;
      this.enterConnectService();
    } catch {
      /* Reconnect to the newly-resolved address failed too; leave the
         stale executor bound so the caller's statement still errors out
         through the normal `!this.executor` guard rather than throwing here. */
    }
  }

  /**
   * Process a line of input. Returns structured result.
   *
   * This wrapper owns the SPOOL capture: like the real client, the
   * spool file records the prompt + command line followed by whatever
   * the command printed (SET TRIMSPOOL ON strips trailing blanks).
   */
  private atHostTime<T>(run: () => T): T {
    return withHostClock(this.db.instance.hostClock(), run);
  }

  processLine(line: string): SQLPlusResult {
    return settle(this.processLineSliced(line, Infinity));
  }

  processLineSliced(entered: string, sliceMs: number): SQLPlusResult {
    const line = this.characterSet().typed(entered);
    if (this.passwordChange !== null) return this.answerPasswordChange(line);
    const readPrompt = this.pendingReadPrompt();
    if (readPrompt !== null) this.recordInSpool([`${readPrompt}${this.readIsHidden() ? '' : line}`]);
    else if (!this.silent) this.recordInSpool([`${this.lastPromptShown ?? this.promptText()}${line}`]);
    return through<SQLPlusResult>(
      (run) => this.atHostTime(run),
      () => this.withLineSlice(sliceMs, () => (readPrompt === null ? this.processLineInner(line) : this.answerRead(line))),
      (settled) => this.atHostTime(() => {
        let result = settled;
        this.recordInSpool(result.spooled ?? result.output);
        this.flushSpool();
        this.closeSpoolIfAsked();
        if (/^SP2-(?:0042|0734): /.test(result.output[0] ?? '')) {
          if (++this.unknownCommandStreak === UNKNOWN_COMMAND_HINT_AFTER) {
            this.unknownCommandStreak = 0;
            result = { ...result, output: [...result.output, ...this.clientText(ORACLE_ERRORS.SP2_0044).split('\n')] };
          }
        } else {
          this.unknownCommandStreak = 0;
        }
        if (this.silent) result = { ...result, prompt: this.pendingReadPrompt() ?? '' };
        this.lastPromptShown = result.prompt;
        return this.onScreen(result);
      }),
    );
  }

  private unknownCommandStreak = 0;
  private lineSliceMs = Infinity;
  private lineDepth = 0;

  private withLineSlice<T>(sliceMs: number, run: () => T): T {
    const previous = this.lineSliceMs;
    this.lineSliceMs = sliceMs;
    try {
      return run();
    } finally {
      this.lineSliceMs = previous;
    }
  }

  private processLineInner(line: string): SQLPlusResult {
    this.lineDepth++;
    try {
      return this.dispatchLine(line);
    } finally {
      this.lineDepth--;
    }
  }

  private commandContinuation: string | null = null;
  private blockCommentOpen = false;

  private afterBlockComment(text: string): SQLPlusResult {
    const close = text.indexOf('*/');
    if (close === -1) {
      this.blockCommentOpen = true;
      return this.ok();
    }
    this.blockCommentOpen = false;
    const rest = text.slice(close + 2).trim();
    return rest === '' ? this.ok() : this.dispatchLine(rest);
  }

  private dispatchLine(line: string): SQLPlusResult {
    const separatedCommand = this.separatedCommandPending;
    this.separatedCommandPending = false;
    if (this.blockCommentOpen) return this.afterBlockComment(line.trim());
    if (this.settings.sqlprefix !== '' && line.startsWith(this.settings.sqlprefix)) return this.prefixedCommand(line.slice(this.settings.sqlprefix.length));
    if (this.commandContinuation !== null && !this.plsqlMode) {
      line = `${this.commandContinuation} ${line.trimEnd()}`;
      this.commandContinuation = null;
    }
    const trimmed = line.trim();
    const typedLine = line.trimEnd();

    if (!this.plsqlMode && this.sqlBuffer.length > 0 && endsWithContinuationMark(typedLine)) {
      this.commandContinuation = typedLine.slice(0, -1);
      return { output: [], exit: false, needsMoreInput: true, prompt: SQL_CONTINUE_PROMPT };
    }

    if (this.plsqlMode) {
      return this.handlePLSQLLine(trimmed, typedLine);
    }

    if (this.sqlBuffer.length > 0) {
      if (trimmed === '/') {
        return this.executeBuffer();
      }
      if (typedLine === BLOCK_TERMINATOR || (trimmed === '' && !this.settings.sqlblanklines)) return this.keepCollectedInBuffer();
      const lastLine = this.withoutSqlTerminator(typedLine);
      if (lastLine !== null) {
        this.sqlBuffer += '\n' + lastLine;
        return this.executeBuffer();
      }
      this.sqlBuffer += '\n' + typedLine;
      this.lineNumber++;
      return { output: [], exit: false, needsMoreInput: true, prompt: this.linePrompt() };
    }

    // Fresh input line
    if (!trimmed || typedLine === BLOCK_TERMINATOR) {
      return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    if (trimmed.startsWith('--') || /^REM(?:A(?:R(?:K)?)?)?(?:\s|$)/i.test(trimmed)) return this.ok();
    if (trimmed.startsWith('/*')) return this.afterBlockComment(trimmed.slice(2));

    if (this.settings.cmdsep !== '' && trimmed.includes(this.settings.cmdsep)) {
      const commands = trimmed.split(this.settings.cmdsep).filter(command => command.trim() !== '');
      return commands.length === 0 ? this.ok() : this.dispatchSeparated(commands);
    }

    const upper = trimmed.toUpperCase();

    const commandLineStart = this.commandLineStartPending;
    this.commandLineStartPending = false;
    const restricted = commandLineStart ? null : restrictedCommandLabel(trimmed, this.restrictLevel);
    if (restricted !== null) return this.ok([this.clientText(oracleError(ORACLE_ERRORS.SP2_0738, restricted))]);

    if (endsWithContinuationMark(trimmed) && (this.commands.some(command => command.matches(upper, trimmed)) || this.isSqlStart(upper))) {
      this.commandContinuation = trimmed.slice(0, -1);
      return { output: [], exit: false, needsMoreInput: true, prompt: SQL_CONTINUE_PROMPT };
    }

    for (const command of this.commands) {
      if (command.matches(upper, trimmed)) {
        const text = command.readsTerminator === true ? trimmed : withoutCommandTerminator(trimmed, this.settings.sqlterminator);
        if (command.keepsTypedText === true) return this.spoken(command, command.run(text, text.toUpperCase()));
        const scanned = this.scanned(text);
        if (scanned.undefinedReferences.length > 0) {
          this.pendingSubstitution = { sql: line, names: [...scanned.undefinedReferences], answered: 0, command: true };
          return this.ok();
        }
        const result = this.spoken(command, command.run(scanned.text, scanned.text.toUpperCase()));
        return scanned.warnings.length === 0 ? result : { ...result, output: [...scanned.warnings, ...result.output] };
      }
    }

    if (opensStoredUnit(upper)) {
      this.plsqlMode = true;
      this.plsqlUnitMode = true;
      this.plsqlDepth = 0;
      this.sqlBuffer = typedLine;
      this.lineNumber = 2;
      return { output: [], exit: false, needsMoreInput: true, prompt: this.linePrompt() };
    }

    if (this.isSqlStart(upper)) {
      const statement = this.withoutSqlTerminator(typedLine);
      if (statement !== null) return this.executeSql(statement);
      this.sqlBuffer = typedLine;
      this.lineNumber = 2;
      return { output: [], exit: false, needsMoreInput: true, prompt: `  2  ` };
    }

    if (upper.startsWith('STARTUP') || upper.startsWith('SHUTDOWN')) {
      const result = this.changeInstanceState(trimmed);
      this.learnVersionBannerOnceStarted();
      return result;
    }

    if (ANONYMOUS_BLOCK_START.test(upper)) {
      return this.startPLSQLBlock(typedLine);
    }

    if (upper.startsWith('RECOVER')) {
      return { output: this.recover(trimmed), exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    // Unknown command
    const written = (separatedCommand ? line.trimStart() : trimmed).replace(/;\s*$/, '');
    return { output: [this.clientText(written.length <= UNKNOWN_COMMAND_ECHO_LENGTH ? oracleError(ORACLE_ERRORS.SP2_0042, written) : oracleError(ORACLE_ERRORS.SP2_0734, written.substring(0, UNKNOWN_COMMAND_ECHO_LENGTH)))], exit: false, needsMoreInput: false, prompt: this.promptText(), restOfLineIgnored: true };
  }


  private dispatchSeparated(commands: readonly string[]): SQLPlusResult {
    this.separatedCommandPending = true;
    return this.thenDispatch(this.dispatchLine(commands[0]), commands.slice(1));
  }

  private thenDispatch(result: SQLPlusResult, rest: readonly string[]): SQLPlusResult {
    if (rest.length === 0 || result.exit || result.restOfLineIgnored === true) return result;
    const pending = result.continuation;
    if (pending !== undefined) return { ...result, continuation: () => this.thenDispatch(pending(), rest) };
    const after = this.dispatchSeparated(rest);
    return { ...after, output: [...result.output, ...after.output] };
  }

  private ok(output: string[] = []): SQLPlusResult {
    return { output, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private serverLanguage: string | null = null;

  private clientLanguage(): string {
    const nls = clientNlsOf(this.environmentVariable);
    return nls.kind === 'set' ? nls.nls.language : DEFAULT_MESSAGE_LANGUAGE;
  }

  private language(): string {
    if (!this.connected) return this.clientLanguage();
    if (this.netSession !== null) return this.serverLanguage ?? this.clientLanguage();
    return this.executor?.messageLanguage() ?? this.clientLanguage();
  }

  private translator(): MessageTranslator {
    return messageTranslatorOf(this.language());
  }

  shownText(text: string): string {
    return this.characterSet().shown(this.clientText(text));
  }

  private feedbackText(text: string): string {
    return this.characterSet().fromServer(this.translator().feedback(text));
  }

  private clientText(text: string): string {
    return this.characterSet().fromServer(this.translator().clientText(text));
  }

  private clientTexts(lines: readonly string[]): string[] {
    return lines.map((line) => this.clientText(line));
  }

  private serverText(message: string): string {
    return this.connected || raisedByOracleClient(message) ? this.characterSet().fromServer(this.translator().error(message)) : message;
  }

  private verifyLines(scanned: ScannedText): string[] {
    const listing = verifyListing(scanned);
    return this.language() === DEFAULT_MESSAGE_LANGUAGE ? listing : this.displayed(this.clientTexts(listing), 'tabbed');
  }

  private spoken(command: SqlPlusCommand, result: SQLPlusResult): SQLPlusResult {
    if (command.speech === 'none' || result.output.length === 0) return result;
    const spokenLines = command.speech === 'errors'
      ? result.output.map((line) => (CLIENT_ERROR_LINE.test(line) ? this.clientText(line) : line))
      : this.clientTexts(result.output);
    return { ...result, output: spokenLines };
  }

  errorReport(messages: readonly string[]): string[] {
    return ['ERROR:', ...messages.flatMap(message => this.wrapErrorMessage(message).split('\n')), ...ERROR_BLOCK_END];
  }

  private farewellLines(): string[] {
    if (this.silent || !this.connected) return [];
    const versionBanner = this.logonGreeting === null ? this.db.instance.getVersionBanner() : this.logonGreeting.versionBanner;
    if (versionBanner === null) return ['Disconnected'];
    const [product, version] = versionBanner;
    return [`Disconnected from ${product}`, version];
  }

  private learnVersionBannerOnceStarted(): void {
    if (this.logonGreeting === null || this.logonGreeting.versionBanner !== null || this.db.instance.state === 'SHUTDOWN') return;
    this.logonGreeting = { ...this.logonGreeting, versionBanner: this.db.instance.getVersionBanner() };
  }

  private exitStatusContext(): ExitStatusContext {
    return {
      substitution: (name) => this.definedValue(name),
      bind: (name) => this.bindVariables.get(name),
      sqlCode: () => this.lastSqlCode,
      osCode: () => this.lastOsCode,
    };
  }

  private endTransaction(transaction: ContinueTransaction): string[] {
    if (transaction === 'NONE' || !this.connected) return [];
    const kept = { action: this.sqlErrorAction, statement: this.lastStatement, line: this.editLine, sqlCode: this.lastSqlCode };
    this.sqlErrorAction = CONTINUE_WITHOUT_TRANSACTION;
    try {
      return settle(this.executeSql(transaction)).output;
    } finally {
      this.sqlErrorAction = kept.action;
      this.lastStatement = kept.statement;
      this.editLine = kept.line;
      this.lastSqlCode = kept.sqlCode;
    }
  }

  private exitSession(before: readonly string[], clause: string, after: readonly string[] = []): SQLPlusResult {
    const decision = decideExit(clause, this.exitStatusContext());
    if (decision.transaction === 'ROLLBACK') this.endTransaction('ROLLBACK');
    const farewell = this.takeLeave();
    return { output: [...before, ...decision.lines, ...after, ...farewell], exit: true, exitCode: decision.status, needsMoreInput: false, prompt: '' };
  }

  private afterSqlError(output: readonly string[], tail: readonly string[] = []): SQLPlusResult {
    const action = this.sqlErrorAction;
    if (action.kind === 'exit') return this.exitSession(output, action.clause);
    return this.ok([...output, ...this.endTransaction(action.transaction), ...tail]);
  }

  private afterOsError(reported: readonly string[], error: OsError, reportedOnExit: boolean): SQLPlusResult {
    this.lastOsCode = error.code;
    const action = this.osErrorAction;
    if (action.kind === 'exit') return this.exitSession(reportedOnExit ? reported : [], action.clause, [osMessage(error)]);
    return this.ok([...reported, ...this.endTransaction(action.transaction)]);
  }

  private handleWhenever(command: string): SQLPlusResult {
    const words = command.split(/\s+/);
    if (words.length === 1) return this.ok([oracleError(ORACLE_ERRORS.SP2_0042, words[0])]);
    const condition = wheneverCondition(command);
    if (condition === null) return this.ok([oracleError(ORACLE_ERRORS.SP2_0734, command.substring(0, UNKNOWN_COMMAND_ECHO_LENGTH))]);
    const outcome = parseWhenever(condition, command);
    if (outcome.kind === 'usage') return this.ok([...outcome.lines]);
    if (outcome.condition === 'SQLERROR') this.sqlErrorAction = outcome.action;
    else this.osErrorAction = outcome.action;
    return this.ok();
  }

  private buildCommands(): SqlPlusCommand[] {
    const exact = (...names: string[]): CommandMatcher =>
      (u) => names.some(n => u === n || u === `${n};`);
    const wordOrPrefix = (...names: string[]): CommandMatcher =>
      (u) => names.some(n => u === n || u === `${n};` || u.startsWith(`${n} `));
    const prefixOnly = (...names: string[]): CommandMatcher =>
      (u) => names.some(n => u.startsWith(`${n} `));

    return [
      {
        name: 'EXIT',
        matches: wordOrPrefix('EXIT', 'QUIT'),
        run: (trimmed) => this.exitSession([], trimmed.replace(/^\S+/, '')),
      },
      {
        name: 'WHENEVER',
        matches: (u) => /^WHENEVER(?:\s|;|$)/.test(u),
        run: (trimmed) => this.handleWhenever(trimmed),
      },
      {
        name: '/',
        speech: 'none',
        matches: (_u, t) => t === '/',
        run: () => {
          if (this.lastStatement) return this.runStatement(this.lastStatement);
          return this.ok([this.clientText(ORACLE_ERRORS.SP2_0103)]);
        },
      },
      {
        name: 'LINE',
        speech: 'errors',
        matches: (_u, t) => /^\d+$/.test(t),
        run: (trimmed) => this.listBuffer(trimmed),
      },
      {
        name: 'RUN',
        speech: 'none',
        matches: (_u, t) => /^R(?:UN)?\s*;?$/i.test(t),
        run: () => {
          if (!this.lastStatement) return this.ok([this.clientText(ORACLE_ERRORS.SP2_0103)]);
          const lines = this.bufferLines();
          this.editLine = lines.length - 1;
          const listed = lines.map((_, index) => this.showBufferLine(lines, index));
          const executed = this.runStatement(this.lastStatement);
          return { ...executed, output: [...listed, ...executed.output] };
        },
      },
      {
        name: 'LIST',
        speech: 'errors',
        matches: (_u, t) => /^L(?:I(?:ST?)?)?(?:\s|;|$)/i.test(t),
        run: (trimmed) => this.listBuffer(trimmed.replace(/^\S+\s*/, '').trim()),
      },
      {
        name: 'CHANGE',
        speech: 'errors',
        keepsTypedText: true,
        readsTerminator: true,
        matches: (_u, t) => /^C(?:HANGE)?(?:\s+\S|[/!#,|])/i.test(t),
        run: (trimmed) => this.changeBufferLine(trimmed.replace(/^C(?:HANGE)?\s*/i, '')),
      },
      {
        name: 'APPEND',
        speech: 'errors',
        keepsTypedText: true,
        readsTerminator: true,
        matches: (_u, t) => /^A(?:PPEND)?(?:\s|$)/i.test(t),
        run: (trimmed) => this.appendToBufferLine(trimmed.replace(/^\S+\s?/, '')),
      },
      {
        name: 'INPUT',
        speech: 'errors',
        keepsTypedText: true,
        readsTerminator: true,
        matches: (_u, t) => /^I(?:NPUT)?\s+\S/i.test(t),
        run: (trimmed) => this.inputBufferLine(trimmed.replace(/^\S+\s+/, '')),
      },
      {
        name: 'SAVE',
        matches: (_u, t) => /^SAV(?:E)?\s+\S/i.test(t),
        run: (trimmed) => this.saveBuffer(trimmed.replace(/^\S+\s+/, '')),
      },
      {
        name: 'GET',
        speech: 'errors',
        matches: (_u, t) => /^GET\s+\S/i.test(t),
        run: (trimmed) => this.getBuffer(trimmed.replace(/^\S+\s+/, '')),
      },
      {
        name: 'DEL',
        matches: (_u, t) => /^DEL(?:\s|;|$)/i.test(t),
        run: (trimmed) => this.deleteBufferLine(trimmed.replace(/^DEL\s*/i, '').trim()),
      },
      {
        name: 'SET TRANSACTION',
        speech: 'none',
        readsTerminator: true,
        keepsTypedText: true,
        matches: (_u, t) => /^SET\s+(TRANSACTION|ROLE|CONSTRAINTS?)\b/i.test(t),
        run: (trimmed) => {
          const statement = this.withoutSqlTerminator(trimmed);
          if (statement !== null) return this.executeSql(statement);
          this.sqlBuffer = trimmed;
          this.lineNumber = 2;
          return { output: [], exit: false, needsMoreInput: true, prompt: '  2  ' };
        },
      },
      {
        name: 'SET',
        matches: (u) => u === 'SET' || u.startsWith('SET '),
        run: (trimmed) => (trimmed.length === 3 ? this.ok([ORACLE_ERRORS.SP2_0545]) : this.handleSet(trimmed.substring(4).trim())),
      },
      {
        name: 'SHOW',
        matches: (u) => /^SHOW?(?:\s|$)/.test(u),
        run: (trimmed) => {
          const options = trimmed.replace(/^\S+/, '');
          return this.handleShow(this.withoutSqlTerminator(options) ?? options);
        },
      },
      {
        name: 'DESCRIBE',
        matches: (u) => /^DESC(?:R(?:I(?:B(?:E)?)?)?)?(?:\s|$)/.test(u),
        run: (trimmed) => this.handleDescribe(trimmed.replace(/^\S+/, '').trim()),
      },
      {
        name: 'DISCONNECT',
        matches: (u) => u === 'DISCONNECT' || u === 'DISC',
        run: () => {
          if (!this.connected) return this.ok();
          const farewell = this.takeLeave();
          this.severedBy = null;
          return this.ok(farewell);
        },
      },
      {
        name: 'CONNECT',
        speech: 'none',
        matches: wordOrPrefix('CONN', 'CONNECT'),
        run: (trimmed, upper) => {
          return this.connectCommand(upper.startsWith('CONN ') ? trimmed.substring(5).trim() : trimmed.substring(8).trim());
        },
      },
      {
        name: 'PASSWORD',
        speech: 'none',
        matches: wordOrPrefix('PASSW', 'PASSWO', 'PASSWOR', 'PASSWORD'),
        run: (trimmed) => this.passwordCommand(trimmed.replace(/^\S+/, '').replace(/;\s*$/, '').trim()),
      },
      {
        name: 'HELP',
        matches: (u) => u === 'HELP' || u === 'HELP INDEX',
        run: () => this.handleHelp(),
      },
      {
        name: 'CLEAR',
        matches: (u) => /^CL(?:E(?:AR?)?)?(?:\s|$)/.test(u),
        run: (trimmed) => this.handleClear(trimmed.replace(/^\S+/, '').trim()),
      },
      {
        name: 'BREAK',
        matches: wordOrPrefix('BREAK', 'BRE', 'BREA'),
        run: (trimmed) => this.ok(this.reportSpecs.runBreak(trimmed.replace(/^\S+\s*/, '').trim()).output),
      },
      {
        name: 'COMPUTE',
        matches: wordOrPrefix('COMPUTE', 'COMP', 'COMPU', 'COMPUT'),
        run: (trimmed) => this.ok(this.reportSpecs.runCompute(trimmed.replace(/^\S+\s*/, '').trim()).output),
      },
      {
        name: 'TTITLE',
        matches: wordOrPrefix('TTITLE', 'TTI', 'TTIT', 'TTITL'),
        run: (trimmed) => {
          const answer = runTitleCommand('ttitle', this.topTitle, trimmed.replace(/^\S+/, ''));
          this.topTitle = answer.title;
          return this.ok(answer.output);
        },
      },
      {
        name: 'BTITLE',
        matches: wordOrPrefix('BTITLE', 'BTI', 'BTIT', 'BTITL'),
        run: (trimmed) => {
          const answer = runTitleCommand('btitle', this.bottomTitle, trimmed.replace(/^\S+/, ''));
          this.bottomTitle = answer.title;
          return this.ok(answer.output);
        },
      },
      {
        name: 'REPHEADER',
        matches: wordOrPrefix('REPHEADER', 'REPH', 'REPHE', 'REPHEA', 'REPHEAD', 'REPHEADE'),
        run: (trimmed) => {
          const answer = runTitleCommand('repheader', this.reportHeader, trimmed.replace(/^\S+/, ''));
          this.reportHeader = answer.title;
          return this.ok(answer.output);
        },
      },
      {
        name: 'REPFOOTER',
        matches: wordOrPrefix('REPFOOTER', 'REPF', 'REPFO', 'REPFOO', 'REPFOOT', 'REPFOOTE'),
        run: (trimmed) => {
          const answer = runTitleCommand('repfooter', this.reportFooter, trimmed.replace(/^\S+/, ''));
          this.reportFooter = answer.title;
          return this.ok(answer.output);
        },
      },
      {
        name: 'SPOOL',
        matches: (u) => u === 'SPOOL' || u.startsWith('SPOOL '),
        run: (trimmed) => this.handleSpool(trimmed.substring(5).trim()),
      },
      {
        name: 'PROMPT',
        speech: 'none',
        matches: (u) => u === 'PROMPT' || u.startsWith('PROMPT '),
        run: (trimmed) => this.ok(this.tabbed([trimmed.substring('PROMPT'.length).trimStart()])),
      },
      {
        name: 'HOST',
        speech: 'none',
        matches: (u) => u === 'HOST' || u.startsWith('HOST ') || u.startsWith('!'),
        run: (trimmed) => this.handleHost(trimmed),
      },
      {
        name: 'ORADEBUG',
        matches: wordOrPrefix('ORADEBUG'),
        run: (trimmed) => (this.currentUser === 'SYS' ? this.handleOradebug(trimmed) : this.insufficientPrivileges()),
      },
      {
        name: 'USERACT',
        matches: wordOrPrefix('USERACT'),
        run: (trimmed) => this.handleUserAct(trimmed),
      },
      {
        name: 'PMON',
        matches: exact('PMON SWEEP'),
        run: () => {
          const n = this.db.idleMonitor.sweep();
          return this.ok([`PMON sweep complete — ${n.length} session(s) sniped.`]);
        },
      },
      {
        name: 'SECDEMO',
        matches: wordOrPrefix('SECDEMO'),
        run: (trimmed) => this.handleSecDemo(trimmed),
      },
      {
        name: 'ARCHIVE LOG LIST',
        matches: wordOrPrefix('ARCHIVE LOG LIST'),
        run: () => (ADMINISTRATIVE_USERS.has(this.currentUser) ? this.handleArchiveLogList() : this.insufficientPrivileges()),
      },
      {
        name: 'EXECUTE',
        speech: 'none',
        keepsTypedText: true,
        readsTerminator: true,
        matches: wordOrPrefix('EXEC', 'EXECUTE'),
        run: (trimmed) => {
          const undeclared = this.firstUndeclaredBind(trimmed);
          if (undeclared !== null) return { output: [this.clientText(oracleError(ORACLE_ERRORS.SP2_0552, undeclared))], exit: false, needsMoreInput: false, prompt: this.promptText() };
          const block = anonymousBlockOfExecute(trimmed);
          if (block === null) return this.executeSql(trimmed);
          this.blockSource = { executed: block, written: trimmed, entersBuffer: false };
          return this.executeSql(block);
        },
      },
      {
        name: 'START',
        speech: 'none',
        matches: (u, t) => t.startsWith('@') || u.startsWith('START '),
        run: (trimmed) => this.runScript(trimmed),
      },
      {
        name: 'COLUMN',
        matches: (u) => u === 'COLUMN' || u.startsWith('COLUMN ') || u.startsWith('COL '),
        run: (trimmed, upper) =>
          this.handleColumn(trimmed.substring(upper.startsWith('COL ') ? 4 : 6).trim()),
      },
      {
        name: 'ACCEPT',
        matches: (u) => u === 'ACCEPT' || u.startsWith('ACCEPT ') || u.startsWith('ACC '),
        run: (trimmed) => this.handleAccept(trimmed.replace(/^\S+\s*/, '')),
      },
      {
        name: 'DEFINE',
        matches: (u) => u === 'DEFINE' || u.startsWith('DEFINE '),
        run: (trimmed) => this.handleDefine(trimmed.substring(6).trim()),
      },
      {
        name: 'UNDEFINE',
        matches: (u) => u === 'UNDEFINE' || u.startsWith('UNDEFINE ') || u.startsWith('UNDEF '),
        run: (trimmed) => {
          for (const word of trimmed.replace(/^\S+\s*/, '').split(/\s+/).filter(w => w.length > 0)) this.defines.delete(word.toUpperCase());
          return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText() };
        },
      },
      {
        name: 'VARIABLE',
        matches: (u) => u === 'VARIABLE' || u === 'VAR' || u.startsWith('VARIABLE ') || u.startsWith('VAR '),
        run: (trimmed, upper) => {
          return this.handleVariable(trimmed.replace(/^\S+/, '').trim());
        },
      },
      {
        name: 'PRINT',
        speech: 'errors',
        matches: (u) => u === 'PRINT' || u.startsWith('PRINT '),
        run: (trimmed) => this.handlePrint(trimmed.substring(5).trim()),
      },
      {
        name: 'EDIT',
        matches: (u) => u === 'EDIT' || u.startsWith('EDIT '),
        run: () => this.ok(['SP2-0107: Nothing to save.']),
      },
    ];
  }

  private startPLSQLBlock(line: string): SQLPlusResult {
    this.plsqlMode = true;
    this.plsqlDepth = 0;
    this.sqlBuffer = line;
    this.lineNumber = 2;

    // Count initial depth
    this.updatePLSQLDepth(line);
    return { output: [], exit: false, needsMoreInput: true, prompt: this.linePrompt() };
  }

  private handlePLSQLLine(trimmed: string, raw: string): SQLPlusResult {
    if (trimmed === '/') {
      return this.executePLSQLBuffer();
    }
    if (raw === BLOCK_TERMINATOR) return this.keepCollectedInBuffer();
    this.sqlBuffer += '\n' + raw;
    this.lineNumber++;
    this.updatePLSQLDepth(trimmed);
    return { output: [], exit: false, needsMoreInput: true, prompt: this.linePrompt() };
  }

  private updatePLSQLDepth(line: string): void {
    const upper = line.toUpperCase();
    const withoutClosers = upper.replace(/\bEND(\s+\w+)?\s*;/g, ' ; ');

    let m;
    const openers = /\b(BEGIN|LOOP|CASE)\b/gi;
    while ((m = openers.exec(withoutClosers)) !== null) this.plsqlDepth++;

    if (/\bIF\b/.test(withoutClosers) && /\bTHEN\b/.test(withoutClosers)) this.plsqlDepth++;

    const closers = /\bEND(\s+(IF|LOOP|CASE|\w+))?\s*;/gi;
    while ((m = closers.exec(upper)) !== null) this.plsqlDepth--;
  }

  private keepCollectedInBuffer(): SQLPlusResult {
    const collected = this.sqlBuffer;
    this.sqlBuffer = '';
    this.lineNumber = 0;
    this.plsqlMode = false;
    this.plsqlUnitMode = false;
    this.plsqlDepth = 0;
    this.lastStatement = collected;
    this.editLine = Math.max(0, collected.split('\n').length - 1);
    return this.ok();
  }

  private collecting(): boolean {
    return this.plsqlMode || this.sqlBuffer.length > 0;
  }

  private prefixedCommand(text: string): SQLPlusResult {
    if (!this.collecting()) return text.trim() === '' ? this.ok() : this.dispatchLine(text);
    const entered = { sqlBuffer: this.sqlBuffer, lineNumber: this.lineNumber, plsqlMode: this.plsqlMode, plsqlUnitMode: this.plsqlUnitMode, plsqlDepth: this.plsqlDepth };
    this.lastStatement = this.sqlBuffer;
    this.editLine = Math.max(0, this.lastStatement.split('\n').length - 1);
    const stillEntering = (result: SQLPlusResult): SQLPlusResult => ({ ...result, needsMoreInput: true, prompt: this.linePrompt() });
    if (text.trim() === '') return stillEntering(this.ok());
    this.sqlBuffer = '';
    this.lineNumber = 0;
    this.plsqlMode = false;
    this.plsqlUnitMode = false;
    this.plsqlDepth = 0;
    const result = this.dispatchLine(text);
    if (this.commands.some(command => (command.name === '/' || command.name === 'RUN') && command.matches(text.trim().toUpperCase(), text.trim()))) return result;
    this.sqlBuffer = entered.sqlBuffer;
    this.lineNumber = entered.lineNumber;
    this.plsqlMode = entered.plsqlMode;
    this.plsqlUnitMode = entered.plsqlUnitMode;
    this.plsqlDepth = entered.plsqlDepth;
    return stillEntering(result);
  }

  private runStatement(text: string): SQLPlusResult {
    if (!opensPlsqlBlock(text)) return this.executeSql(text);
    this.blockSource = { executed: text, written: text, entersBuffer: true };
    return this.executeSql(text);
  }

  private executePLSQLBuffer(): SQLPlusResult {
    const sql = this.sqlBuffer;
    this.sqlBuffer = '';
    this.lineNumber = 0;
    this.plsqlMode = false;
    this.plsqlUnitMode = false;
    this.plsqlDepth = 0;

    if (sql.trim() === '') {
      return { output: [this.clientText(ORACLE_ERRORS.SP2_0103)], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    return this.runStatement(sql);
  }

  private isSqlStart(upper: string): boolean {
    const sqlKeywords = [
      'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER',
      'GRANT', 'REVOKE', 'TRUNCATE', 'MERGE', 'WITH', 'COMMIT', 'ROLLBACK',
      'SAVEPOINT', 'COMMENT', 'EXPLAIN', 'AUDIT', 'NOAUDIT',
      'ANALYZE', 'LOCK', 'SET', 'CALL',
      'FLASHBACK', 'PURGE', 'RENAME',
      // 19c TDE / keystore administration commands.
      'ADMINISTER',
    ];
    return upper.startsWith('(') || sqlKeywords.some(kw =>
      upper === kw || upper === kw + this.settings.sqlterminator || (upper.startsWith(kw) && /\s/.test(upper.charAt(kw.length))),
    );
  }

  private inSqlCase(scanned: ScannedText): ScannedText {
    const convert = SQL_CASE_CONVERSIONS[this.settings.sqlcase];
    return { ...scanned, text: convert(scanned.text), lines: scanned.lines.map(line => ({ ...line, text: convert(line.text) })) };
  }

  private withoutSqlTerminator(line: string): string | null {
    const terminator = this.settings.sqlterminator;
    return terminator !== '' && line.endsWith(terminator) ? line.slice(0, -terminator.length) : null;
  }

  private executeBuffer(): SQLPlusResult {
    const sql = this.sqlBuffer;
    this.sqlBuffer = '';
    this.lineNumber = 0;
    if (sql.trim() === '') {
      return { output: [this.clientText(ORACLE_ERRORS.SP2_0103)], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    return this.executeSql(sql);
  }

  private notConnected(requiredBy?: string): SQLPlusResult {
    if (this.severedBy !== null) return { output: ['ERROR:', this.serverText(this.severedBy)], exit: false, needsMoreInput: false, prompt: this.promptText() };
    const output: string[] = [ORACLE_ERRORS.SP2_0640];
    if (requiredBy !== undefined) output.push(oracleError(ORACLE_ERRORS.SP2_0641, requiredBy));
    return { output: this.clientTexts(output), exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private keepInBuffer(statement: string): void {
    this.lastStatement = statement;
    this.editLine = Math.max(0, statement.split('\n').length - 1);
  }

  private executeSql(sql: string): SQLPlusResult {
    this.noteCreatedUnitName(sql);
    const block = this.blockSource !== null && this.blockSource.executed === sql ? this.blockSource : null;
    if (!this.connected || (!this.executor && !this.netSession)) {
      if (block === null || block.entersBuffer) this.keepInBuffer(block?.written ?? sql);
      const verb = /^\s*(EXEC(?:UTE)?)\b/i.exec(block?.written ?? sql);
      return this.notConnected(verb === null ? undefined : 'EXECUTE');
    }

    if (this.transport === 'tcp' && this.netSession && !this.netSession.isOpen()) {
      return { output: ['ERROR:', this.serverText(ORACLE_ERRORS.ORA_03135)], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    if (this.transport === 'tcp' && !this.netSession && this.tnsResolver && this.connectIdentifier) {
      const recheck = this.tnsResolver(this.connectIdentifier);
      if (!recheck.ok) {
        return { output: ['ERROR:', this.serverText(ORACLE_ERRORS.ORA_03135)], exit: false, needsMoreInput: false, prompt: this.promptText() };
      }
      if (recheck.db !== this.db) {
        this.failoverReconnect(recheck.db);
      }
    }

    const scanned = this.scanned(sql);
    if (scanned.undefinedReferences.length > 0) {
      this.pendingSubstitution = { sql, names: [...scanned.undefinedReferences], answered: 0 };
      return this.ok();
    }
    const typed = sql;
    const cased = this.inSqlCase(scanned);
    sql = cased.text;

    if (/^\s*(?:SELECT|INSERT|UPDATE|DELETE|MERGE|WITH|BEGIN|DECLARE|CALL)\b/i.test(sql)) {
      const undeclared = this.firstUndeclaredBind(sql);
      if (undeclared !== null) return { output: [this.clientText(oracleError(ORACLE_ERRORS.SP2_0552, undeclared))], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    this.statementBinds = null;
    if (block === null || block.entersBuffer) {
      this.keepInBuffer(block?.written ?? typed);
    }
    const sentToServer = sql;
    if (!STORED_CODE.test(sql)) sql = this.withBinds(sql, /^\s*(?:BEGIN|DECLARE|CALL)\b/i.test(sql));
    const serverBinds = this.bindsForServer();
    if (this.executor) this.executor.sqlplusBinds = serverBinds;
    const serverStatement = this.characterSet().toServer(sql);
    const cursorText = this.statementBinds === null || /^\s*(?:BEGIN|DECLARE|CALL)\b/i.test(sentToServer)
      ? undefined : this.characterSet().toServer(sentToServer.replace(/;\s*$/, ''));
    const output: string[] = [...scanned.warnings, ...(this.settings.verify ? this.verifyLines(cased) : [])];
    const sliceMs = this.lineDepth === 1 ? this.lineSliceMs : Infinity;
    const startTime = hostNowMs();
    const traced = this.tracedKind(sentToServer);
    const describedOnly = traced !== null && describesOnly(this.settings.autotrace, traced);
    const statisticsBefore = traced !== null && !describedOnly ? this.statisticValues() : null;

    const finish = (result: ResultSet): SQLPlusResult => {
      this.lastSqlCode = 0;
      this.noteBequeathCall(sql, { status: OracleNetCallStatus.Ok, result: oracleNetResultOf(result, this.executor?.getContext().currentSchema ?? '', this.language()) });
      if (describedOnly) {
        if (this.settings.timing) output.push(this.clientText(elapsedLine(hostNowMs() - startTime)));
        output.push(...this.autotraceReport(sql, result, null));
        return { output, exit: false, needsMoreInput: false, prompt: this.promptText() };
      }
      const renderedFrom = output.length;

      if (!result.isQuery && result.printedBefore !== undefined && this.blockErrorLines(sentToServer, result.message ?? '') === null) output.push(...this.printedServerOutput(result.printedBefore));
      const feedbackLines: string[] = [];
      let blockFailed = false;
      if (result.isQuery && result.columns.length > 0) {
        if (this.showsEvolvedType(result)) output.push(...this.errorReport([ORACLE_ERRORS.ORA_22337]), ...this.queryFeedbackLines(0));
        else if (result.rows.length === 0) {
          output.push(...this.queryFeedbackLines(0));
          this.reportPosition.emptyReport(this.settings.pagesize, this.settings.feedback);
        } else {
          if (!this.settings.feedbackOnly && (traced === null || this.settings.autotrace.mode !== 'TRACEONLY')) for (const line of this.formatQueryResult(result)) output.push(line);
          if (this.settings.feedback) this.reportPosition.feedbackPrinted(result.rows.length >= this.settings.feedbackRows ? undefined : 1);
          feedbackLines.push(...this.queryFeedbackLines(result.rows.length));
        }
      } else if (result.report !== undefined) {
        output.push(...instanceReportLines(result.report).map((line) => (ORACLE_ERROR_LINE.test(line) ? this.wrapErrorMessage(line) : this.clientText(line))));
      } else if (result.message) {
        const failedBlock = this.blockErrorLines(sentToServer, result.message);
        if (failedBlock) {
          blockFailed = true;
          this.lastSqlCode = oracleErrorCode(result.message);
          if (result.printedBefore) output.push(...this.printedServerOutput(result.printedBefore));
          output.push(...(result.message.startsWith(ORACLE_ERRORS.ORA_24344) ? [...this.errorReport([result.message]), '', this.clientText('Warning: PL/SQL compilation errors.'), ''] : [...failedBlock, ...ERROR_BLOCK_END]));
        } else if (result.serverOutputLines !== undefined) {
          output.push(...this.printedServerOutput(result.serverOutputLines));
          if (this.settings.feedback) output.push('', this.feedbackText(result.message.slice(result.serverOutputLines.join('\n').length).replace(/^\n\n/, '')), '');
          if (this.settings.feedback) this.reportPosition.feedbackPrinted();
        } else if (this.settings.feedback || COMPILATION_WARNING.test(result.message)) {
          output.push('', this.feedbackText(result.message), '');
          this.reportPosition.feedbackPrinted();
        }
      }

      result.implicitResults?.forEach((implicit, index) => output.push(...this.implicitResultLines(implicit, index + 1)));

      if (result.warnings) {
        for (const w of result.warnings) output.push(`WARNING: ${w}`);
      }
      output.push(...feedbackLines);
      if (result.isQuery && result.printedBefore !== undefined) output.push(...this.printedServerOutput(result.printedBefore));
      const autocommit = blockFailed ? { committed: false as const } : this.autocommitAfter(sentToServer);
      if (autocommit.committed && autocommit.failure !== null) {
        if (this.settings.autocommit === AUTOCOMMIT_IMMEDIATE) {
          output.length = renderedFrom;
          return fail(autocommit.failure);
        }
        const message = autocommit.failure instanceof Error ? autocommit.failure.message : String(autocommit.failure);
        output.push(...this.errorReport([message]));
        this.lastSqlCode = oracleErrorCode(message) ?? 0;
        blockFailed = true;
      } else if (autocommit.committed && this.settings.feedback) {
        output.push(this.clientText(COMMIT_COMPLETE));
      }
      if (this.settings.timing) output.push(this.clientText(elapsedLine(hostNowMs() - startTime)));
      if (blockFailed) return this.afterSqlError(output);
      if (traced !== null) output.push(...this.autotraceReport(sql, result, statisticsBefore));
      return { output, exit: false, needsMoreInput: false, prompt: this.promptText() };
    };

    const fail = (err: unknown): SQLPlusResult => {
      const printed = this.printedServerOutput(printedLinesOfFailure(err).map(this.fromServer()));
      const printedFirst = !this.printsAfterFetch(sentToServer);
      if (printedFirst) output.push(...printed);
      const interrupted = printedFirst ? undefined : rowsBeforeFailure(err);
      if (interrupted === undefined) output.push(...this.renderSqlError(sentToServer, err), ...ERROR_BLOCK_END);
      else output.push(...this.interruptedFetchLines(sentToServer, err, this.receivedResult(interrupted.result)));
      if (!printedFirst) output.push(...printed);
      if (this.settings.timing) output.push(this.clientText(elapsedLine(hostNowMs() - startTime)));
      this.lastSqlCode = oracleErrorCode(err instanceof Error ? err.message : String(err)) ?? 0;
      const code = (err as { code?: string }).code ?? /^ORA-\d{5}/.exec(err instanceof Error ? err.message : '')?.[0] ?? '';
      if (SERVER_TERMINATION_CODES.has(code) || SEVERED_CONNECTION_CODES.has(code)) {
        this.connected = false;
        this.severedBy = SERVER_TERMINATION_CODES.has(code) ? ORACLE_ERRORS.ORA_01012 : ORACLE_ERRORS.ORA_03114;
      }
      return this.afterSqlError(output);
    };

    const failedOnServer = (err: unknown): SQLPlusResult => {
      this.noteBequeathCall(sql, { status: OracleNetCallStatus.Error, error: err instanceof Error ? err.message : String(err) });
      return fail(err);
    };

    const stray = strayTerminatorOffset(sentToServer);
    if (stray !== null) return failedOnServer(new OracleError(oracleErrorCode(ORACLE_ERRORS.ORA_00933), ORACLE_ERRORS.ORA_00933.replace(/^ORA-\d+: /, ''), stray));

    const follow = (result: ResultSet): SQLPlusResult => {
      const next = result.continuation;
      if (next === undefined) {
        this.receiveBinds(serverBinds);
        return finish(this.receivedResult(result));
      }
      return {
        output: [], exit: false, needsMoreInput: false, prompt: this.promptText(), waiting: result.waiting,
        continuation: () => {
          try {
            return follow(next());
          } catch (err: unknown) {
            return failedOnServer(err);
          }
        },
      };
    };

    try {
      return follow(this.netSession
        ? this.executeOverOracleNet(serverStatement, cursorText, serverBinds)
        : this.db.executeSqlSliced(this.executor, serverStatement, sliceMs, cursorText));
    } catch (err: unknown) {
      return failedOnServer(err);
    }
  }

  /**
   * Real SQL*Plus error report for a failed statement: echo the offending
   * source line, point at the error column with an asterisk, then
   * `ERROR at line N:` followed by the ORA-/PLS- message.
   */
  private blockErrorLines(sql: string, message: string): string[] | null {
    const source = this.blockSource !== null && this.blockSource.executed === sql ? this.blockSource.written : sql;
    const executed = anonymousBlockOfExecute(source);
    if (executed === null && !/^\s*(?:DECLARE|BEGIN)\b/i.test(source)) return null;
    if (!anonymousBlockFailed(message)) return null;
    const lines = executed !== null ? [executed] : source.replace(/\s+$/, '').split('\n');
    const position = message.includes('\nORA-06512: at line ') ? null : /^ORA-06550: line (\d+), column (\d+)/.exec(message);
    const line = position ? Math.min(Math.max(Number(position[1]), 1), lines.length) : 1;
    const column = position ? Math.max(Number(position[2]), 1) : 1;
    const echoed = lines[line - 1] ?? '';
    return [...this.displayed([echoed], 'tabbed'), errorMarker(echoed, Math.min(column - 1, echoed.length)), this.clientText(`ERROR at line ${line}:`), this.wrapErrorMessage(message)];
  }

  private renderSqlError(sql: string, err: unknown): string[] {
    if (err instanceof Error && ((err instanceof OracleError && err.raisedByFetch === true) || FETCH_FAILURES.includes(oracleErrorCode(err.message)) || (/^\s*select\b/i.test(sql) && XML_FETCH_FAILURES.includes(oracleErrorCode(err.message))))) return ['ERROR:', this.wrapErrorMessage(err.message.startsWith('ORA-') ? err.message : `ORA-01436: ${err.message}`), ...(this.settings.feedback ? ['', this.clientText('no rows selected')] : [])];
    const written = this.blockSource !== null && this.blockSource.executed === sql ? this.blockSource.written : null;
    const srcLines = (written ?? sql.replace(/;\s*$/, '')).split('\n');
    const statement = srcLines.join('\n');
    const catalog = relationCatalogOf(this.db, this.executor, this.getCurrentSchema());
    const located = locateStatementError(sql, statement, err, this.connected ? catalog : { relationKnown: name => catalog.relationKnown(name), columnsOf: () => [] });
    const message = located.message;
    let line = 1;
    let column = 1;
    if (located.offset !== null) {
      let start = 0;
      while (line < srcLines.length && located.offset > start + srcLines[line - 1].length) {
        start += srcLines[line - 1].length + 1;
        line++;
      }
      column = located.offset - start + 1;
    }
    const echoed = srcLines[line - 1] ?? '';
    const wrapped = this.wrapErrorMessage(message);
    if (message === ORACLE_ERRORS.ORA_01756 && !STATEMENT_PARSED_BY_THE_SERVER.test(sql)) return ['ERROR:', wrapped];
    if (INSTANCE_LIFECYCLE_STATEMENT.test(sql) && !located.parse) return message === ORACLE_ERRORS.ORA_01034 ? ['ERROR:', wrapped] : [wrapped];
    const pinpointed = err instanceof OracleError && err.position !== undefined;
    if (SESSION_PARAMETER_STATEMENT.test(sql) && !located.parse && !pinpointed) return ['ERROR:', wrapped];
    return [
      ...this.displayed([echoed], 'tabbed'),
      errorMarker(echoed, Math.min(column - 1, Math.max(0, echoed.length - 1))),
      this.clientText(`ERROR at line ${line}:`),
      wrapped,
    ];
  }

  private wrapErrorMessage(raised: string): string {
    const message = this.serverText(raised);
    if (getSqlPlusColumnWidthMode() === 'compact') return message;
    const width = this.settings.linesize;
    return message.split('\n').map(line => {
      if (line.length <= width) return line;
      const out: string[] = [];
      let current = '';
      for (const word of line.split(' ')) {
        if (current !== '' && current.length + 1 + word.length >= width) { out.push(current); current = ''; }
        current = current === '' ? word : `${current} ${word}`;
        while (current.length > width) { out.push(current.slice(0, width)); current = current.slice(width); }
      }
      out.push(current);
      return out.join('\n');
    }).join('\n');
  }

  private interruptedFetchLines(sql: string, failure: unknown, fetched: ResultSet): string[] {
    const fetchedOneByOne = fetched.columns.some(column => /LOB$/.test(column.dataType.baseType));
    const rows = fetchedOneByOne ? fetched.rows : fetched.rows.slice(0, rowsDeliveredBefore(fetched.rows.length, this.settings.arraysize));
    const message = locateStatementError(sql, sql, failure, { relationKnown: () => true, columnsOf: () => [] }).message;
    const shown = rows.length === 0 || this.settings.feedbackOnly ? [] : this.formatQueryResult({ ...fetched, rows });
    return [...shown, ...this.errorReport([message]), ...this.queryFeedbackLines(rows.length)];
  }

  private showsEvolvedType(result: ResultSet): boolean {
    const { types } = this.db.instance;
    const shown = result.columns.flatMap((_, index) => asTypeInstance(result.rows.find(row => asTypeInstance(row[index]) !== null)?.[index]) ?? []);
    return shown.some(({ owner, typeName }) => {
      const name = `${owner}.${typeName}`;
      const version = types.versionOf(owner, typeName);
      if (!this.fetchedTypeVersions.has(name)) this.fetchedTypeVersions.set(name, version);
      return this.fetchedTypeVersions.get(name) !== version;
    });
  }

  private readonly fetchedTypeVersions = new Map<string, number>();

  private queryFeedbackLines(rowCount: number): string[] {
    if (!this.settings.feedback) return [];
    if (rowCount === 0) return ['', this.clientText('no rows selected'), ''];
    return ['', ...(rowCount >= this.settings.feedbackRows ? [this.feedbackText(rowCount === 1 ? '1 row selected.' : `${rowCount} rows selected.`), ''] : [])];
  }

  private implicitResultLines(result: ResultSet, number: number): string[] {
    return [`ResultSet #${number}`, ...(result.rows.length === 0 ? [] : this.formatQueryResult(result)), ...this.queryFeedbackLines(result.rows.length)];
  }

  private formatQueryResult(result: ResultSet, overrides: Partial<RenderSettings> = {}): string[] {
    const session = this.executor?.getContext().session as { nlsDateFormat?: string; nlsTimestampFormat?: string; nlsTimestampTzFormat?: string; nls?: { numberLocale(): { decimal: string }; get(name: 'NLS_DATE_LANGUAGE'): string } } | undefined;
    const dateLanguage = session?.nls?.get('NLS_DATE_LANGUAGE');
    const renderer = new QueryResultRenderer(
      {
        heading: this.settings.heading,
        pagesize: this.settings.pagesize,
        linesize: this.settings.linesize,
        colsep: this.settings.colsep,
        underline: this.settings.underline,
        recsep: this.settings.recsep,
        recsepchar: this.settings.recsepchar,
        newpage: this.settings.newpage,
        breaks: this.reportSpecs.breakSpecs(),
        computes: this.reportSpecs.computeSpecs(),
        numWidth: this.settings.numwidth,
        numFormat: this.settings.numformat === '' ? undefined : this.settings.numformat,
        longLength: this.settings.long,
        longChunkSize: this.settings.longchunksize,
        nullDisplay: this.settings.null_display,
        wrap: this.settings.wrap,
        dateFormat: session?.nlsDateFormat ?? 'DD-MON-RR',
        timestampFormat: session?.nlsTimestampFormat,
        timestampTzFormat: session?.nlsTimestampTzFormat,
        decimalCharacter: session?.nls?.numberLocale().decimal,
        dateLanguage,
        bytesPerCharacter: this.characterSet().bytesPerCharacter,
        typeAttributes: typeName => this.executor?.attributesListed(typeName),
        serverZone: this.executor?.serverZone(),
        titles: {
          top: this.topTitle,
          bottom: this.bottomTitle,
          header: this.reportHeader,
          footer: this.reportFooter,
          statement: this.lastStatement,
          date: renderDateFormat(hostNowDate(), 'Dy Mon DD', 'date', { language: dateLanguage }),
          pageLabel: this.definedValue('_PAGE') ?? DEFAULT_PAGE_LABEL,
          headsep: this.settings.headsep,
          sqlCode: this.lastSqlCode,
          user: (this.currentUser || 'SYS').toUpperCase(),
          release: SQLPLUS_RELEASE_NUMBER,
          variable: name => this.definedEntry(name),
        },
        ...overrides,
      },
      this.columnFormats,
    );
    this.storeNewValues(result, renderer);
    if (this.settings.csv.enabled) return this.csvLines(result, renderer, overrides.heading ?? this.settings.heading);
    const lines = renderer.render(this.relabelBindColumns(result));
    if (result.rows.length === 0) this.reportPosition.emptyReport(this.settings.pagesize, false);
    else this.reportPosition.reached(renderer.reached);
    const padded = lines.map(line => (line === '' ? line : line.padEnd(this.settings.linesize)));
    return this.displayed(padded, 'tabbed');
  }

  private csvLines(result: ResultSet, renderer: QueryResultRenderer, heading: boolean): string[] {
    this.reportPosition.reached(renderer.reached);
    return renderer.renderCsv(this.relabelBindColumns(result), this.settings.csv, heading);
  }

  private storeNewValues(result: ResultSet, renderer: QueryResultRenderer): void {
    for (const [name, fmt] of this.columnFormats) {
      if (fmt.newValue === undefined && fmt.oldValue === undefined) continue;
      const index = result.columns.findIndex(c => (c.alias || c.name).toUpperCase() === name.toUpperCase());
      if (index < 0 || result.rows.length === 0) continue;
      const value = renderer.defineValueAt(result, index, result.rows.length - 1);
      if (fmt.newValue !== undefined) this.defines.set(fmt.newValue, value);
      if (fmt.oldValue !== undefined) this.defines.set(fmt.oldValue, value);
    }
  }


  private lastCreatedUnitName: { bareName: string; typed: string } | null = null;

  private noteCreatedUnitName(sql: string): void {
    const created = /^\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?(?:procedure|function|package(?:\s+body)?|trigger|type(?:\s+body)?|view)\s+((?:"[^"]+"|[\w$#]+)(?:\s*\.\s*(?:"[^"]+"|[\w$#]+))?)/i.exec(sql);
    if (created === null) return;
    const typed = objectNameAsTyped(created[1].replace(/\s+/g, ''));
    this.lastCreatedUnitName = { bareName: objectNameParts(typed).slice(-1)[0], typed };
  }

  private showErrors(target: string, before: readonly string[]): SQLPlusResult {
    if (!this.connected || !this.executor) return this.ok([...before, ORACLE_ERRORS.SP2_0640, oracleError(ORACLE_ERRORS.SP2_0641, 'SHOW ERRORS')]);
    const words = target.split(/\s+/).filter(word => word !== '');
    if (words.length === 0) {
      const last = this.db.catalog.getLastCompiled();
      if (last === null) return this.ok([...before, 'No errors.']);
      const typedName = this.lastCreatedUnitName !== null && identifierNamed(this.lastCreatedUnitName.bareName) === last.name ? this.lastCreatedUnitName.typed : last.name;
      return this.ok([...before, ...this.compilationErrorLines(last.type, typedName, this.db.catalog.getCompilationErrors(last.owner, last.name, last.type))]);
    }
    const typed = words.map(word => word.toUpperCase());
    const type = SHOW_ERRORS_OBJECT_TYPES.filter(candidate => candidate.split(' ').every((word, index) => typed[index] === word))
      .sort((a, b) => b.length - a.length)[0];
    if (type === undefined || words.length !== type.split(' ').length + 1) return this.ok([...before, ...SHOW_ERRORS_USAGE]);
    const objectName = words[words.length - 1];
    const parts = objectNameParts(objectName);
    if (parts.length > 2 || parts.includes('')) return this.ok([...before, oracleError(ORACLE_ERRORS.SP2_0564, objectName)]);
    const owner = parts.length === 2 ? identifierNamed(parts[0]) : this.currentUser.toUpperCase();
    let name = identifierNamed(parts[parts.length - 1]);
    if (type.startsWith('JAVA ')) {
      try {
        const shortName = `SELECT DBMS_JAVA.SHORTNAME('${name.replace(/'/g, "''")}') FROM DUAL`;
        name = String(this.executeOnServer(shortName).rows[0]?.[0] ?? name);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.lastSqlCode = oracleErrorCode(message) ?? 0;
        return this.afterSqlError([...before, ...this.errorReport([message])]);
      }
    }
    return this.ok([...before, ...this.compilationErrorLines(type, objectNameAsTyped(objectName), this.db.catalog.getCompilationErrors(owner, name, type))]);
  }

  private compilationErrorLines(type: string, shownName: string, entry: StoredUnitErrors | undefined): string[] {
    if (entry === undefined || entry.errors.length === 0) return ['No errors.'];
    const errors = [...entry.errors].sort((a, b) => a.line - b.line || a.position - b.position || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0));
    return [`Errors for ${type} ${shownName}:`, ...this.formatQueryResult({
      isQuery: true,
      columns: [SQLPlusSession.textColumn(SHOW_ERRORS_COLUMNS.place, ERROR_PLACE_LENGTH), SQLPlusSession.textColumn(SHOW_ERRORS_COLUMNS.error, ERROR_TEXT_LENGTH)],
      rows: errors.map(({ line, position, text }) => [`${line}/${position}`, text.split('\n').map(part => part.trim()).filter(part => part !== '').join('\n')]),
    })];
  }

  private static textColumn(name: string, length: number): ColumnMeta {
    return { name, dataType: oracleVarchar2(length) };
  }

  // ── SET command ──────────────────────────────────────────────────

  private static readonly SET_OPTIONS_WITH_ONE_VALUE = new Set([
    'LINESIZE', 'PAGESIZE', 'FEEDBACK', 'HEADING', 'ECHO', 'VERIFY', 'TIMING', 'TIME', 'TRIMSPOOL', 'TRIMOUT', 'TAB', 'AUTOCOMMIT', 'LONG', 'LONGCHUNKSIZE',
    'NUMFORMAT', 'NUMWIDTH', 'COLSEP', 'TERMOUT', 'UNDERLINE', 'ARRAYSIZE', 'DEFINE', 'SCAN', 'SERVEROUTPUT', 'SPACE', 'NULL', 'WRAP', 'PAUSE', 'ESCAPE', 'NEWPAGE',
    'CMDSEP', 'SQLCASE', 'SQLTERMINATOR', 'SUFFIX', 'SQLPREFIX', 'SQLBLANKLINES', 'CONCAT', 'MARKUP',
  ]);

  private handleSet(args: string): SQLPlusResult {
    const tokens = args.split(/\s+/).filter(token => token.length > 0);
    const known = SQLPlusSession.SET_OPTIONS_WITH_ONE_VALUE;
    if (tokens.length > 2 && known.has(sqlplusOptionNamed(tokens[0].toUpperCase()))) {
      const groups: string[][] = [];
      for (let i = 0; i < tokens.length;) {
        const option = sqlplusOptionNamed(tokens[i].toUpperCase());
        if (!known.has(option) || i + 1 >= tokens.length) { groups.length = 0; break; }
        let end = i + 2;
        if (option === 'SERVEROUTPUT') {
          while (end < tokens.length && ['SIZE', 'FORMAT', 'UNLIMITED'].includes(tokens[end].toUpperCase())) end += tokens[end].toUpperCase() === 'UNLIMITED' ? 1 : 2;
        }
        if (option === 'MARKUP') end = tokens.length;
        groups.push(tokens.slice(i, end));
        i = end;
      }
      if (groups.length > 1) {
        let last: SQLPlusResult | null = null;
        const output: string[] = [];
        for (const group of groups) {
          last = this.handleSetOne(group.join(' '));
          output.push(...last.output);
        }
        return { ...last!, output };
      }
    }
    return this.handleSetOne(args);
  }

  private handleSetOne(args: string): SQLPlusResult {
    const parts = args.split(/\s+/);
    const option = sqlplusOptionNamed(parts[0]?.toUpperCase() ?? '');
    const value = parts.slice(1).join(' ');

    switch (option) {
      case 'ARRAYSIZE': {
        if (value !== '' && !INTEGER_TEXT.test(value)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0268, 'arraysize'));
        const size = value === '' ? 0 : Number(value);
        if (size < 1 || size > MAXIMUM_ARRAYSIZE) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, 'arraysize', value === '' ? '0' : value, 1, MAXIMUM_ARRAYSIZE));
        this.settings.arraysize = size;
        break;
      }
      case 'SQLTERMINATOR': {
        const character = this.separatorCharacter('sqlterminator', value, DEFAULT_SQL_TERMINATOR);
        if (typeof character !== 'string') return character;
        this.settings.sqlterminator = character;
        break;
      }
      case 'CMDSEP': {
        const character = this.separatorCharacter('cmdsep', value, DEFAULT_COMMAND_SEPARATOR);
        if (typeof character !== 'string') return character;
        this.settings.cmdsep = character;
        break;
      }
      case 'CONCAT': {
        const character = this.separatorCharacter('concat', value, DEFAULT_CONCAT);
        if (typeof character !== 'string') return character;
        this.settings.concat = character;
        break;
      }
      case 'SQLBLANKLINES': {
        const refusal = this.setOnOff('sqlblanklines', value, (setting) => { this.settings.sqlblanklines = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'SQLPREFIX': {
        const character = this.separatorCharacter('sqlprefix', value, DEFAULT_SQL_PREFIX);
        if (typeof character !== 'string') return character;
        this.settings.sqlprefix = character;
        break;
      }
      case 'SQLCASE': {
        if (value === '') return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0281, 'sqlcase'));
        const typed = value.toUpperCase();
        const sqlCase = SQL_CASES.find(([name, shortest]) => typed.length >= shortest && name.startsWith(typed))?.[0];
        if (sqlCase === undefined) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0158, 'SET sqlcase', value));
        this.settings.sqlcase = sqlCase;
        break;
      }
      case 'SUFFIX':
        if (value === '') return this.setRefusal(ORACLE_ERRORS.SP2_0311);
        this.settings.suffix = unquoted(value);
        break;
      case 'LINESIZE': {
        const parsed = parseInt(value);
        if (!isNaN(parsed) && (parsed < 1 || parsed > MAXIMUM_LINESIZE)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, 'linesize', value, 1, MAXIMUM_LINESIZE));
        this.settings.linesize = isNaN(parsed) ? 80 : parsed;
        break;
      }
      case 'PAGESIZE': {
        const refusal = this.setInteger('pagesize', value, (setting) => { this.reportPosition.resized(this.settings.pagesize, setting); this.settings.pagesize = setting; }, 0, MAXIMUM_PAGESIZE);
        if (refusal) return refusal;
        break;
      }
      case 'NUMFORMAT':
        this.settings.numformat = value.replace(/^(['"])(.*)\1$/, '$2');
        break;
      case 'DESCRIBE': {
        const words = value.split(/\s+/).filter(word => word !== '');
        if (words.length === 0) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0281, 'describe'), SET_DESCRIBE_USAGE);
        for (let i = 0; i < words.length; i += 2) {
          const name = words[i].toUpperCase();
          const given = words[i + 1] ?? '';
          const flag = given.toUpperCase() === 'ON' ? true : given.toUpperCase() === 'OFF' ? false : null;
          if (name === 'DEPTH') {
            const depth = given.toUpperCase() === 'ALL' ? 50 : Number(given);
            if (given === '' || Number.isNaN(depth)) return this.setRefusal(SET_DESCRIBE_USAGE);
            if (!Number.isInteger(depth) || depth < 1 || depth > 50) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0547, 'depth', given, 1, 50));
            this.settings.describeDepth = depth;
          } else if (flag === null || !['LINENUM', 'INDENT'].includes(name)) {
            return this.setRefusal(SET_DESCRIBE_USAGE);
          } else if (name === 'LINENUM') this.settings.describeLinenum = flag;
          else this.settings.describeIndent = flag;
        }
        break;
      }
      case 'NUMWIDTH': {
        const refusal = this.setInteger('numwidth', value, (setting) => { this.settings.numwidth = setting; }, 2, MAXIMUM_NUMWIDTH);
        if (refusal) return refusal;
        break;
      }
      case 'LONG': {
        const refusal = this.setInteger('long', value, (setting) => { this.settings.long = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'LONGCHUNKSIZE': {
        const refusal = this.setInteger('longchunksize', value, (setting) => { this.settings.longchunksize = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'SERVEROUTPUT': {
        const parsed = parseServerOutput(value, { enabled: this.settings.serveroutput, size: this.settings.serveroutputSize, format: this.settings.serveroutputFormat });
        if ('lines' in parsed) return this.ok(parsed.lines);
        this.settings.serveroutput = parsed.settings.enabled;
        this.settings.serveroutputSize = parsed.settings.size;
        this.settings.serveroutputFormat = parsed.settings.format;
        if (this.executor) this.executor.updateContext({ serverOutput: this.settings.serveroutput, dbmsOutputDisabled: !this.settings.serveroutput, serverOutputLimit: this.settings.serveroutputSize });
        break;
      }
      case 'FEEDBACK':
        this.settings.feedbackOnly = value.toUpperCase() === 'ONLY';
        if (value.toUpperCase() === 'OFF') this.settings.feedbackRows = 0;
        else if (value.toUpperCase() === 'ON' || value.toUpperCase() === 'ONLY') this.settings.feedbackRows = 1;
        else if (/^\d+$/.test(value)) this.settings.feedbackRows = Number(value);
        this.settings.feedback = this.settings.feedbackRows > 0;
        if (this.executor) this.executor.updateContext({ feedback: this.settings.feedback });
        break;
      case 'TIME': {
        const refusal = this.setOnOff('time', value, (setting) => { this.settings.time = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'TIMING': {
        const refusal = this.setOnOff('timing', value, (setting) => {
          this.settings.timing = setting;
          if (this.executor) this.executor.updateContext({ timing: setting });
        });
        if (refusal) return refusal;
        break;
      }
      case 'HEADING': {
        const refusal = this.setOnOff('heading', value, (setting) => { this.settings.heading = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'ECHO': {
        const refusal = this.setOnOff('echo', value, (setting) => { this.settings.echo = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'VERIFY': {
        const refusal = this.setOnOff('verify', value, (setting) => { this.settings.verify = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'AUTOCOMMIT': {
        const [typed = '', ...rest] = value.split(/\s+/).filter(word => word.length > 0);
        if (typed === '') return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0281, 'autocommit'), AUTOCOMMIT_USAGE);
        const setting = autocommitSetting(typed);
        if (setting === null) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0158, 'SET autocommit', typed), AUTOCOMMIT_USAGE);
        if (setting < 0 || setting > MAXIMUM_AUTOCOMMIT) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, 'autocommit', typed, 0, MAXIMUM_AUTOCOMMIT));
        this.settings.autocommit = setting;
        this.statementsSinceCommit = 0;
        if (rest.length > 0) return this.handleSet(rest.join(' '));
        break;
      }
      case 'COLSEP':
        this.settings.colsep = value.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
        break;
      case 'NULL':
        this.settings.null_display = value.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
        break;
      case 'PAUSE': {
        const typed = value.toUpperCase();
        if (typed === 'OFF') this.settings.pause = null;
        else if (typed === 'ON') this.settings.pause = this.settings.pause ?? '';
        else this.settings.pause = unquoted(value);
        break;
      }
      case 'WRAP': {
        const refusal = this.setOnOff('wrap', value, (setting) => { this.settings.wrap = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'UNDERLINE': {
        const typed = value.toUpperCase();
        if (typed === 'ON' || typed === 'OFF') { this.settings.underline = typed === 'OFF' ? '' : '-'; break; }
        const token = /^["']/.test(value) ? value : value.split(/\s+/)[0];
        const refusal = this.singleCharacterOption(token, 'underline', value);
        if (refusal) return refusal;
        this.settings.underline = unquoted(token);
        break;
      }
      case 'HEADSEP': {
        if (value.toUpperCase() === 'ON') { this.settings.headsep = '|'; break; }
        const refusal = this.singleCharacterOption(value, 'headsep');
        if (refusal) return refusal;
        this.settings.headsep = value.toUpperCase() === 'OFF' ? '' : unquoted(value);
        break;
      }
      case 'RECSEP': {
        const typed = value.toUpperCase();
        const mode = RECORD_SEPARATOR_MODES.find(candidate => typed.length >= candidate.shortest && candidate.keyword.startsWith(typed));
        if (mode === undefined) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0158, 'SET recsep', value));
        this.settings.recsep = mode.setting;
        break;
      }
      case 'NEWPAGE': {
        const refusal = this.setNewpage(value);
        if (refusal) return refusal;
        break;
      }
      case 'RECSEPCHAR': {
        const refusal = this.singleCharacterOption(value);
        if (refusal) return refusal;
        this.settings.recsepchar = unquoted(value);
        break;
      }
      case 'MARKUP': {
        const parsed = parseMarkup(value, this.settings.csv);
        if ('lines' in parsed) return this.setRefusal(...parsed.lines);
        this.settings.csv = parsed.csv;
        break;
      }
      case 'SPACE':
        if (!/^\d+$/.test(value)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0268, 'space'));
        if (Number(value) > MAXIMUM_SPACE) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, 'space', value, 0, MAXIMUM_SPACE));
        this.settings.colsep = ' '.repeat(Number(value));
        break;
      case 'SQLPROMPT':
        this.settings.sqlprompt = value.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
        break;
      case 'ESCAPE': {
        if (value.toUpperCase() === 'ON') {
          this.settings.escape = DEFAULT_ESCAPE_CHARACTER;
          break;
        }
        const refusal = this.singleCharacterOption(value, 'escape');
        if (refusal) return refusal;
        this.settings.escape = value.toUpperCase() === 'OFF' ? '' : unquoted(value);
        break;
      }
      case 'SCAN': {
        const refusal = this.setOnOff('scan', value, (setting) => { this.settings.scan = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'DEFINE':
        if (!['ON', 'OFF'].includes(value.toUpperCase()) && SEPARATOR_CHARACTER_REFUSED.test(unquoted(value))) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0272, 'define'));
        if (value.toUpperCase() === 'OFF') this.settings.define = '';
        else this.settings.define = value.toUpperCase() === 'ON' ? '&' : value.replace(/^(['"])(.)\1$/, '$2').charAt(0) || '&';
        break;
      case 'TERMOUT': {
        const refusal = this.setOnOff('termout', value, (setting) => { this.settings.termout = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'TRIMSPOOL': {
        const refusal = this.setOnOff('trimspool', value, (setting) => { this.settings.trimspool = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'TRIMOUT': {
        const refusal = this.setOnOff('trimout', value, (setting) => { this.settings.trimout = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'TAB': {
        const refusal = this.setOnOff('tab', value, (setting) => { this.settings.tab = setting; });
        if (refusal) return refusal;
        break;
      }
      case 'AUTOTRACE':
        return this.setAutotrace(parts.slice(1).filter(word => word !== ''));
      default:
        return this.setRefusal(unknownOption('SET', parts[0]));
    }

    return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── SHOW command ─────────────────────────────────────────────────

  private handleShow(args: string): SQLPlusResult {
    const output: string[] = [];
    let rest = args.trim();
    while (rest !== '') {
      const token = rest.split(/\s/)[0];
      const typed = SQLPLUS_OPTIONS.some(([name]) => name === sqlplusOptionNamed(token.toUpperCase())) ? token : SHOW_OPTION_WORD.exec(token)?.[0] ?? token;
      rest = rest.slice(typed.length).trimStart();
      const option = sqlplusOptionNamed(typed.toUpperCase());
      if (option === 'ERRORS') return this.showErrors(rest, output);
      if (option === 'PARAMETERS' || option === 'SPPARAMETERS') {
        output.push(...this.showParameters(option, rest.split(/\s/)[0].toLowerCase()));
        break;
      }
      output.push(...(this.showOptionLines(option) ?? [unknownOption('SHOW', typed)]));
    }
    return { output, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private showParameters(option: 'PARAMETERS' | 'SPPARAMETERS', search: string): string[] {
    if (!this.connected) return [ORACLE_ERRORS.SP2_0640];
    const text = SQLPlusSession.textColumn;
    if (option === 'SPPARAMETERS') {
      let specified: ResultSet;
      try {
        specified = this.executeOnServer(`${SHOW_SPPARAMETER_QUERY} '%${search.replace(/'/g, "''")}%' ORDER BY NAME, ORDINAL`);
      } catch (err: unknown) {
        return this.errorReport([err instanceof Error ? err.message : String(err)]);
      }
      if (specified.rows.length === 0) return [];
      return this.formatQueryResult({
        isQuery: true,
        columns: [text(SHOW_SPPARAMETER_COLUMNS.sid, PARAMETER_NAME_LENGTH), text(SHOW_SPPARAMETER_COLUMNS.name, PARAMETER_NAME_LENGTH), text('TYPE', PARAMETER_TYPE_NAME_LENGTH), text(SHOW_SPPARAMETER_COLUMNS.value, PARAMETER_VALUE_LENGTH)],
        rows: specified.rows,
      }, { recsep: 'OFF' });
    }
    const matching = [...this.sessionParameters()].filter(([name]) => name.includes(search)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (matching.length === 0) return [];
    return this.formatQueryResult({
      isQuery: true,
      columns: [text(SHOW_PARAMETER_COLUMNS.name, PARAMETER_NAME_LENGTH), text('TYPE', PARAMETER_TYPE_NAME_LENGTH), text(SHOW_PARAMETER_COLUMNS.value, PARAMETER_VALUE_LENGTH)],
      rows: matching.map(([name, value]) => [name, this.getParamTypeStr(value, name), parameterDisplay(name, parameterBytes(value))]),
    }, { recsep: 'OFF' });
  }

  private showRecyclebin(): string[] {
    if (!this.connected || (!this.executor && !this.netSession)) return [ORACLE_ERRORS.SP2_0640, oracleError(ORACLE_ERRORS.SP2_0641, 'SHOW RECYCLEBIN')];
    let dropped: ResultSet;
    try {
      dropped = this.executeOnServer(RECYCLEBIN_TABLES_QUERY);
    } catch (err: unknown) {
      return this.errorReport([err instanceof Error ? err.message : String(err)]);
    }
    if (dropped.rows.length === 0) {
      this.reportPosition.emptyReport(this.settings.pagesize, false);
      return [];
    }
    const text = SQLPlusSession.textColumn;
    return this.formatQueryResult({
      isQuery: true,
      columns: [
        text(SHOW_RECYCLEBIN_COLUMNS.originalName, PARAMETER_NAME_LENGTH), text(SHOW_RECYCLEBIN_COLUMNS.objectName, PARAMETER_NAME_LENGTH),
        text(SHOW_RECYCLEBIN_COLUMNS.objectType, RECYCLED_TYPE_LENGTH), text(SHOW_RECYCLEBIN_COLUMNS.dropTime, DROP_TIME_LENGTH),
      ],
      rows: dropped.rows,
    }, { heading: true, pagesize: Infinity, newpage: 'NONE', colsep: ' ', underline: '-', recsep: 'OFF', titles: undefined, breaks: [], computes: [] });
  }

  private printsAfterFetch(sql: string): boolean {
    return /^\s*(?:\(\s*)*(?:SELECT|WITH)\b/i.test(sql);
  }

  private printedServerOutput(lines: readonly string[]): string[] {
    const { serveroutputFormat: format, linesize, tab } = this.settings;
    return formatServerOutput(lines, { format, linesize, repeatsFinalBreaks: tab && this.characterSet().bytesPerCharacter > 1 });
  }

  private sessionOpened(): void {
    this.connected = true;
    this.applyAutotrace(AUTOTRACE_OFF);
    this.resetServerOutput();
    for (const [name, format] of builtInColumnFormats()) this.columnFormats.set(name, format);
    this.successfulLogons++;
  }

  private showSga(): string[] {
    if (!this.connected || (!this.executor && !this.netSession)) return [ORACLE_ERRORS.SP2_0640];
    let areas: ResultSet;
    try {
      areas = this.executeOnServer(SQLPLUS_SGA_QUERY);
    } catch (err: unknown) {
      return this.errorReport([err instanceof Error ? err.message : String(err)]);
    }
    return this.formatQueryResult({
      isQuery: true,
      columns: [SQLPlusSession.textColumn(SHOW_SGA_COLUMNS.name, SGA_LABEL_LENGTH), { name: 'SUM(VALUE)', dataType: parseOracleType('NUMBER') }, SQLPlusSession.textColumn(SHOW_SGA_COLUMNS.units, SGA_UNIT_LENGTH)],
      rows: areas.rows,
    }, { heading: false });
  }

  private showContainerValue(column: string, value: () => string): string[] {
    if (!this.connected || (!this.executor && !this.netSession)) return [ORACLE_ERRORS.SP2_0640, oracleError(ORACLE_ERRORS.SP2_0641, 'SHOW CONTAINER')];
    return this.showContextValue(column, value);
  }

  private showContextValue(column: string, value: () => string): string[] {
    return this.formatQueryResult({ isQuery: true, columns: [SQLPlusSession.textColumn(column, CONTEXT_VALUE_LENGTH)], rows: [[value()]] });
  }

  private showEdition(): string[] {
    if (!this.connected || (!this.executor && !this.netSession)) return [ORACLE_ERRORS.SP2_0614, ORACLE_ERRORS.SP2_1539];
    return this.showContextValue(SHOW_EDITION_COLUMN, () => String(this.executeOnServer(EDITION_QUERY).rows[0]?.[0] ?? ''));
  }

  private showPdbs(): string[] {
    if (!this.connected || (!this.executor && !this.netSession)) return [ORACLE_ERRORS.SP2_0640, oracleError(ORACLE_ERRORS.SP2_0641, 'SHOW PDBS')];
    if (this.connectionPrivilege === null) return [ORACLE_ERRORS.SP2_0382];
    let pdbs: ResultSet;
    try {
      pdbs = this.executeOnServer(PDBS_QUERY);
    } catch (err: unknown) {
      return ['ERROR:', err instanceof Error ? err.message : String(err), ORACLE_ERRORS.SP2_1545];
    }
    if (pdbs.rows.length === 0) return [];
    const text = SQLPlusSession.textColumn;
    return this.formatQueryResult({
      isQuery: true,
      columns: [
        { name: SHOW_PDBS_COLUMNS.conId, dataType: parseOracleType('NUMBER') }, text(SHOW_PDBS_COLUMNS.name, PARAMETER_NAME_LENGTH),
        text(SHOW_PDBS_COLUMNS.openMode, PDB_STATE_LENGTH), text(SHOW_PDBS_COLUMNS.restricted, PDB_STATE_LENGTH),
      ],
      rows: pdbs.rows,
    });
  }

  private sessionParameters(): Map<string, string> {
    const session = this.executor?.getContext().session as { nls?: { typedOverrides(): Map<string, string> } } | undefined;
    return effectiveParameterValues(this.db.instance, session?.nls?.typedOverrides());
  }

  private handleClear(option: string): SQLPlusResult {
    const cleared: string[] = [];
    for (const typed of option.split(/\s+/).filter((entry) => entry !== '')) {
      const word = typed.toUpperCase();
      const is = (full: string, minimum: number): boolean => word.length >= minimum && full.startsWith(word);
      if (is('BREAKS', 3)) { this.reportSpecs.clearBreaks(); cleared.push('breaks'); }
      else if (is('COMPUTES', 4)) { this.reportSpecs.clearComputes(); cleared.push('computes'); }
      else if (is('COLUMNS', 3)) { this.columnFormats.clear(); cleared.push('columns'); }
      else if (is('BUFFER', 4) || is('SQL', 3)) { this.lastStatement = ''; this.editLine = 0; cleared.push(is('SQL', 3) ? 'sql' : 'buffer'); }
      else if (!(is('SCREEN', 3) || is('TIMING', 4))) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0158, 'CLEAR', typed.toLowerCase()));
    }
    return this.ok(this.silent ? [] : cleared.map((name) => `${name} cleared`));
  }

  private describeServerOutput(): string {
    return describeServerOutput({ enabled: this.settings.serveroutput, size: this.settings.serveroutputSize, format: this.settings.serveroutputFormat });
  }

  private setAutotrace(words: readonly string[]): SQLPlusResult {
    const parsed = parseAutotrace(words);
    if (parsed === null) return this.setRefusal(AUTOTRACE_USAGE);
    if (parsed.setting.statistics && this.connected && !this.openStatisticsSession()) {
      this.applyAutotrace(withoutStatistics(parsed.setting));
      return this.setRefusal(ORACLE_ERRORS.SP2_0618, ORACLE_ERRORS.SP2_0611);
    }
    this.applyAutotrace(parsed.setting);
    return parsed.rest.length === 0 ? this.ok() : this.handleSet(parsed.rest.join(' '));
  }

  private applyAutotrace(setting: AutotraceSetting): void {
    this.settings.autotrace = setting;
    if (!setting.statistics) this.closeStatisticsSession();
  }

  private openStatisticsSession(): boolean {
    if (this.statisticsSession !== null) return true;
    let sid: number;
    try {
      sid = Number(this.executeOnServer(SESSION_IDENTIFIER_QUERY).rows[0]?.[0]);
    } catch {
      return false;
    }
    const target = this.statisticsSessionTarget();
    if (!Number.isInteger(sid) || target === null) return false;
    let link: DbLinkSession;
    try {
      link = openDbLinkSession(target, this.asSysdba ? (this.currentUser || 'SYS') : this.currentUser, this.lastPassword, this.osCtx, {
        asSysdba: this.asSysdba, transport: this.transport,
      });
    } catch {
      return false;
    }
    try {
      this.statisticsSession = { link, sid, statistics: tracedStatisticsOf(link.executeSql(STATISTIC_NUMBERS_QUERY).rows) };
      return true;
    } catch {
      link.close();
      return false;
    }
  }

  private statisticsSessionTarget(): DbLinkTarget | null {
    if (!this.netSession) return { db: this.db };
    if (!this.tnsResolver || !this.connectIdentifier) return null;
    const resolved = this.tnsResolver(this.connectIdentifier);
    return resolved.ok ? resolved : null;
  }

  private closeStatisticsSession(): void {
    const session = this.statisticsSession;
    this.statisticsSession = null;
    session?.link.close();
  }

  private statisticValues(): number[] | null {
    const session = this.statisticsSession;
    if (session === null) return null;
    try {
      return statisticValuesOf(session.link.executeSql(statisticValuesQuery(session.sid, session.statistics)).rows);
    } catch {
      return null;
    }
  }

  private tracedKind(sql: string): TracedStatement | null {
    return this.settings.autotrace.mode === 'OFF' ? null : tracedStatement(sql);
  }

  private autotraceReport(sql: string, result: ResultSet, before: readonly number[] | null): string[] {
    this.reportPosition.reached({ line: this.settings.pagesize, page: 0 });
    const session = this.statisticsSession;
    const after = before === null ? null : this.statisticValues();
    const lines = this.settings.autotrace.explain ? this.explainSection(sql) : [];
    if (session !== null && before !== null && after !== null) {
      lines.push(...statisticsReport(session.statistics, before, after, result.isQuery ? result.rows.length : (result.affectedRows ?? 0)));
    }
    return this.clientTexts(lines);
  }

  private explainSection(sql: string): string[] {
    try {
      this.executeOnServer(explainPlanStatement(sql));
      const report = explainReport(this.executeOnServer(PLAN_DISPLAY_QUERY).rows.map(([line]) => this.planLine(String(line ?? ''))));
      this.executeOnServer(EXPLAINED_ROWS_REMOVAL);
      return report;
    } catch (err: unknown) {
      return failedExplainReport(this.errorReport([err instanceof Error ? err.message : String(err)]));
    }
  }

  private planLine(line: string): string {
    return this.settings.csv.enabled ? csvText(line === '' ? ' ' : line, this.settings.csv) : line;
  }

  private noteBequeathCall(sql: string, response: Parameters<typeof encodeResponse>[0]): void {
    if (this.netSession || !this.executor) return;
    const request = encodeRequest({ call: OracleNetCallId.Execute, body: { sql } });
    this.executor.noteClientRoundtrip(oracleNetTraffic(request, encodeResponse(response)));
  }

  private setRefusal(...lines: string[]): SQLPlusResult {
    return { output: lines, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private setOnOff(option: string, value: string, apply: (setting: boolean) => void): SQLPlusResult | undefined {
    const setting = onOffSetting(value);
    if (setting === null) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0265, option));
    apply(setting);
    return undefined;
  }

  private setInteger(option: string, value: string, apply: (setting: number) => void, minimum?: number, maximum?: number): SQLPlusResult | undefined {
    if (!INTEGER_TEXT.test(value)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0268, option));
    if (minimum !== undefined && maximum !== undefined && (Number(value) < minimum || Number(value) > maximum)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, option, value, minimum, maximum));
    apply(Number(value));
    return undefined;
  }

  private setNewpage(value: string): SQLPlusResult | undefined {
    if (value === '') this.settings.newpage = 0;
    else if (value.toUpperCase() === 'NONE') this.settings.newpage = 'NONE';
    else if (!/^[+-]?\d+$/.test(value)) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0158, 'SET newpage', value), NEWPAGE_USAGE);
    else if (Number(value) < 0 || Number(value) > MAXIMUM_NEWPAGE) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0267, 'newpage', value, 0, MAXIMUM_NEWPAGE));
    else this.settings.newpage = Number(value);
    return undefined;
  }

  private singleCharacterOption(value: string, separatorOption?: string, shown: string = value): SQLPlusResult | undefined {
    if (value === '') return this.setRefusal(ORACLE_ERRORS.SP2_0311);
    if (value.toUpperCase() === 'OFF') return undefined;
    if (separatorOption !== undefined && (separatorOption === 'underline' || separatorOption === 'headsep') && unquoted(value) === '') return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0272, separatorOption));
    if (unquoted(value).length > 1) return this.setRefusal(shown.length > 10 ? oracleError(ORACLE_ERRORS.SQLPLUS_STRING_BEGINNING_TOO_LONG, shown.slice(0, 10)) : oracleError(ORACLE_ERRORS.SQLPLUS_STRING_TOO_LONG, shown));
    if (separatorOption !== undefined && SEPARATOR_CHARACTER_REFUSED.test(unquoted(value))) return this.setRefusal(oracleError(ORACLE_ERRORS.SP2_0272, separatorOption));
    return undefined;
  }

  private separatorCharacter(option: string, value: string, whenOn: string): string | SQLPlusResult {
    if (value.toUpperCase() === 'ON') return whenOn;
    if (value.toUpperCase() === 'OFF') return '';
    return this.singleCharacterOption(value, option) ?? unquoted(value);
  }

  private displayed(lines: readonly string[], layout: 'tabbed' | 'blanks'): string[] {
    const trimmed = this.settings.trimout ? lines.map(line => line.replace(TRAILING_BLANKS, '')) : [...lines];
    const screen = layout === 'tabbed' ? this.tabbed(trimmed) : trimmed;
    if (this.spool !== null) {
      screen.forEach((line, index) => {
        if (line !== lines[index]) this.spoolRenderings.push({ screen: line, spooled: lines[index] });
      });
    }
    return screen;
  }

  private tabbed(lines: readonly string[]): string[] {
    return this.settings.tab ? lines.map(blanksToTabs) : [...lines];
  }

  private showOptionLines(option: string): string[] | null {
    const onOff = (value: boolean): string => (value ? 'ON' : 'OFF');
    const hex = (text: string): string => `"${text}" (hex ${text.charCodeAt(0).toString(16).padStart(2, '0')})`;
    const character = (name: string, value: string): string => (value === '' ? `${name} OFF` : `${name} ${hex(value)}`);
    switch (option) {
      case 'ALL': return SQLPLUS_OPTIONS.filter(([, , listedByShowAll]) => listedByShowAll).flatMap(([name]) => this.showOptionLines(name) ?? []);
      case 'APPINFO': return ['appinfo is OFF and set to "SQL*Plus"'];
      case 'ARRAYSIZE': return [`arraysize ${this.settings.arraysize}`];
      case 'AUTOCOMMIT': return [this.settings.autocommit === 0 ? 'autocommit OFF' : this.settings.autocommit === AUTOCOMMIT_IMMEDIATE ? 'autocommit IMMEDIATE' : `AUTOCOMMIT ON for every ${this.settings.autocommit} DML statements`];
      case 'AUTOPRINT': return ['autoprint OFF'];
      case 'AUTORECOVERY': return ['autorecovery OFF'];
      case 'AUTOTRACE': return [describeAutotrace(this.settings.autotrace)];
      case 'BLOCKTERMINATOR': return [`blockterminator ${hex(BLOCK_TERMINATOR)}`];
      case 'BTITLE': return titleListing('btitle', this.bottomTitle);
      case 'BUFFER': return ['buffer SQL'];
      case 'CLOSECURSOR': return ['closecursor OFF'];
      case 'CMDSEP': return [character('cmdsep', this.settings.cmdsep)];
      case 'COLINVISIBLE': return ['colinvisible OFF'];
      case 'COLJSON': return ['coljson OFF'];
      case 'COLSEP': return [`colsep "${this.settings.colsep}"`];
      case 'COMPATIBILITY': return ['compatibility version NATIVE'];
      case 'CONCAT': return [character('concat', this.settings.concat)];
      case 'CON_ID': return this.showContainerValue(SHOW_CON_ID_COLUMN, () => String(this.currentContainer().id));
      case 'CON_NAME': return this.showContainerValue(SHOW_CON_NAME_COLUMN, () => this.currentContainer().name);
      case 'COPYCOMMIT': return ['copycommit 0'];
      case 'COPYTYPECHECK': return ['COPYTYPECHECK is ON'];
      case 'DEFINE': return [character('define', this.settings.define)];
      case 'DESCRIBE': return [`describe DEPTH ${this.settings.describeDepth} LINENUM ${onOff(this.settings.describeLinenum)} INDENT ${onOff(this.settings.describeIndent)}`];
      case 'DOCUMENT': return ['document ON'];
      case 'ECHO': return [`echo ${onOff(this.settings.echo && !this.silent)}`];
      case 'EDITFILE': return ['editfile "afiedt.buf"'];
      case 'EDITION': return this.showEdition();
      case 'EMBEDDED': return ['embedded OFF'];
      case 'ERRORLOGGING': return ['errorlogging is OFF'];
      case 'ESCAPE': return [character('escape', this.settings.escape)];
      case 'ESCCHAR': return ['escchar OFF'];
      case 'EXITCOMMIT': return ['exitcommit ON'];
      case 'FEEDBACK': return [this.settings.feedbackOnly ? 'feedback ONLY SQL_ID OFF' : this.settings.feedbackRows > 0 ? `FEEDBACK ON for ${this.settings.feedbackRows} or more rows SQL_ID OFF` : 'feedback OFF SQL_ID OFF'];
      case 'FLAGGER': return ['flagger OFF'];
      case 'FLUSH': return ['flush ON'];
      case 'FULLCOLNAME': return ['fullcolname OFF'];
      case 'HEADING': return [`heading ${onOff(this.settings.heading)}`];
      case 'HEADSEP': return [character('headsep', this.settings.headsep)];
      case 'HISTORY': return ['history is OFF'];
      case 'INSTANCE': return ['instance "local"'];
      case 'LINESIZE': return [`linesize ${this.settings.linesize}`];
      case 'LOBOFFSET': return ['loboffset 1'];
      case 'LOBPREFETCH': return ['lobprefetch 0'];
      case 'LOGSOURCE': return ['logsource ""'];
      case 'LONG': return [`long ${this.settings.long}`];
      case 'LONGCHUNKSIZE': return [`longchunksize ${this.settings.longchunksize}`];
      case 'MARKUP': return [...HTML_MARKUP_LINES, describeCsvMarkup(this.settings.csv)];
      case 'MAXDATA': return ['maxdata 0'];
      case 'NEWPAGE': return [`newpage ${this.settings.newpage}`];
      case 'NULL': return [`null "${this.settings.null_display}"`];
      case 'NUMFORMAT': return [`numformat "${this.settings.numformat}"`];
      case 'NUMWIDTH': return [`numwidth ${this.settings.numwidth}`];
      case 'PAGESIZE': return [`pagesize ${this.settings.pagesize}`];
      case 'LNO': return [`lno ${this.reportPosition.line}`];
      case 'PNO': return [`pno ${this.reportPosition.page}`];
      case 'PAUSE': return [this.settings.pause === null ? 'PAUSE is OFF' : `PAUSE is ON and set to "${this.settings.pause}"`];
      case 'RECSEP': return [`recsep ${this.settings.recsep}`];
      case 'RECSEPCHAR': return [`recsepchar ${hex(this.settings.recsepchar)}`];
      case 'PDBS': return this.showPdbs();
      case 'RECYCLEBIN': return this.showRecyclebin();
      case 'RELEASE': return [`release ${SQLPLUS_RELEASE_NUMBER}`];
      case 'REPFOOTER': return titleListing('repfooter', this.reportFooter);
      case 'REPHEADER': return titleListing('repheader', this.reportHeader);
      case 'ROWLIMIT': return ['rowlimit OFF'];
      case 'ROWPREFETCH': return ['rowprefetch 1'];
      case 'SCAN': return [`scan ${onOff(this.settings.scan)}`];
      case 'SECUREDCOL': return ['securedcol is OFF'];
      case 'SERVEROUTPUT': return [this.describeServerOutput()];
      case 'SGA': return this.showSga();
      case 'SHIFTINOUT': return ['shiftinout INVISIBLE'];
      case 'SHOWMODE': return ['showmode OFF'];
      case 'SPACE': return [`space ${this.settings.colsep.length}`];
      case 'SPOOL': return [`spool ${onOff(this.spool !== null)}`];
      case 'SQLBLANKLINES': return [`sqlblanklines ${onOff(this.settings.sqlblanklines)}`];
      case 'SQLCASE': return [`sqlcase ${this.settings.sqlcase}`];
      case 'SQLCODE': return [`sqlcode ${this.lastSqlCode}`];
      case 'SQLCONTINUE': return [`sqlcontinue "${SQL_CONTINUE_PROMPT}"`];
      case 'SQLNUMBER': return ['sqlnumber ON'];
      case 'SQLPLUSCOMPATIBILITY': return [`sqlpluscompatibility ${SQLPLUS_COMPATIBILITY}`];
      case 'SQLPREFIX': return [character('sqlprefix', this.settings.sqlprefix)];
      case 'SQLPROMPT': return [`sqlprompt "${this.settings.sqlprompt}"`];
      case 'SQLTERMINATOR': return [character('sqlterminator', this.settings.sqlterminator)];
      case 'STATEMENTCACHE': return ['statementcache is 0'];
      case 'SUFFIX': return [`suffix "${this.settings.suffix}"`];
      case 'TAB': return [`tab ${onOff(this.settings.tab)}`];
      case 'TERMOUT': return [`termout ${onOff(this.settings.termout)}`];
      case 'TIME': return [`time ${onOff(this.settings.time)}`];
      case 'TIMING': return [`timing ${onOff(this.settings.timing)}`];
      case 'TRIMOUT': return [`trimout ${onOff(this.settings.trimout)}`];
      case 'TRIMSPOOL': return [`trimspool ${onOff(this.settings.trimspool)}`];
      case 'TTITLE': return titleListing('ttitle', this.topTitle);
      case 'UNDERLINE': return [character('underline', this.settings.underline)];
      case 'USER': return [`USER is "${writtenName(this.currentUser)}"`];
      case 'VERIFY': return [`verify ${onOff(this.settings.verify)}`];
      case 'WRAP': return [`wrap : lines will be ${this.settings.wrap ? 'wrapped' : 'truncated'}`];
      case 'XMLOPTIMIZATIONCHECK': return ['xmloptimizationcheck OFF'];
      case 'XQUERY': return ['xquery BASEURI "" CONTEXT "" NODE DEFAULT ORDERING DEFAULT'];
      default: return null;
    }
  }

  private getParamTypeStr(value: string, name?: string): string {
    return PARAMETER_TYPE_NAMES[paramType(value, name)];
  }

  // ── DESCRIBE ─────────────────────────────────────────────────────

  private handleDescribe(objectName: string): SQLPlusResult {
    if (!this.connected || (!this.executor && !this.netSession)) return this.notConnected('DESCRIBE');

    const parts = objectNameParts(objectName);
    if (objectName === '' || /\s/.test(objectName) || parts.length > 2 || parts.slice(0, -1).includes('')) return this.ok([DESCRIBE_USAGE]);
    if (parts[parts.length - 1] === '') {
      this.lastSqlCode = oracleErrorCode(ORACLE_ERRORS.ORA_00931) ?? 0;
      return this.afterSqlError(this.errorReport([ORACLE_ERRORS.ORA_00931]));
    }
    let described: DescribedObject;
    try {
      described = receivedDescription(this.describeOnServer(this.characterSet().toServer(objectName)), this.fromServer());
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastSqlCode = oracleErrorCode(message);
      return this.afterSqlError(this.errorReport([message]));
    }
    switch (described.kind) {
      case 'columns': return this.formatDescribe(described.columns);
      case 'package': return this.formatPackageDescribe(described.members);
      case 'unit': return this.formatStoredUnitDescribe(described);
      case 'sequence': return this.ok([ORACLE_ERRORS.SP2_0381, '']);
      case 'circular-synonym': return this.ok([oracleError(ORACLE_ERRORS.SP2_0749, objectName.trim())]);
      case 'missing':
        this.lastSqlCode = oracleErrorCode(described.error);
        return this.afterSqlError(this.errorReport([described.error]));
    }
  }

  private describeOverOracleNet(objectName: string): DescribedObject {
    const answer = this.callOverOracleNet({ call: OracleNetCallId.Describe, body: { objectName } });
    if (answer.status === OracleNetCallStatus.Error) throw new Error(answer.error);
    if (answer.result?.described === undefined) throw new Error(ORACLE_ERRORS.ORA_03113);
    if (answer.result.currentSchema !== undefined) this.serverCurrentSchema = answer.result.currentSchema;
    return answer.result.described;
  }

  private relationColumns(schema: string, name: string): DescribedColumn[] | null {
    return relationColumns(this.db, this.executor, schema, name);
  }

  private dictionaryColumns(schema: string, name: string): DescribedColumn[] | null {
    return dictionaryColumns(this.db, this.getCurrentSchema(), schema, name);
  }

  pendingStatement(): string {
    return this.sqlBuffer;
  }

  describedColumnsOf(schema: string, name: string): readonly DescribedColumn[] {
    if (!this.connected) return [];
    return this.relationColumns(schema.toUpperCase(), name.toUpperCase()) ?? this.dictionaryColumns(schema.toUpperCase(), name.toUpperCase()) ?? [];
  }

  withPrivilegeSnapshot<T>(run: () => T): T {
    const engine = this.connected ? this.db.catalog.getSecurityEngine() : null;
    return engine === null ? run() : engine.privileges.withRoleSnapshot(run);
  }

  mayRead(schema: string, name: string): boolean {
    const engine = this.connected ? this.db.catalog.getSecurityEngine() : null;
    if (engine === null) return this.connected;
    return engine.privileges.hasObjectPrivilege(this.currentUser, 'SELECT', schema, name, this.enabledRolesOfSession());
  }

  readableColumnsOf(schema: string, name: string): ReadonlySet<string> | null {
    const engine = this.connected ? this.db.catalog.getSecurityEngine() : null;
    if (engine === null) return null;
    return engine.privileges.getColumnRestriction(this.currentUser, 'SELECT', schema, name, this.enabledRolesOfSession());
  }

  writableColumnsOf(schema: string, name: string, privilege: 'INSERT' | 'UPDATE'): ReadonlySet<string> | null {
    const engine = this.connected ? this.db.catalog.getSecurityEngine() : null;
    if (engine === null) return null;
    const enabled = this.enabledRolesOfSession();
    const restriction = engine.privileges.getColumnRestriction(this.currentUser, privilege, schema, name, enabled);
    if (restriction !== null) return restriction;
    return engine.privileges.hasObjectPrivilege(this.currentUser, privilege, schema, name, enabled) ? null : new Set();
  }

  mayExecute(schema: string, name: string): boolean {
    const engine = this.connected ? this.db.catalog.getSecurityEngine() : null;
    if (engine === null) return this.connected;
    const enabled = this.enabledRolesOfSession();
    return engine.privileges.hasObjectPrivilege(this.currentUser, 'EXECUTE', schema, name, enabled)
      || engine.privileges.hasSystemPrivilege(this.currentUser, 'EXECUTE ANY PROCEDURE', enabled);
  }

  executableUnits(): readonly { readonly schema: string; readonly name: string }[] {
    if (!this.connected) return [];
    const units = this.db.catalog.getStoredUnits().filter((unit) => unit.type === 'PROCEDURE' || unit.type === 'FUNCTION').map((unit) => ({ schema: unit.schema, name: unit.name }));
    const packages = this.db.catalog.getPackageMembers().map((member) => ({ schema: member.schema, name: member.pkg }));
    return [...units, ...packages].filter((unit) => unit.schema === this.currentUser.toUpperCase() || this.mayExecute(unit.schema, unit.name));
  }

  definedVariables(): readonly string[] {
    return [...this.defines.keys()];
  }

  mayQueryDictionaryView(name: string): boolean {
    return this.connected && this.db.catalog.canQueryDictionaryView(this.currentUser, name);
  }

  private enabledRolesOfSession(): ReadonlySet<string> | null {
    const session = this.executor?.getContext().session as { getEnabledRoles?: () => ReadonlySet<string> | null } | undefined;
    return session?.getEnabledRoles?.() ?? null;
  }

  columnNamesOf(schema: string, name: string): string[] {
    if (!this.connected) return [];
    return [...relationCatalogOf(this.db, this.executor, this.getCurrentSchema()).columnsOf(`${schema}.${name}`)];
  }

  /**
   * Render a package's public subprograms in SQL*Plus DESC format: one
   * header per member followed by its argument table, like real Oracle.
   */
  private formatPackageDescribe(
    members: readonly DescribedSubprogram[],
  ): SQLPlusResult {
    const output: string[] = [];
    for (const m of [...members].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      output.push(m.kind === 'FUNCTION'
        ? `FUNCTION ${m.name} RETURNS ${m.returnType ?? 'VARCHAR2'}`
        : `PROCEDURE ${m.name}`);
      output.push(...argumentTable(m.parameters));
    }
    return { output: [...this.displayed(output, 'tabbed'), ''], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  /** Render the procedure/function/package spec in SQL*Plus DESC format. */
  private formatStoredUnitDescribe(unit: Extract<DescribedObject, { kind: 'unit' }>): SQLPlusResult {
    const output: string[] = [];
    if (unit.type === 'FUNCTION') {
      output.push(`FUNCTION ${unit.typed} RETURNS ${unit.returnType ?? 'VARCHAR2'}`);
    } else if (unit.type === 'PROCEDURE') {
      output.push(`PROCEDURE ${unit.typed}`);
    } else if (unit.type === 'PACKAGE') {
      output.push(`PACKAGE ${unit.name}`);
    } else {
      output.push(`${unit.type} ${unit.name}`);
    }
    output.push(...argumentTable(unit.parameters));
    return { output: [...this.displayed(output, 'tabbed'), ''], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  /** Render a column list in classic SQL*Plus DESCRIBE format. */
  private formatDescribe(cols: ReadonlyArray<DescribedColumn>): SQLPlusResult {
    const output = describedColumnsTable(cols, this.settings.linesize, this.settings.describeLinenum, this.language() === 'FRENCH' ? FRENCH_DESCRIBE_HEADINGS : undefined);
    return { output: [...this.displayed(output, 'tabbed'), ''], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── CONNECT ──────────────────────────────────────────────────────

  private handleConnect(args: string): SQLPlusResult {
    // CONNECT user/pass  or  CONNECT user/pass AS SYSDBA  or  CONNECT / AS SYSDBA
    args = args.trim();
    let username = '';
    let password = '';
    let sysdba = false;
    if (logonIsMalformed(args)) return this.ok([...INVALID_LOGON]);

    const privilege = /\s+AS\s+(SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC)\s*$/i.exec(args)?.[1].toUpperCase();
    sysdba = privilege === 'SYSDBA';
    const administrativeRole = privilege === undefined || privilege === 'SYSDBA' || privilege === 'SYSASM' ? undefined : privilege as Exclude<AdministrativeRole, 'SYSDBA'>;
    const wasConnected = this.connected;

    const connStr = args.replace(/\s+AS\s+(?:SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC)\s*$/i, '').trim();
    if (privilege === 'SYSASM') {
      this.leaveCurrentConnection();
      return this.connectFailed([ORACLE_ERRORS.ORA_01031], wasConnected);
    }
    if (connStr === '' && privilege === undefined) return this.openConnectDialog('');
    if (connStr === '/' || connStr === '') {
      // A bare `/` is always a LOCAL bequeath connection; reset any 'tcp'
      // transport left over from a prior `user/pass@identifier` CONNECT so
      // SYSDBA authenticates against the OS dba group, not the password
      // file.
      this.transport = 'beq';
      this.connectIdentifier = null;
      this.connectService = null;
      if (this.bequeathRefusal !== null && privilege !== undefined) {
        this.leaveCurrentConnection();
        return this.connectFailed([this.bequeathRefusal], wasConnected);
      }
      if (sysdba) {
        this.leaveCurrentConnection();
        const loginOutput = this.login('SYS', '', true);
        return { output: loginOutput, exit: false, needsMoreInput: false, prompt: this.promptText() };
      }
      if (administrativeRole !== undefined) {
        this.leaveCurrentConnection();
        const loginOutput = this.login('', '', false, undefined, undefined, administrativeRole);
        return { output: loginOutput, exit: false, needsMoreInput: false, prompt: this.promptText() };
      }
      this.leaveCurrentConnection();
      return this.connectAnswer(this.login(this.osAuthenticatedUser(), '', false, undefined, undefined, undefined, true), wasConnected);
    }

    const credentials = connStr.includes('@') ? connStr.slice(0, connStr.indexOf('@')) : connStr;
    if (!credentials.includes('/')) return this.openConnectDialog(args);
    const slash = connStr.indexOf('/');
    username = spelledName(connStr.slice(0, slash));
    password = connStr.slice(slash + 1);

    // user/password@connect_identifier goes through Oracle Net (local
    // listener or a remote host across the simulated network); a plain
    // user/password is a local bequeath connection and does not.
    const quoted = /^"([^"]*)"(.*)$/.exec(password);
    if (quoted !== null) password = `${quoted[1].replace(/@/g, '\u0001')}${quoted[2]}`;
    const atIdx = password.indexOf('@');
    if (quoted !== null && atIdx < 0) password = password.replace(/\u0001/g, '@');
    this.leaveCurrentConnection();
    if (atIdx >= 0) {
      const alias = password.slice(atIdx + 1).trim();
      password = password.slice(0, atIdx).replace(/\u0001/g, '@');
      const stored = username === '' && password === '' ? this.storedLogons?.(alias) ?? null : null;
      if (stored !== null && 'error' in stored) return this.connectFailed([stored.error], wasConnected);
      if (stored !== null && 'username' in stored) ({ username, password } = stored);
      if (this.tnsResolver) {
        const res = this.tnsResolver(alias);
        if (res.ok === false) return this.connectFailed([res.error], wasConnected);
        // Re-bind the session to the resolved database (possibly remote).
        this.db = res.db;
        this.transport = 'tcp';
        this.connectIdentifier = alias;
        this.connectService = res.descriptor.service;
        this.netSession = res.session ?? null;
      } else {
        const outcome = this.db.instance.listener.attemptConnect(alias);
        if (outcome.ok === false) return this.connectFailed([outcome.error], wasConnected);
        this.transport = 'tcp';
        this.connectIdentifier = alias;
        this.connectService = alias;
      }
    } else {
      // No connect identifier → local bequeath; clear any stale 'tcp'.
      this.transport = 'beq';
      this.connectIdentifier = null;
      this.connectService = null;
      if (this.bequeathRefusal !== null) return this.connectFailed([this.bequeathRefusal], wasConnected);
    }

    // `proxy[client]` — the proxy authenticates, the client owns the
    // session. Only the bracketed form carries a proxy; everything else
    // reaches login() exactly as before.
    let proxyUser: string | undefined;
    const proxyMatch = username.match(/^([^[\]]+)\[([^[\]]+)\]$/);
    if (proxyMatch) {
      proxyUser = proxyMatch[1].trim();
      username = proxyMatch[2].trim();
    }

    this.loginFromConnect = true;
    const loginOutput = this.login(username, password, sysdba, proxyUser, undefined, administrativeRole);
    this.loginFromConnect = false;
    if (this.passwordChange !== null) {
      this.passwordChange.wasConnected = wasConnected;
      return { output: [...loginOutput, ...this.passwordChangeHeader()], exit: false, needsMoreInput: false, prompt: this.promptText(), pendingInput: this.pendingPasswordPrompt()! };
    }
    return this.connectAnswer(loginOutput, wasConnected);
  }

  private connectAnswer(loginOutput: string[], wasConnected: boolean): SQLPlusResult {
    if (!this.connected && loginOutput[0] === 'ERROR:') {
      this.lastSqlCode = oracleErrorCode(loginOutput.slice(1).join('\n'));
      return this.afterSqlError(this.errorReport(loginOutput.slice(1)), wasConnected ? [NO_LONGER_CONNECTED] : []);
    }
    return { output: loginOutput, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private connectFailed(messages: readonly string[], wasConnected: boolean): SQLPlusResult {
    this.lastSqlCode = oracleErrorCode(messages.join('\n'));
    return this.afterSqlError(this.errorReport(messages), wasConnected ? [NO_LONGER_CONNECTED] : []);
  }

  // ── HELP ─────────────────────────────────────────────────────────

  private handleHelp(): SQLPlusResult {
    return {
      output: [
        '',
        'HELP',
        '----',
        ' @             Execute a script file',
        ' COLUMN        Define a column format',
        ' CONNECT       Connect to a database',
        ' DEFINE        Define a substitution variable',
        ' DESCRIBE      Describe an object',
        ' EDIT          Edit the SQL buffer',
        ' EXIT          Exit SQL*Plus',
        ' HOST          Execute a host operating system command',
        ' PRINT         Display the value of a bind variable',
        ' PROMPT        Display text to the screen',
        ' QUIT          Exit SQL*Plus',
        ' SET           Set a SQL*Plus system variable',
        ' SHOW          Show a SQL*Plus system variable',
        ' SPOOL         Store query results in a file',
        ' STARTUP       Start an Oracle instance',
        ' SHUTDOWN      Shut down an Oracle instance',
        ' VARIABLE      Declare a bind variable',
        '',
      ],
      exit: false,
      needsMoreInput: false,
      prompt: this.promptText(),
    };
  }

  // ── SPOOL ────────────────────────────────────────────────────────

  // ── ORADEBUG ─────────────────────────────────────────────────────

  private oradebugSession: number | null = null;

  private oradebugAttach(words: string[]): string {
    const [command, value] = [words[0].toUpperCase(), words[1]];
    if (words.length < 2 || words.length > 3) return oracleError(ORACLE_ERRORS.ORA_00073, command, '1', '2');
    if (!/^\d+$/.test(value)) return ORACLE_ERRORS.ORA_01858;
    const inst = this.db.instance;
    const processes = inst.processTable();
    if (command === 'SETOSPID') {
      const found = processes.find(process => process.spid === Number(value));
      return found === undefined ? oracleError(ORACLE_ERRORS.ORA_00072, value) : `Oracle pid: ${found.orapid}, Unix process pid: ${found.spid}, image: ${found.program}`;
    }
    const orapid = Number(value);
    if (orapid < 1 || orapid > inst.highestOraclePid()) return oracleError(ORACLE_ERRORS.ORA_00071, String(inst.highestOraclePid()));
    const found = processes.find(process => process.orapid === orapid);
    if (found === undefined || found.spid === null) return oracleError(ORACLE_ERRORS.ORA_00072, `Unix process pid: 0, image: ${found?.program ?? ''}`);
    return `Oracle pid: ${found.orapid}, Unix process pid: ${found.spid}, image: ${found.program}`;
  }

  private handleOradebug(line: string): SQLPlusResult {
    const rest = line.replace(/^ORADEBUG\s*/i, '').trim();
    const upper = rest.toUpperCase();
    const inst = this.db.instance;
    if (upper === 'TRACEFILE_NAME') {
      const debugged = this.oradebugSession === this.sid ? inst.getServerProcess(this.sid) : undefined;
      if (debugged === undefined) return { output: [ORACLE_ERRORS.ORA_00074], exit: false, needsMoreInput: false, prompt: this.promptText() };
      const path = inst.sessionTracePath(debugged.pid);
      return { output: [path], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    if (upper.startsWith('SETMYPID')) {
      this.oradebugSession = this.sid;
      return { output: ['Statement processed.'], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    if (upper.startsWith('SETOSPID') || upper.startsWith('SETORAPID')) {
      return { output: [this.oradebugAttach(rest.split(/\s+/))], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    if (upper.startsWith('DUMP ') || upper.startsWith('EVENT ') || upper.startsWith('SESSION_EVENT')
        || upper.startsWith('SHORT_STACK') || upper.startsWith('UNLIMIT') || upper.startsWith('SUSPEND')
        || upper.startsWith('RESUME')) {
      return { output: ['Statement processed.'], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    return { output: ['Statement processed.'], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── USERACT (UserActivityTracker inspector) ──────────────────────

  private handleUserAct(line: string): SQLPlusResult {
    const arg = line.replace(/^USERACT\s*/i, '').trim().toUpperCase();
    const all = this.db.userActivity.getAllStats();
    const rows = arg ? all.filter(s => s.username === arg) : all;
    if (rows.length === 0) {
      return { output: [arg ? `No activity recorded for ${arg}.` : 'No user activity recorded yet.'],
               exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    const out: string[] = ['USER       LOGONS  FAILED  PWD_CHG  LOCKS  LAST_LOGON               LAST_LOGOFF             TOTAL_SECS'];
    out.push('---------- ------- ------- -------- ------ ------------------------ ------------------------ ----------');
    for (const s of rows) {
      const fmt = (d: Date | null) => d ? d.toISOString().slice(0, 19).replace('T', ' ') : '                   ';
      out.push(
        `${padToWidth(s.username, 10)} ${padToWidth(String(s.logonCount), 7, 'right')} ${padToWidth(String(s.failedLogonCount), 7, 'right')} ${padToWidth(String(s.passwordChangeCount), 8, 'right')} ${padToWidth(String(s.lockEvents), 6, 'right')} ${padToWidth(fmt(s.lastLogonAt), 24)} ${padToWidth(fmt(s.lastLogoffAt), 24)} ${padToWidth(String(s.totalSessionSeconds), 10, 'right')}`,
      );
    }
    return { output: out, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── SECDEMO ──────────────────────────────────────────────────────

  /**
   * Drive the security-audit demonstration. Accepted forms:
   *   SECDEMO RUN              run every canonical fraud scenario
   *   SECDEMO SCAN SOD         re-run the SoD evaluator on every user
   *   SECDEMO SCAN DORMANT     re-run the dormant-account analyzer
   *   SECDEMO STATUS           summarise journal sizes
   *   SECDEMO (default)        run every scenario then print status
   */
  private handleSecDemo(line: string): SQLPlusResult {
    const args = line.replace(/^SECDEMO\s*/i, '').trim().toUpperCase();
    const out: string[] = [];
    const journal = this.db.instance.getAuditJournal();

    if (args === 'STATUS' || args === '') {
      // fall-through: STATUS handled below
    }

    if (args === '' || args === 'RUN' || args === 'RUN ALL') {
      out.push('Running security-audit fraud scenarios...');
      const results = this.db.fraudSimulator.runAll();
      for (const r of results) {
        out.push(`  [${r.scenario}] steps=${r.steps.length}`);
      }
      out.push('');
    } else if (args === 'SCAN SOD') {
      const n = this.db.sodEvaluator.scanAll();
      out.push(`SoD scan complete — ${n} new violation(s) journaled.`);
      return { output: out, exit: false, needsMoreInput: false, prompt: this.promptText() };
    } else if (args === 'SCAN DORMANT') {
      const n = this.db.dormantAnalyzer.sweep();
      out.push(`Dormant-account sweep complete — ${n} account(s) flagged.`);
      return { output: out, exit: false, needsMoreInput: false, prompt: this.promptText() };
    } else if (args !== 'STATUS') {
      out.push(`SP2-0734: unknown SECDEMO subcommand "${args}"`);
      out.push('Available: RUN | SCAN SOD | SCAN DORMANT | STATUS');
      return { output: out, exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    out.push('Security audit journal status:');
    out.push(`  Connection traces:    ${journal.getConnectionTraces().length}`);
    out.push(`  DDL history:          ${journal.getDdlHistory().length}`);
    out.push(`  DML history:          ${journal.getDmlHistory().length}`);
    out.push(`  Sensitive accesses:   ${journal.getSensitiveAccessRecords().length}`);
    out.push(`  Privilege usage rows: ${journal.getPrivilegeUsage().length}`);
    out.push(`  SoD policies:         ${journal.getSodPolicies().length}`);
    out.push(`  SoD violations:       ${journal.getSodViolations().length}`);
    out.push(`  Dormant accounts:     ${journal.getDormantAccounts().length}`);
    out.push(`  Anomalies:            ${journal.getAnomalies().length}`);
    return { output: out, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── ARCHIVE LOG LIST ─────────────────────────────────────────────

  private insufficientPrivileges(): SQLPlusResult {
    return { output: [ORACLE_ERRORS.ORA_01031], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private handleArchiveLogList(): SQLPlusResult {
    const inst = this.db.instance;
    const destination = localArchiveDestination(inst.getAllParameters(), ORACLE_CONFIG.HOME);
    const groups = inst.getRedoLogGroups();
    const current = groups.find(g => g.status === 'CURRENT') ?? groups[0];
    const currentSeq = current?.sequence ?? 1;
    const used = groups.map(g => g.sequence).filter(sequence => sequence > 0);
    const oldest = used.length > 0 ? Math.min(...used) : currentSeq;
    const lines = [
      `Database log mode              ${inst.archiveLogMode ? 'Archive Mode' : 'No Archive Mode'}`,
      `Automatic archival             ${inst.archiveLogMode ? 'Enabled' : 'Disabled'}`,
      `Archive destination            ${archiveLogListDestination(destination)}`,
      `Oldest online log sequence     ${oldest}`,
    ];
    if (inst.archiveLogMode) {
      lines.push(`Next log sequence to archive   ${currentSeq}`);
    }
    lines.push(`Current log sequence           ${currentSeq}`);
    return { output: lines, exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  // ── HOST / ! ────────────────────────────────────────────────────

  private handleHost(line: string): SQLPlusResult {
    let cmd: string;
    if (line.startsWith('!')) cmd = line.substring(1).trim();
    else if (line.length <= 4) cmd = '';
    else cmd = line.substring(5).trim();

    if (!this.hostRunner) {
      return { output: ['SP2-0734: HOST command is not available in this environment.'], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }
    if (!cmd) return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText(), hostShell: true };
    if (INTERACTIVE_HOST_LAUNCHER.test(cmd)) return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText(), hostShell: true, hostShellCommand: cmd };
    return { output: [...this.hostRunner.execute(this.characterSet().shown(cmd)).map((line) => this.characterSet().typed(line)), ''], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private handleSpool(args: string): SQLPlusResult {
    const upper = args.toUpperCase();
    if (!args) {
      // Bare SPOOL reports the current state, like the real client.
      return this.ok([this.spool
        ? `currently spooling to ${this.spool.path}`
        : 'not spooling currently']);
    }
    if (upper === 'OFF' || upper === 'OUT') {
      if (!this.spool) return this.ok(['not spooling currently']);
      // Close after the wrapper captures this very command — the real
      // spool file ends with the "SQL> spool off" line.
      this.spoolClosing = true;
      return this.ok();
    }
    const m = /^(\S+)(?:\s+(CREATE|REPLACE|APPEND))?\s*$/i.exec(args);
    if (!m) {
      return this.ok(['SP2-0768: Illegal SPOOL command']);
    }
    let path = m[1];
    const mode = (m[2] ?? 'REPLACE').toUpperCase();
    // SQL*Plus appends .lst when the file name carries no extension.
    const base = path.split('/').pop() ?? path;
    if (!base.includes('.')) path += '.lst';
    if (!this.fileIO) {
      return this.afterOsError([`SP2-0606: Cannot create SPOOL file "${path}"`], NO_SUCH_FILE, true);
    }
    const resolved = this.fileIO.resolve(path);
    const prior = this.fileIO.read(resolved);
    if (mode === 'CREATE' && prior !== null) {
      return this.ok([`SP2-0771: File "${path}" already exists. Use another name or "SPOOL filename[.ext] REPLACE"`]);
    }
    const lines: string[] = [];
    if (mode === 'APPEND' && prior) lines.push(...prior.replace(/\n$/, '').split('\n'));
    if (!this.fileIO.write(resolved, lines.length ? lines.join('\n') + '\n' : '')) {
      return this.afterOsError([`SP2-0606: Cannot create SPOOL file "${path}"`], NO_SUCH_FILE, true);
    }
    this.flushSpool();
    this.spool = { path: resolved, lines };
    return this.ok();
  }

  private flushSpool(): void {
    if (this.spool && this.fileIO) {
      this.fileIO.write(this.spool.path, this.characterSet().shown(this.spool.lines.join('\n') + '\n'));
    }
  }

  private recordInSpool(lines: readonly string[]): void {
    const renderings = this.spoolRenderings;
    this.spoolRenderings = [];
    if (this.spool === null) return;
    for (const line of lines) {
      const next = renderings[0];
      const recorded = next !== undefined && next.screen === line ? next.spooled : line;
      if (recorded !== line) renderings.shift();
      this.spool.lines.push(this.settings.trimspool ? recorded.replace(/\s+$/, '') : recorded);
    }
  }

  private closeSpoolIfAsked(): void {
    if (!this.spoolClosing) return;
    this.flushSpool();
    this.spool = null;
    this.spoolClosing = false;
  }

  /**
   * @name / @@name / START name — read the script from the device VFS
   * and feed its lines through the normal line processor. SET ECHO ON
   * prints each script command behind its prompt, exactly like the
   * real client (ECHO never applies to interactive input).
   */
  private scriptFile(name: string): { path: string; content: string | null | undefined } {
    const path = this.withDefaultSuffix(this.withOracleHome(name));
    return { path, content: this.readFile(this.fileIO ? this.fileIO.resolve(path) : path) };
  }

  private withOracleHome(name: string): string {
    return name.replaceAll('?', this.environmentVariable('ORACLE_HOME') || ORACLE_CONFIG.HOME);
  }

  private withDefaultSuffix(name: string): string {
    const base = name.split('/').pop() ?? name;
    return base.includes('.') || this.settings.suffix === '' ? name : `${name}.${this.settings.suffix}`;
  }

  private typedFile(content: string | null): string | null {
    return content === null ? null : this.characterSet().typed(content);
  }

  private readFile(resolved: string): string | null {
    return this.typedFile(this.fileIO?.read(resolved) ?? this.db.instance.readDeviceFile(resolved) ?? null);
  }

  scriptOpenError(name: string): string | null {
    const { path, content } = this.scriptFile(name);
    return content === null || content === undefined ? this.shownText(`SP2-0310: unable to open file "${path}"`) : null;
  }

  private runScript(cmd: string): SQLPlusResult {
    const name = cmd.startsWith('@')
      ? cmd.replace(/^@@?/, '').trim()
      : cmd.substring(6).trim();
    if (!name) return this.ok([this.clientText('SP2-0310: unable to open file ""')]);
    const { path, content } = this.scriptFile(name);
    if (content === null || content === undefined) {
      return this.afterOsError([this.clientText(`SP2-0310: unable to open file "${path}"`)], NO_SUCH_FILE, false);
    }
    return this.runScriptLines(content);
  }

  private runScriptLines(content: string, echoed = true): SQLPlusResult {
    const output: string[] = [];
    let scriptPrompt = this.promptText();
    for (const raw of content.replace(/\n$/, '').split('\n')) {
      const echo = echoed && this.settings.echo && !this.silent ? [`${scriptPrompt}${raw}`] : [];
      if (this.settings.termout) output.push(...echo);
      this.recordInSpool(echo);
      const inner = this.processLineInner(raw);
      if (this.settings.termout) output.push(...inner.output);
      this.recordInSpool(inner.spooled ?? inner.output);
      this.closeSpoolIfAsked();
      scriptPrompt = inner.prompt;
      if (inner.exit) {
        return { output, spooled: [], exit: true, exitCode: inner.exitCode, needsMoreInput: false, prompt: inner.prompt };
      }
    }
    return { output, spooled: [], exit: false, needsMoreInput: this.collecting(), prompt: this.collecting() ? this.linePrompt() : this.promptText() };
  }

  // ── COLUMN ──────────────────────────────────────────────────────

  private handleColumn(args: string): SQLPlusResult {
    if (!args) {
      const blocks = [...this.columnFormats.values()].reverse().map(fmt => columnListing(fmt, this.settings.headsep));
      if (blocks.length === 0) return this.ok([ORACLE_ERRORS.SP2_0045]);
      return this.ok(blocks.flatMap((block, index) => (index === 0 ? block : ['', ...block])));
    }

    const nameLength = /^(?:"[^"]*"|'[^']*'|\S+)/.exec(args)![0].length;
    const typedName = unquoted(args.slice(0, nameLength));
    const colName = typedName.toUpperCase();
    const optionText = args.slice(nameLength).trim();

    const stored = findColumnFormat(this.columnFormats, typedName);
    if (optionText === '') {
      if (stored === undefined) return this.ok([oracleError(ORACLE_ERRORS.SP2_0046, typedName.toLowerCase())]);
      return this.ok(columnListing(stored, this.settings.headsep));
    }

    const outcome = parseColumnOptions(stored ?? { name: colName, typedName }, optionText, this.settings.headsep, like => findColumnFormat(this.columnFormats, like));
    if (outcome.kind === 'refused') return this.ok([outcome.error]);
    if (outcome.kind === 'cleared') {
      if (stored === undefined) return this.ok([oracleError(ORACLE_ERRORS.SP2_0046, typedName.toLowerCase())]);
      this.columnFormats.delete(stored.name);
      return this.ok();
    }
    this.columnFormats.set(outcome.format.name, outcome.format);
    return this.ok([...outcome.warnings]);
  }

  // ── DEFINE ─────────────────────────────────────────────────────

  private definedEntry(name: string): SqlPlusDefineValue | undefined {
    const builtin = this.builtinDefines().find(([candidate]) => candidate === name)?.[1];
    return this.defines.get(name) ?? (builtin === undefined ? undefined : { text: builtin });
  }

  private definedValue(name: string): string | undefined {
    return this.definedEntry(name)?.text;
  }

  private builtinDefines(): Array<[string, string]> {
    const banner = this.db.instance.getVersionBanner();
    return [
      ['_DATE', renderDateFormat(hostNowDate(), 'DD-MON-YY', 'date')],
      ['_CONNECT_IDENTIFIER', this.connectIdentifier ?? this.db.instance.config.sid],
      ['_USER', this.currentUser || 'SYS'],
      ['_PRIVILEGE', this.connectionPrivilege === null ? '' : `AS ${this.connectionPrivilege}`],
      ['_SQLPLUS_RELEASE', SQLPLUS_RELEASE_NUMBER],
      ['_EDITOR', 'vi'],
      ['_O_VERSION', banner.join('\n')],
      ['_O_RELEASE', SQLPLUS_RELEASE_NUMBER],
    ];
  }

  private handleDefine(args: string): SQLPlusResult {
    if (!args) {
      // Show all defines
      const output = [...this.builtinDefines().map(([name, text]): [string, SqlPlusDefineValue] => [name, { text }]), ...this.defines].map(([name, value]) => defineListing(name, value));
      return { output, exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    // Check if it's a query: DEFINE varname (no =)
    if (!args.includes('=')) {
      const varName = args.trim().toUpperCase();
      const value = this.definedEntry(varName);
      if (value !== undefined) {
        return { output: [defineListing(varName, value)], exit: false, needsMoreInput: false, prompt: this.promptText() };
      }
      return { output: [`SP2-0135: symbol ${varName.toLowerCase()} is UNDEFINED`], exit: false, needsMoreInput: false, prompt: this.promptText() };
    }

    // DEFINE var = value
    const eqIdx = args.indexOf('=');
    const varName = args.substring(0, eqIdx).trim().toUpperCase();
    let value = args.substring(eqIdx + 1).trim();
    // Strip surrounding quotes
    value = value.replace(/^['"]|['"]$/g, '');
    this.defines.set(varName, { text: value });
    return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private bufferLines(): string[] {
    return this.lastStatement.length > 0 ? this.lastStatement.split('\n') : [];
  }

  private showBufferLine(lines: string[], index: number): string {
    return `${String(index + 1).padStart(3)}${index === this.editLine ? '*' : ' '} ${lines[index]}`;
  }

  private listBuffer(selector: string): SQLPlusResult {
    const lines = this.bufferLines();
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    if (lines.length === 0) return reply([ORACLE_ERRORS.SP2_0223]);
    const range = selector === '' ? { first: 0, last: lines.length - 1 } : bufferLineRange(selector, lines.length, this.editLine);
    if ('refusal' in range) return reply([range.refusal]);
    this.editLine = range.last;
    return reply(this.displayed(lines.slice(range.first, range.last + 1).map((_, offset) => this.showBufferLine(lines, range.first + offset)), 'blanks'));
  }

  private changeBufferLine(spec: string): SQLPlusResult {
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    const lines = this.bufferLines();
    if (lines.length === 0) return reply(['SP2-0024: Nothing to change.']);
    const delimiter = spec[0];
    const parts = spec.slice(1).split(delimiter);
    const from = parts[0] ?? '';
    const to = parts[1] ?? '';
    const at = lines[this.editLine].indexOf(from);
    if (from === '' || at < 0) return reply(['SP2-0023: String not found.']);
    lines[this.editLine] = lines[this.editLine].slice(0, at) + to + lines[this.editLine].slice(at + from.length);
    this.lastStatement = lines.join('\n');
    return reply(this.displayed([this.showBufferLine(lines, this.editLine)], 'blanks'));
  }

  private appendToBufferLine(typed: string): SQLPlusResult {
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    const terminator = this.settings.sqlterminator;
    const text = terminator !== '' && typed.endsWith(terminator) ? typed.slice(0, -terminator.length) : typed;
    if (text === '') return reply([ORACLE_ERRORS.SP2_0004]);
    const lines = this.bufferLines();
    if (lines.length === 0) {
      this.lastStatement = text;
      this.editLine = 0;
      return reply([]);
    }
    lines[this.editLine] += text;
    this.lastStatement = lines.join('\n');
    return reply(this.displayed([this.showBufferLine(lines, this.editLine)], 'blanks'));
  }

  private inputBufferLine(text: string): SQLPlusResult {
    const lines = this.bufferLines();
    lines.splice(lines.length === 0 ? 0 : this.editLine + 1, 0, text.replace(/^\s+/, ''));
    this.lastStatement = lines.join('\n');
    this.editLine = lines.length === 1 ? 0 : this.editLine + 1;
    return { output: [], exit: false, needsMoreInput: false, prompt: this.promptText() };
  }

  private bufferFilePath(name: string): string {
    const withExtension = this.withDefaultSuffix(name);
    return this.fileIO ? this.fileIO.resolve(withExtension) : withExtension;
  }

  private saveBuffer(spec: string): SQLPlusResult {
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    const words = spec.split(/\s+/);
    const mode = /^(CREATE|REPLACE|APPEND)$/i.test(words[words.length - 1] ?? '') && words.length > 1 ? words.pop()!.toUpperCase() : 'CREATE';
    const path = this.bufferFilePath(words.join(' '));
    if (this.lastStatement.length === 0) return reply(['SP2-0107: Nothing to save.']);
    if (!this.fileIO) return reply([`SP2-0110: Cannot create save file "${path}"`]);
    const existing = this.fileIO.read(path);
    if (existing !== null && mode === 'CREATE') return reply([`SP2-0540: File "${path}" already exists.`, 'Use "SAVE filename[.ext] REPLACE".']);
    const body = `${this.lastStatement}\n/\n`;
    if (!this.fileIO.write(path, `${mode === 'APPEND' && existing !== null ? existing : ''}${this.characterSet().shown(body)}`)) return reply([`SP2-0110: Cannot create save file "${path}"`]);
    return reply([mode === 'REPLACE' ? `Wrote file ${path}` : mode === 'APPEND' ? `Appended file to ${path}` : `Created file ${path}`]);
  }

  private getBuffer(spec: string): SQLPlusResult {
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    const words = spec.split(/\s+/);
    const quiet = /^NOLIST$/i.test(words[words.length - 1] ?? '') && words.length > 1;
    if (quiet) words.pop();
    if (/^(FILE|LIST)$/i.test(words[0] ?? '') && words.length > 1) words.shift();
    const path = this.bufferFilePath(words.join(' '));
    const content = this.typedFile(this.fileIO?.read(path) ?? null);
    if (content === null) return reply([`SP2-0160: unable to open "${path}"`]);
    const lines = content.replace(/\n+$/, '').split('\n');
    while (lines.length > 0 && /^\/\s*$/.test(lines[lines.length - 1])) lines.pop();
    this.lastStatement = lines.join('\n');
    this.editLine = Math.max(0, lines.length - 1);
    return quiet ? reply([]) : this.listBuffer('');
  }

  private deleteBufferLine(selector: string): SQLPlusResult {
    const reply = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    const lines = this.bufferLines();
    if (lines.length === 0) return reply([ORACLE_ERRORS.SP2_0026]);
    const range = bufferLineRange(selector === '' ? '*' : selector, lines.length, this.editLine);
    if ('refusal' in range) return reply([range.refusal]);
    lines.splice(range.first, range.last - range.first + 1);
    this.lastStatement = lines.join('\n');
    this.editLine = Math.max(0, Math.min(range.first, lines.length - 1));
    return reply([]);
  }

  // ── VARIABLE ───────────────────────────────────────────────────

  private handleVariable(args: string): SQLPlusResult {
    const reply = (output: readonly string[]): SQLPlusResult => ({ output: [...output], exit: false, needsMoreInput: false, prompt: this.promptText() });
    const spelled = args.split(/\s+/)[0].toLowerCase();
    if (spelled === '') {
      if (this.bindVariables.size === 0) return reply([ORACLE_ERRORS.SP2_0568]);
      return reply([...this.bindVariables].flatMap(([name, info], index) => [...(index > 0 ? [''] : []), ...bindDeclarationLines(name, info.type)]));
    }
    if (!/^[a-z][\w$#]*$/.test(spelled)) return reply([oracleError(ORACLE_ERRORS.SP2_0553, spelled)]);
    const name = spelled.toUpperCase();
    const typeText = args.slice(spelled.length).trim();
    if (typeText === '') {
      const info = this.bindVariables.get(name);
      return reply(info === undefined ? [oracleError(ORACLE_ERRORS.SP2_0552, spelled)] : bindDeclarationLines(name, info.type));
    }
    const declared = declareBindType(typeText);
    if ('refusal' in declared) return reply(declared.refusal);
    this.bindVariables.set(name, { type: declared.type, value: null });
    return reply([]);
  }

  // ── PRINT ──────────────────────────────────────────────────────

  private printBind(name: string, info: { type: string; value: unknown }): string[] {
    this.bindHeadings = [];
    const cursor = info.value as { rows: ResultSet['rows']; position: number; columnMeta?: ResultSet['columns'] } | null;
    if (/^REFCURSOR$/i.test(info.type) && cursor !== null && typeof cursor === 'object' && cursor.columnMeta !== undefined) {
      const remaining = cursor.rows.slice(cursor.position + 1);
      cursor.position = cursor.rows.length;
      const lines = remaining.length === 0 ? [] : this.formatQueryResult({ columns: cursor.columnMeta, rows: remaining, isQuery: true });
      this.reportPosition.feedbackPrinted(1);
      return [...lines, ...this.queryFeedbackLines(remaining.length)];
    }
    const value = (info.value ?? null) as ResultSet['rows'][number][number];
    return [...this.formatQueryResult({ columns: [{ name, dataType: bindDisplayType(info.type) }], rows: [[value]], isQuery: true }), ''];
  }

  private handlePrint(args: string): SQLPlusResult {
    if (!this.connected) return this.notConnected('PRINT');
    const result = (output: string[]): SQLPlusResult => ({ output, exit: false, needsMoreInput: false, prompt: this.promptText() });
    if (!args) {
      if (this.bindVariables.size === 0) return result([ORACLE_ERRORS.SP2_0568]);
      const output: string[] = [];
      for (const [name, info] of this.bindVariables) output.push(...this.printBind(name, info));
      return result(output);
    }
    const output: string[] = [];
    for (const word of args.split(/\s+/)) {
      const varName = word.replace(/^:/, '').toUpperCase();
      const info = this.bindVariables.get(varName);
      if (!info) return result([...output, oracleError(ORACLE_ERRORS.SP2_0552, varName)]);
      output.push(...this.printBind(varName, info));
    }
    return result(output);
  }

  // ── Prompt ───────────────────────────────────────────────────────

  private clockOfDay(): string {
    const now = hostNowDate();
    return [now.getHours(), now.getMinutes(), now.getSeconds()].map(part => String(part).padStart(2, '0')).join(':');
  }

  getPrompt(): string {
    return this.characterSet().shown(this.promptText());
  }

  private linePrompt(): string {
    return `${String(this.lineNumber).padStart(3)}  `;
  }

  private promptText(): string {
    return this.pendingReadPrompt() ?? (this.silent ? '' : `${this.settings.time ? `${this.clockOfDay()} ` : ''}${this.settings.sqlprompt}`);
  }

  isConnected(): boolean {
    return this.connected;
  }

  getCurrentUser(): string {
    return this.currentUser;
  }

  getCurrentSchema(): string {
    return (this.executor?.getContext().currentSchema ?? this.serverCurrentSchema ?? this.currentUser).toUpperCase();
  }

  isSysdba(): boolean {
    return this.asSysdba;
  }

  private get asSysdba(): boolean {
    return this.connectionPrivilege === 'SYSDBA';
  }
}
