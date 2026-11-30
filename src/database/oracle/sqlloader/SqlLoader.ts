import type { OracleDatabase } from '../OracleDatabase';
import type { ColumnMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS, oracleError } from '../OracleConfig';
import { hostBannerDate, hostWallIso } from '../time/OracleHostClock';
import { ControlFileError, parseControlFile, type FieldSpec, type TableSpec, type ControlFile } from './ControlFile';

export interface SqlLoaderIo {
  read(path: string): string | null;
  write(path: string, content: string): void;
}

export interface SqlLoaderOutcome {
  lines: string[];
  exitCode: number;
}

const EXIT_SUCCESS = 0;
const EXIT_FAILURE = 1;
const EXIT_WARNING = 2;
const EXIT_FATAL = 3;

const NUMERIC_BASE_TYPES = new Set(['INTEGER', 'SMALLINT', 'BIGINT', 'NUMERIC', 'DECIMAL', 'FLOAT', 'DOUBLE', 'REAL']);
const DATE_BASE_TYPES = new Set(['DATE', 'TIMESTAMP']);

export const SQLLDR_USAGE: readonly string[] = [
  '',
  'Usage: SQLLDR keyword=value [,keyword=value,...]',
  '',
  'Valid Keywords:',
  '',
  '    userid -- ORACLE username/password',
  '   control -- control file name',
  '       log -- log file name',
  '       bad -- bad file name',
  '      data -- data file name',
  '   discard -- discard file name',
  'discardmax -- number of discards to allow          (Default all)',
  '      skip -- number of logical records to skip    (Default 0)',
  '      load -- number of logical records to load    (Default all)',
  '    errors -- number of errors to allow            (Default 50)',
  '      rows -- number of rows in conventional path bind array or between direct path data saves',
  '              (Default: Conventional path 64, Direct path all)',
  '  bindsize -- size of conventional path bind array in bytes  (Default 256000)',
  '    silent -- suppress messages during run (header,feedback,errors,discards,partitions)',
  '    direct -- use direct path                      (Default FALSE)',
  '   parfile -- parameter file: name of file that contains parameter specifications',
  '',
  'PLEASE NOTE: Command-line parameters may be specified either by',
  'position or by keywords.  An example of the former case is \'sqlldr',
  'scott/tiger foo\'; an example of the latter is \'sqlldr control=foo',
  'userid=scott/tiger\'.  One may specify parameters by position before',
  'but not after parameters specified by keywords.  For example,',
  '\'sqlldr scott/tiger control=foo logfile=log\' is allowed, but',
  '\'sqlldr scott/tiger control=foo log\' is not, even though the',
  'position of the parameter \'log\' is correct.',
  '',
];

const POSITIONAL_KEYS = ['USERID', 'CONTROL', 'LOG', 'BAD', 'DATA', 'DISCARD', 'DISCARDMAX', 'SKIP', 'LOAD', 'ERRORS', 'ROWS', 'BINDSIZE', 'SILENT', 'DIRECT'];

export function parseSqlLoaderArguments(args: readonly string[]): { params: Map<string, string>; error: string | null } {
  const params = new Map<string, string>();
  let keywordSeen = false;
  let position = 0;
  for (const arg of args) {
    const equals = arg.indexOf('=');
    if (equals > 0) {
      keywordSeen = true;
      params.set(arg.slice(0, equals).toUpperCase(), arg.slice(equals + 1));
      continue;
    }
    if (keywordSeen) return { params, error: `LRM-00116: syntax error at '${arg}' following '${[...params.keys()].pop()?.toLowerCase()}'` };
    const key = POSITIONAL_KEYS[position++];
    if (key) params.set(key, arg);
  }
  return { params, error: null };
}

function withExtension(name: string, extension: string): string {
  return /\.[^/.]+$/.test(name) ? name : `${name}${extension}`;
}

function baseName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1);
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

function resolveOutputName(explicit: string | undefined, dataFile: string, extension: string): string {
  if (!explicit) return `${dataFile.slice(0, dataFile.lastIndexOf('.') > dataFile.lastIndexOf('/') ? dataFile.lastIndexOf('.') : dataFile.length)}${extension}`;
  return explicit.endsWith('/') ? `${explicit}${baseName(dataFile)}${extension}` : withExtension(explicit, extension);
}

interface RejectedRecord { number: number; text: string; reason: string[] }

function splitRecords(content: string): string[] {
  const records = content.split(/\r?\n/);
  if (records.length > 0 && records[records.length - 1] === '') records.pop();
  return records;
}

function fieldValues(table: TableSpec, record: string): Map<string, string | null> | string {
  const values = new Map<string, string | null>();
  let cursor = 0;
  let previousEnd = 0;
  for (const field of table.fields) {
    let raw: string | null;
    if (field.constant !== null) raw = field.constant;
    else if (field.sysdate) raw = null;
    else if (field.start !== null) {
      const start = field.start === -1 ? previousEnd + 1 : field.start;
      const end = field.end === null || field.end === -1 ? start : field.end;
      raw = record.slice(start - 1, end).trim();
      previousEnd = end;
      cursor = end;
    } else {
      const delimiter = field.terminatedBy ?? table.fieldsTerminatedBy;
      const enclosure = field.enclosedBy ?? table.fieldsEnclosedBy;
      if (cursor > record.length && delimiter !== null) {
        if (!table.trailingNullCols) return 'SQL*Loader-500: Column not found before end of logical record (use TRAILING NULLCOLS)';
        raw = null;
      } else {
        const taken = readDelimited(record, cursor, delimiter, enclosure);
        raw = taken.value;
        cursor = taken.next;
      }
    }
    if (raw !== null && field.nullIf !== null && raw === field.nullIf.value) raw = null;
    if (raw !== null && raw === '' && field.constant === null) raw = null;
    values.set(field.name, raw);
  }
  return values;
}

function readDelimited(record: string, from: number, delimiter: string | null, enclosure: { open: string; close: string } | null): { value: string; next: number } {
  let position = from;
  if (delimiter === 'WHITESPACE') while (position < record.length && /\s/.test(record[position])) position += 1;
  if (enclosure && record.startsWith(enclosure.open, position)) {
    const bodyStart = position + enclosure.open.length;
    let end = bodyStart;
    let body = '';
    while (end < record.length) {
      if (record.startsWith(enclosure.close + enclosure.close, end) && enclosure.open === enclosure.close) { body += enclosure.close; end += enclosure.close.length * 2; continue; }
      if (record.startsWith(enclosure.close, end)) break;
      body += record[end];
      end += 1;
    }
    let next = end + enclosure.close.length;
    if (delimiter && delimiter !== 'WHITESPACE') {
      const found = record.indexOf(delimiter, next);
      next = found === -1 ? record.length + 1 : found + delimiter.length;
    } else next += 1;
    return { value: body, next };
  }
  if (delimiter === null) return { value: record.slice(position).trim(), next: record.length + 1 };
  if (delimiter === 'WHITESPACE') {
    let end = position;
    while (end < record.length && !/\s/.test(record[end])) end += 1;
    return { value: record.slice(position, end), next: end + 1 };
  }
  const found = record.indexOf(delimiter, position);
  if (found === -1) return { value: record.slice(position).trim(), next: record.length + 1 };
  return { value: record.slice(position, found).trim(), next: found + delimiter.length };
}

function matchesWhen(table: TableSpec, record: string): boolean {
  return table.when.every(condition => {
    const found = record.slice(condition.start - 1, condition.end);
    return condition.negated ? found !== condition.value : found === condition.value;
  });
}

function sqlLiteral(field: FieldSpec, column: ColumnMeta, raw: string | null): string | { error: string } {
  if (field.sysdate) return 'SYSDATE';
  if (raw === null) return 'NULL';
  if (NUMERIC_BASE_TYPES.has(column.dataType.baseType)) {
    return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(raw) ? raw : { error: ORACLE_ERRORS.ORA_01722 };
  }
  const quoted = `'${raw.replace(/'/g, "''")}'`;
  if (DATE_BASE_TYPES.has(column.dataType.baseType)) {
    return `TO_DATE(${quoted}, '${(field.dateFormat ?? 'DD-MON-YY').replace(/'/g, "''")}')`;
  }
  return quoted;
}

export class SqlLoader {
  constructor(private readonly db: OracleDatabase, private readonly io: SqlLoaderIo) {}

  run(args: readonly string[]): SqlLoaderOutcome {
    const lines: string[] = [];
    const clock = this.db.instance.hostClock();
    const banner = `SQL*Loader: Release 19.0.0.0.0 - Production on ${hostBannerDate(clock)}`;
    const parsed = parseSqlLoaderArguments(args);
    if (parsed.error) return { lines: [parsed.error], exitCode: EXIT_FAILURE };
    const params = parsed.params;
    if (args.length === 0 || params.get('HELP')?.toUpperCase() === 'TRUE') return { lines: [...SQLLDR_USAGE], exitCode: EXIT_SUCCESS };

    const silent = (params.get('SILENT') ?? '').toUpperCase();
    const silentHeader = silent.includes('HEADER') || silent.includes('ALL');
    if (!silentHeader) lines.push('', banner, '', 'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.', '');

    const userid = params.get('USERID');
    const controlName = params.get('CONTROL');
    if (!userid || !controlName) {
      lines.push('SQL*Loader-100: Syntax error on command-line');
      return { lines, exitCode: EXIT_FAILURE };
    }
    const controlPath = withExtension(controlName, '.ctl');
    const controlText = this.io.read(controlPath);
    if (controlText === null) {
      lines.push('SQL*Loader-500: Unable to open file (' + controlPath + ')', 'SQL*Loader-553: file not found', 'SQL*Loader-509: System error: No such file or directory');
      return { lines, exitCode: EXIT_FATAL };
    }
    let control: ControlFile;
    try {
      control = parseControlFile(controlText);
    } catch (error) {
      if (error instanceof ControlFileError) {
        lines.push(error.message);
        if (error.detail) lines.push(error.detail);
        return { lines, exitCode: EXIT_FAILURE };
      }
      throw error;
    }

    const option = (key: string): string | undefined => params.get(key) ?? control.options.get(key);
    const direct = (option('DIRECT') ?? 'FALSE').toUpperCase() === 'TRUE';
    const maxErrors = Number(option('ERRORS') ?? 50);
    const skip = Number(option('SKIP') ?? 0);
    const loadLimit = option('LOAD') !== undefined ? Number(option('LOAD')) : Infinity;

    const [user, ...rest] = userid.split('@')[0].split('/');
    const password = rest.join('/');
    let session: { sid: number; executor: ReturnType<OracleDatabase['connect']>['executor'] };
    try {
      session = this.db.connect(user, password);
    } catch (error) {
      const message = (error as Error).message;
      lines.push('SQL*Loader-129: ' + message.replace(/^.*?(ORA-\d+)/, '$1'));
      lines.push(message);
      return { lines, exitCode: EXIT_FATAL };
    }

    const infile = control.infiles[0];
    const dataName = params.get('DATA') ?? (infile && infile.name !== '*' ? infile.name : null);
    const inline = !dataName || infile?.name === '*';
    const dataPath = inline ? controlPath : withExtension(dataName!, '.dat');
    const logPath = resolveOutputName(params.get('LOG'), controlPath, '.log');
    const badPath = resolveOutputName(params.get('BAD') ?? infile?.badfile ?? undefined, dataPath, '.bad');
    const discardRequested = params.get('DISCARD') ?? infile?.discardfile ?? undefined;
    const discardPath = discardRequested ? resolveOutputName(discardRequested, dataPath, '.dsc') : null;

    const dataText = inline ? control.inlineData : this.io.read(dataPath);
    const log: string[] = [
      banner, '', 'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.', '',
      `Control File:   ${controlPath}`,
      `Data File:      ${inline ? controlPath : dataPath}`,
      `  Bad File:     ${badPath}`,
      discardPath ? `  Discard File:  ${discardPath}` : '  Discard File:  none specified',
      '', ' (Allow all discards)', '',
      `Number to load: ${Number.isFinite(loadLimit) ? loadLimit : 'ALL'}`,
      `Number to skip: ${skip}`,
      `Errors allowed: ${maxErrors}`,
      `Continuation:    none specified`,
      `Path used:      ${direct ? 'Direct' : 'Conventional'}`,
      '',
    ];

    try {
      if (dataText === null) {
        lines.push(`SQL*Loader-500: Unable to open file (${dataPath})`, 'SQL*Loader-553: file not found', 'SQL*Loader-509: System error: No such file or directory');
        log.push(...lines.slice(-3));
        this.io.write(logPath, log.join('\n'));
        return { lines, exitCode: EXIT_FATAL };
      }
      return this.load(control, session, { defaultSchema: user.toUpperCase(), direct, maxErrors, skip, loadLimit, badPath, discardPath, logPath }, splitRecords(dataText), lines, log, logPath, clock);
    } finally {
      this.db.disconnect(session.sid);
    }
  }

  private load(
    control: ControlFile, session: { executor: ReturnType<OracleDatabase['connect']>['executor'] },
    options: { defaultSchema: string; direct: boolean; maxErrors: number; skip: number; loadLimit: number; badPath: string; discardPath: string | null; logPath: string },
    records: string[], lines: string[], log: string[], logPath: string, clock: ReturnType<OracleDatabase['instance']['hostClock']>,
  ): SqlLoaderOutcome {
    const rejected: RejectedRecord[] = [];
    const discarded: string[] = [];
    const perTable = new Map<TableSpec, { loaded: number; rejected: number; discarded: number; refused: string | null; columns: number }>();
    let exitCode = EXIT_SUCCESS;

    for (const spec of control.tables) {
      const schema = spec.schema ?? options.defaultSchema;
      const stats = { loaded: 0, rejected: 0, discarded: 0, refused: null as string | null, columns: spec.fields.filter(f => !f.filler).length };
      perTable.set(spec, stats);
      const meta = this.db.storage.getTableMeta(schema, spec.name);
      if (!meta) {
        stats.refused = oracleError(ORACLE_ERRORS.ORA_00942);
        continue;
      }
      const method = spec.method ?? control.method;
      const existing = this.db.storage.getRows(schema, spec.name).length;
      if (method === 'INSERT' && existing > 0) {
        stats.refused = `SQL*Loader-601: For INSERT option, table must be empty.  Error on table ${spec.name}`;
        continue;
      }
      if (method === 'TRUNCATE') session.executor.runDirectPath(() => this.db.executeSql(session.executor, `TRUNCATE TABLE "${schema}"."${spec.name}"`));
      if (method === 'REPLACE') session.executor.runDirectPath(() => this.db.executeSql(session.executor, `DELETE FROM "${schema}"."${spec.name}"`));
    }

    let processed = 0;
    let loadedTotal = 0;
    let stopped = false;
    const insertAll = (): void => {
      records.forEach((record, index) => {
        if (stopped || index < options.skip || record.trim() === '') return;
        if (loadedTotal >= options.loadLimit) return;
        const number = index + 1;
        processed += 1;
        let matched = false;
        for (const spec of control.tables) {
          const stats = perTable.get(spec)!;
          if (stats.refused !== null || !matchesWhen(spec, record)) continue;
          matched = true;
          const schema = spec.schema ?? options.defaultSchema;
          const meta = this.db.storage.getTableMeta(schema, spec.name)!;
          const reason = this.insertRecord(session.executor, schema, spec, meta.columns, record);
          if (reason === null) { stats.loaded += 1; loadedTotal += 1; continue; }
          stats.rejected += 1;
          rejected.push({ number, text: record, reason });
          if (rejected.length > options.maxErrors) { stopped = true; return; }
        }
        if (!matched) { discarded.push(record); for (const stats of perTable.values()) stats.discarded += 1; }
      });
    };
    if (options.direct) session.executor.runDirectPath(insertAll); else insertAll();

    const refusal = [...perTable.values()].find(s => s.refused !== null)?.refused ?? null;
    if (refusal !== null) { exitCode = EXIT_FAILURE; }
    else if (stopped) exitCode = EXIT_WARNING;
    else if (rejected.length > 0 || discarded.length > 0) exitCode = EXIT_WARNING;

    for (const [spec, stats] of perTable) {
      const schema = spec.schema ?? options.defaultSchema;
      if (options.direct && stats.refused === null) session.executor.auditDirectPathLoad(schema, spec.name, stats.columns, 0);
      else if (stats.refused !== null && options.direct) session.executor.auditDirectPathLoad(schema, spec.name, 0, 1);
    }
    session.executor.commitOnLogoff();

    if (options.direct) lines.push('Path used:      Direct'); else lines.push('Path used:      Conventional');
    if (refusal !== null) lines.push('', refusal);
    lines.push(options.direct ? `Load completed - logical record count ${processed}.` : `Commit point reached - logical record count ${processed}`);
    lines.push('');
    for (const [spec, stats] of perTable) {
      log.push(`Table ${spec.name}:`, `  ${stats.loaded} Row${stats.loaded === 1 ? '' : 's'} successfully loaded.`,
        `  ${stats.rejected} Row${stats.rejected === 1 ? '' : 's'} not loaded due to data errors.`,
        `  ${stats.discarded} Row${stats.discarded === 1 ? '' : 's'} not loaded because all WHEN clauses were failed.`,
        `  0 Rows not loaded because all fields were null.`, '');
      lines.push(`Table ${spec.name}:`, `  ${stats.loaded} Row${stats.loaded === 1 ? '' : 's'} successfully loaded.`);
      if (stats.rejected > 0) lines.push(`  ${stats.rejected} Row${stats.rejected === 1 ? '' : 's'} not loaded due to data errors.`);
      if (stats.discarded > 0) lines.push(`  ${stats.discarded} Row${stats.discarded === 1 ? '' : 's'} not loaded because all WHEN clauses were failed.`);
      lines.push('');
    }
    for (const entry of rejected) log.push(`Record ${entry.number}: Rejected - ${entry.reason.join('\n')}`, '');
    if (refusal !== null) log.push(refusal, '');
    log.push(`Total logical records read:  ${processed}`, `Total logical records rejected:  ${rejected.length}`, `Total logical records discarded:  ${discarded.length}`, '',
      `Run began on ${hostWallIso(clock)}`, `Run ended on ${hostWallIso(clock)}`);
    if (rejected.length > 0) this.io.write(options.badPath, rejected.map(r => r.text).join('\n') + '\n');
    if (discarded.length > 0 && options.discardPath) this.io.write(options.discardPath, discarded.join('\n') + '\n');
    this.io.write(logPath, log.join('\n'));
    lines.push('Check the log file:', `  ${logPath}`, 'for more information about the load.');
    return { lines, exitCode };
  }

  private insertRecord(
    executor: ReturnType<OracleDatabase['connect']>['executor'], schema: string, spec: TableSpec, columns: ColumnMeta[], record: string,
  ): string[] | null {
    const values = fieldValues(spec, record);
    if (typeof values === 'string') return [`Error on table ${spec.name}`, values];
    const names: string[] = [];
    const literals: string[] = [];
    for (const field of spec.fields) {
      if (field.filler) continue;
      const column = columns.find(c => c.name.toUpperCase() === field.name);
      if (!column) return [`Error on table ${spec.name}, column ${field.name}.`, oracleError(ORACLE_ERRORS.ORA_00904, `"${field.name}"`)];
      const literal = sqlLiteral(field, column, values.get(field.name) ?? null);
      if (typeof literal !== 'string') return [`Error on table ${spec.name}, column ${field.name}.`, literal.error];
      names.push(`"${column.name}"`);
      literals.push(literal);
    }
    try {
      this.db.executeSql(executor, `INSERT INTO "${schema}"."${spec.name}" (${names.join(', ')}) VALUES (${literals.join(', ')})`);
      return null;
    } catch (error) {
      return [`Error on table ${spec.name}`, (error as Error).message.split('\n')[0]];
    }
  }
}
