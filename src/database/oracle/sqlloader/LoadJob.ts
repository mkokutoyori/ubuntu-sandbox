import { ORACLE_ERRORS, SQLLDR_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import type { DescribedColumn } from '../commands/RelationColumns';
import type { DirectPathOpening } from './DirectPathLoad';
import type { ControlFile, FieldSpec, InfileSpec, TableSpec } from './ControlFile';
import { InsertStatement } from './InsertStatement';
import { countLines, indexLines, resumptionLines, rowsLoaded, suspensionLines, totalLine, type DataFile, type TableCounts } from './LoadLog';
import type { LoaderParameters } from './LoaderParameters';
import type { ClientFiles } from '../commands/ClientFiles';
import type { LoadServer } from './LoadServer';
import { DEFAULT_CHARACTER_LENGTH, FieldRejection, isSelected, positionedLength, readFields, splitRecords } from './RecordReader';

export interface LoadReport {
  readonly screen: string[];
  readonly log: string[];
  readonly exitCode: number;
  readonly finished: boolean;
}

interface TargetTable {
  readonly spec: TableSpec;
  readonly insert: InsertStatement;
  readonly owner: string;
  readonly columns: ReadonlyMap<string, DescribedColumn>;
  readonly counts: TableCounts;
  readonly dates: Set<string>;
  dateLookups: number;
  nextSequence: number;
  opening: DirectPathOpening | null;
}

interface PendingRow {
  readonly target: TargetTable;
  readonly record: number;
  readonly text: string;
  readonly values: Map<string, string | null>;
}

interface OpenDataFile {
  readonly file: DataFile;
  readonly records: readonly string[];
  readonly rejected: string[];
  readonly discarded: string[];
  position: number;
}

const EXIT_SUCCESS = 0;
const EXIT_FAILURE = 1;
const EXIT_WARNING = 2;
const GENERATED_NUMBER_BYTES = 23;
const DEFAULT_CONVENTIONAL_ROWS = 250;
const ROW_INDEPENDENT_ERRORS: ReadonlySet<number> = new Set([904, 942, 1031, 1502]);
const SPACE_ERRORS: ReadonlySet<number> = new Set([1536, 1653, 1654, 1950]);
const COLUMNLESS_ERRORS: ReadonlySet<number> = new Set([1, 2290, 2291]);
const NAMED_COLUMN = /"([^"]+)"(?= \(actual|\)$)/;
const DATA_FILE_MODE_UMASK = 0o022;

export class LoadAborted extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

export function unopenableFile(path: string, files: ClientFiles): string[] {
  const present = files.exists(path);
  return [
    oracleError(SQLLDR_ERRORS.CANNOT_OPEN, path), present ? SQLLDR_ERRORS.PRIVILEGE : SQLLDR_ERRORS.NOT_FOUND,
    oracleError(SQLLDR_ERRORS.SYSTEM_ERROR, present ? 'Permission denied' : 'No such file or directory'),
  ];
}

export function withExtension(path: string, extension: string): string {
  return /\.[^/]*$/.test(path) ? path : `${path}.${extension}`;
}

export function replacedExtension(path: string, extension: string): string {
  return `${path.replace(/\.[^./]*$/, '')}.${extension}`;
}

export function dataFilesOf(control: ControlFile, controlPath: string, parameters: LoaderParameters): DataFile[] {
  const unnamed: InfileSpec = { name: replacedExtension(controlPath, 'dat'), badfile: null, discardfile: null, discardMax: null };
  return (control.infiles.length === 0 ? [unnamed] : control.infiles).map((infile, position) => {
    const typed = (keyword: string): string | null => (position === 0 ? parameters.text(keyword) : null);
    const source = typed('DATA') ?? infile.name;
    const name = source === '*' ? controlPath : withExtension(source, 'dat');
    const typedMaximum = typed('DISCARDMAX');
    const discardMax = typedMaximum === null ? infile.discardMax : Number(typedMaximum);
    const discard = typed('DISCARD') ?? infile.discardfile ?? (discardMax === null ? null : replacedExtension(name, 'dsc'));
    return {
      name, bad: withExtension(typed('BAD') ?? infile.badfile ?? replacedExtension(name, 'bad'), 'bad'),
      discard: discard === null ? null : withExtension(discard, 'dsc'), discardMax,
    };
  });
}

function bindBytes(control: ControlFile, rows: number): number {
  const widths = control.tables.flatMap(table => table.fields.map(field => fieldWidth(field, rows === 1)));
  return rows * widths.reduce((total, width) => total + width, 0);
}

function fieldWidth(field: FieldSpec, single: boolean): number {
  if (field.source === 'CONSTANT') return field.constant.length + 1;
  if (field.source === 'RECNUM' || field.source === 'SEQUENCE') return GENERATED_NUMBER_BYTES;
  if (field.source !== 'DATA' || field.filler === 'FILLER') return 0;
  const length = positionedLength(field) ?? DEFAULT_CHARACTER_LENGTH;
  return (single ? length : length + (length % 2)) + 2;
}

export class LoadJob {
  private readonly screen: string[] = [];
  private readonly log: string[] = [];
  private readonly direct: boolean;
  private readonly quiet: boolean;
  private readonly arrayRows: number;
  private targets: TargetTable[] = [];
  private read = 0;
  private skipped = 0;
  private rejections = 0;
  private discards = 0;
  private arraysLoaded = 0;
  private aborted = false;
  private discontinued = false;
  private finished = false;

  constructor(
    private readonly control: ControlFile,
    private readonly parameters: LoaderParameters,
    private readonly files: ClientFiles,
    private readonly server: LoadServer,
    private readonly dataFiles: readonly DataFile[],
    private readonly controlPath: string,
    private readonly logPath: string,
  ) {
    this.direct = parameters.flag('DIRECT');
    this.quiet = parameters.silences('FEEDBACK');
    this.arrayRows = this.direct ? parameters.number('ROWS') ?? Infinity : this.boundRows(parameters.number('ROWS') ?? DEFAULT_CONVENTIONAL_ROWS);
  }

  run(): LoadReport {
    if (!this.quiet) this.screen.push(`Path used:      ${this.direct ? 'Direct' : 'Conventional'}`);
    try {
      this.targets = this.control.tables.map(table => this.target(table));
      this.requireData();
      for (const target of this.targets) this.prepare(target);
      if (this.direct) this.openDirectPath();
    } catch (error) {
      if (!(error instanceof LoadAborted)) throw error;
      this.fail(error.lines);
      if (error.lines.length > 1) this.log.push('');
      return this.report(EXIT_FAILURE);
    }
    const complete = this.load();
    this.finish();
    if (this.discontinued) return this.report(EXIT_WARNING);
    if (!complete) return this.report(this.direct && !this.aborted ? EXIT_WARNING : EXIT_FAILURE);
    return this.report(this.rejections > 0 || this.discards > 0 ? EXIT_WARNING : EXIT_SUCCESS);
  }

  private report(exitCode: number): LoadReport {
    return { screen: this.screen, log: this.log, exitCode, finished: this.finished };
  }

  private fail(lines: readonly string[]): void {
    this.screen.push(...lines);
    this.log.push(...lines);
  }

  private discontinue(message: string): void {
    this.discontinued = true;
    this.log.push(...message.split('\n'), '', SQLLDR_ERRORS.DISCONTINUED, '');
    this.screen.push(SQLLDR_ERRORS.DISCONTINUED);
  }

  private boundRows(requested: number): number {
    const width = Math.max(1, bindBytes(this.control, 2) / 2);
    const allowed = Math.max(1, Math.min(requested, Math.floor(this.parameters.number('BINDSIZE')! / width)));
    if (allowed < requested) this.log.push(`value used for ROWS parameter changed from ${requested} to ${allowed}`, '');
    return allowed;
  }

  private target(spec: TableSpec): TargetTable {
    const columns = this.server.describe(spec.label);
    if (columns === null) throw new LoadAborted([oracleError(SQLLDR_ERRORS.DESCRIBE, spec.label), oracleError(ORACLE_ERRORS.ORA_04043, spec.label)]);
    const byName = new Map(columns.map(column => [column.name, column]));
    const insert = new InsertStatement(spec);
    const unknown = insert.loadedFields().find(field => !byName.has(field.name));
    if (unknown !== undefined) throw new LoadAborted([oracleError(SQLLDR_ERRORS.NO_COLUMN, unknown.name, spec.label)]);
    return {
      spec, insert, owner: spec.schema ?? this.server.schema, columns: byName, counts: { loaded: 0, rejected: 0, unselected: 0, allNull: 0 },
      dates: new Set(), dateLookups: 0, nextSequence: 0, opening: null,
    };
  }

  private requireData(): void {
    const generated = this.control.tables.every(table => table.fields.every(field => field.source !== 'DATA'));
    if (generated && this.parameters.number('LOAD') === null) throw new LoadAborted([SQLLDR_ERRORS.ALL_GENERATED]);
  }

  private prepare(target: TargetTable): void {
    const { spec } = target;
    if (spec.method === 'INSERT' && this.server.query(`SELECT  /*+NESTED_TABLE_SET_REFS+*/ /*+ NOPARALLEL(${spec.label}) */ 'X' FROM ${spec.label}`).rows.length > 0) {
      throw new LoadAborted([oracleError(SQLLDR_ERRORS.TABLE_NOT_EMPTY, spec.label)]);
    }
    if (spec.method === 'TRUNCATE' || spec.method === 'REPLACE') {
      const emptying = spec.method === 'TRUNCATE' ? `TRUNCATE TABLE ${spec.label}` : `DELETE /*+NESTED_TABLE_SET_REFS+*/ FROM ${spec.label}`;
      this.serverCall(emptying, message => [oracleError(SQLLDR_ERRORS.DELETE_FAILED, spec.label), ...message.split('\n')]);
      this.server.query('COMMIT');
    }
    const sequence = spec.fields.find(field => field.sequence !== null);
    if (sequence?.sequence) {
      const { start, increment } = sequence.sequence;
      const measured = start === 'MAX' ? `NVL(MAX(${sequence.name}),0)` : 'COUNT(*)';
      target.nextSequence = typeof start === 'number' ? start : Number(this.server.query(`SELECT /*+NESTED_TABLE_GET_REFS+*/ ${measured} FROM ${spec.label}`).rows[0][0]) + increment;
    }
  }

  private serverCall(sql: string, describe: (message: string) => string[]): void {
    try {
      this.server.query(sql);
    } catch (error) {
      throw new LoadAborted(describe((error as Error).message));
    }
  }

  private openDirectPath(): void {
    for (const target of this.targets) {
      try {
        target.opening = this.server.directPath({ phase: 'open', owner: target.owner, table: target.spec.name }).opening ?? null;
      } catch (error) {
        const { message } = error as Error;
        const parsing = SPACE_ERRORS.has(oracleErrorCode(message)) ? [] : [oracleError(ORACLE_ERRORS.ORA_02373, target.spec.label)];
        throw new LoadAborted([SQLLDR_ERRORS.DIRECT_LOAD, ...parsing, ...message.split('\n')]);
      }
      if (target.opening !== null) this.log.push(...suspensionLines(target.spec, target.opening, target.owner));
    }
  }

  private load(): boolean {
    let complete = true;
    const blocked = this.targets.find(target => target.opening?.unusableIndex);
    for (const file of this.dataFiles) {
      const source = this.open(file);
      if (source === null) {
        this.aborted = true;
        return false;
      }
      if (blocked !== undefined) {
        this.fail([oracleError(ORACLE_ERRORS.ORA_26026, blocked.owner, blocked.opening!.unusableIndex!)]);
        this.log.push('');
        this.fail([SQLLDR_ERRORS.ABORTED]);
        this.read = source.records.length;
        return false;
      }
      complete = this.loadFile(source);
      this.keep(file.bad, source.rejected);
      if (file.discard !== null) this.keep(file.discard, source.discarded);
      if (!complete || this.limitReached()) break;
    }
    return complete;
  }

  private limitReached(): boolean {
    return this.rejections > this.parameters.number('ERRORS')! || this.read >= (this.parameters.number('LOAD') ?? Infinity);
  }

  private open(file: DataFile): OpenDataFile | null {
    const inline = file.name === this.controlPath;
    const content = inline ? this.control.inlineData ?? '' : this.files.read(file.name);
    if (content === null) {
      this.fail([...unopenableFile(file.name, this.files), SQLLDR_ERRORS.ABORTED]);
      return null;
    }
    const records = splitRecords(content);
    const position = Math.min(records.length, this.parameters.number('SKIP')! - this.skipped);
    this.skipped += position;
    return { file, records, rejected: [], discarded: [], position };
  }

  private keep(path: string, records: readonly string[]): void {
    if (records.length === 0) return;
    if (!this.files.write(path, records.map(record => `${record}\n`).join(''), DATA_FILE_MODE_UMASK)) this.fail(unopenableFile(path, this.files));
  }

  private loadFile(source: OpenDataFile): boolean {
    let discardLimited = false;
    while (source.position < source.records.length && !this.limitReached() && !discardLimited) {
      const rows: PendingRow[] = [];
      let taken = 0;
      while (taken < this.arrayRows && source.position < source.records.length && !this.limitReached() && !discardLimited) {
        rows.push(...this.scan(source, source.records[source.position]));
        source.position += 1;
        taken += 1;
        discardLimited = source.file.discardMax !== null && source.discarded.length > source.file.discardMax;
      }
      const fatal = this.insertArray(source, rows);
      if (this.discontinued) return false;
      if (fatal !== null) {
        this.fail([...fatal, SQLLDR_ERRORS.ABORTED]);
        this.aborted = true;
        return false;
      }
      this.server.query('COMMIT');
      if (rows.length > 0) this.arraysLoaded += 1;
      if (discardLimited) this.log.push(`Discard limit reached - processing terminated on data file ${source.file.name}.`, '');
      if (!this.quiet && !this.direct) this.screen.push(`Commit point reached - logical record count ${this.read}`);
      if (!this.quiet && this.direct && taken === this.arrayRows && !this.limitReached()) this.screen.push(`Save data point reached - logical record count ${this.read}.`);
    }
    return true;
  }

  private scan(source: OpenDataFile, text: string): PendingRow[] {
    this.read += 1;
    const record = this.read;
    const rows: PendingRow[] = [];
    let cursor = 0;
    let discardReason = 'failed all WHEN clauses';
    for (const target of this.targets) {
      if (!isSelected(target.spec, text, cursor)) {
        target.counts.unselected += 1;
        continue;
      }
      try {
        const fields = readFields(target.spec, text, cursor);
        cursor = fields.cursor;
        if (fields.allNull) {
          target.counts.allNull += 1;
          discardReason = 'all columns null';
          continue;
        }
        rows.push({ target, record, text, values: new Map(fields.values) });
      } catch (error) {
        if (!(error instanceof FieldRejection)) throw error;
        for (const each of this.targets) each.counts.rejected += 1;
        this.reject(source, text);
        this.reportRejection(record, `Error on table ${target.spec.label}, column ${error.column}.`, [error.reason]);
        return [];
      }
    }
    if (rows.length === 0) {
      this.discards += 1;
      source.discarded.push(text);
      if (!this.parameters.silences('DISCARDS')) this.log.push(`Record ${record}: Discarded - ${discardReason}.`);
    }
    return rows;
  }

  private reject(source: OpenDataFile, text: string): void {
    this.rejections += 1;
    source.rejected.push(text);
  }

  private reportRejection(record: number, where: string, message: readonly string[]): void {
    if (!this.parameters.silences('ERRORS')) this.log.push(`Record ${record}: Rejected - ${where}`, ...message);
  }

  private insertArray(source: OpenDataFile, rows: readonly PendingRow[]): string[] | null {
    const refused = new Set<number>();
    for (const target of this.targets) {
      for (const row of rows.filter(candidate => candidate.target === target)) {
        if (this.rejections > this.parameters.number('ERRORS')!) return null;
        this.generate(row);
        try {
          this.server.query(target.insert.bound(row.values), this.direct ? target.insert.directCursorText(this.server.schema) : target.insert.cursorText);
          target.counts.loaded += 1;
          this.noteDates(row, null);
        } catch (error) {
          const message = (error as Error).message;
          const code = oracleErrorCode(message);
          if (SPACE_ERRORS.has(code)) {
            this.discontinue(message);
            return [];
          }
          if (ROW_INDEPENDENT_ERRORS.has(code)) return [oracleError(SQLLDR_ERRORS.INSERT_FAILED, target.spec.label), ...message.split('\n')];
          target.counts.rejected += 1;
          if (refused.has(row.record)) continue;
          refused.add(row.record);
          this.reject(source, row.text);
          this.reportServerRefusal(row, code, message);
        }
      }
    }
    return null;
  }

  private generate(row: PendingRow): void {
    for (const field of row.target.spec.fields) {
      if (field.source === 'CONSTANT') row.values.set(field.name, field.constant);
      if (field.source === 'RECNUM') row.values.set(field.name, String(row.record + this.skipped));
      if (field.sequence !== null) {
        row.values.set(field.name, String(row.target.nextSequence));
        row.target.nextSequence += field.sequence.increment;
      }
    }
  }

  private noteDates(row: PendingRow, culprit: string | null): void {
    for (const field of row.target.insert.loadedFields()) {
      if (field.name === culprit) return;
      const value = row.values.get(field.name);
      if (field.source !== 'DATA' || !field.datatype.startsWith('DATE') || value === null || value === undefined) continue;
      row.target.dates.add(`${field.name} ${value}`);
      row.target.dateLookups += 1;
    }
  }

  private reportServerRefusal(row: PendingRow, code: number, message: string): void {
    const column = this.culprit(row, code, message);
    this.noteDates(row, column);
    const { label } = row.target.spec;
    const where = column === null ? `Error on table ${label}.` : `Error on table ${label}, column ${column}.`;
    const [text, keepsBlank] = this.direct ? this.directMessage(row, code, message, column) : [message, true];
    this.reportRejection(row.record, where, [...text.split('\n'), ...(keepsBlank ? [''] : [])]);
  }

  private directMessage(row: PendingRow, code: number, message: string, column: string | null): [string, boolean] {
    if (code === 1400) return [message.replace(/\("[^)]*\)/, `(${column})`), false];
    if (code === 12899) return [message.replace(/"[^(]*" \(/, `${column} (`), true];
    const field = row.target.spec.fields.find(candidate => candidate.name === column);
    return [field?.datatype === 'DATETIME' ? ORACLE_ERRORS.ORA_26041 : message, true];
  }

  private culprit(row: PendingRow, code: number, message: string): string | null {
    if (COLUMNLESS_ERRORS.has(code)) return null;
    const named = NAMED_COLUMN.exec(message);
    if (named !== null) return named[1];
    const { insert, columns } = row.target;
    for (const field of insert.loadedFields()) {
      try {
        this.server.query(insert.conversionOf(field, columns.get(field.name)!, row.values));
      } catch (error) {
        if (oracleErrorCode((error as Error).message) === code) return field.name;
      }
    }
    return null;
  }

  private finish(): void {
    this.finished = true;
    if (this.direct) this.closeDirectPath();
    if (this.rejections > this.parameters.number('ERRORS')!) this.log.push('', 'MAXIMUM ERROR COUNT EXCEEDED - Above statistics reflect partial run.');
    this.targets.forEach(target => this.log.push(...countLines(target.spec, target.counts)));
    if (this.direct) this.log.push(...this.dateCacheLines());
    this.log.push(...this.bufferLines(), `Read   buffer bytes:${String(this.parameters.number('READSIZE')).padStart(8)}`, '');
    this.log.push(totalLine('skipped', this.skipped), ...(this.discontinued ? [] : [totalLine('read', this.read)]), totalLine('rejected', this.rejections), totalLine('discarded', this.discards));
    if (this.direct) {
      this.log.push(`Total stream buffers loaded by SQL*Loader main thread:${String(this.arraysLoaded).padStart(9)}`, `Total stream buffers loaded by SQL*Loader load thread:${'0'.padStart(9)}`);
    }
    if (this.quiet) {
      this.screen.push('', ...this.targets.map(target => rowsLoaded(target.counts.loaded)));
      return;
    }
    if (this.direct) this.screen.push('', `Load completed - logical record count ${this.read}.`);
    this.screen.push('', ...this.targets.flatMap(target => [`Table ${target.spec.label}:`, rowsLoaded(target.counts.loaded), '']));
    this.screen.push('Check the log file:', `  ${this.logPath}`, 'for more information about the load.');
  }

  private closeDirectPath(): void {
    if (this.rejections > this.parameters.number('ERRORS')!) this.log.push(`Specify SKIP=${this.skipped + this.targets[0].counts.loaded} when continuing the load.`);
    for (const target of this.targets) {
      const { spec, owner, opening } = target;
      const closing = this.server.directPath({ phase: 'close', owner, table: spec.name, columnsLoaded: target.insert.loadedFields().length }).closing;
      if (closing !== undefined) this.log.push(...indexLines(spec, closing, owner));
      if (opening !== null) this.log.push(...resumptionLines(spec, opening, owner));
    }
  }

  private dateCacheLines(): string[] {
    const lookups = this.targets.reduce((total, target) => total + target.dateLookups, 0);
    if (!this.targets.some(target => target.insert.loadedFields().some(field => field.datatype.startsWith('DATE')))) return [];
    const entries = this.targets.reduce((total, target) => total + target.dates.size, 0);
    return [
      '  Date cache:', `   Max Size:${String(this.parameters.number('DATE_CACHE')).padStart(10)}`, `   Entries :${String(entries).padStart(10)}`,
      `   Hits    :${String(lookups - entries).padStart(10)}`, `   Misses  :${'0'.padStart(10)}`, '',
    ];
  }

  private bufferLines(): string[] {
    if (!this.direct) return ['', `Space allocated for bind array:${String(bindBytes(this.control, this.arrayRows)).padStart(23)} bytes(${this.arrayRows} rows)`];
    const columnRows = Math.min(this.arrayRows, this.parameters.number('COLUMNARRAYROWS')!);
    return ['Bind array size not used in direct path.', `Column array  rows :${String(columnRows).padStart(8)}`, `Stream buffer bytes:${String(this.parameters.number('STREAMSIZE')).padStart(8)}`];
  }
}
