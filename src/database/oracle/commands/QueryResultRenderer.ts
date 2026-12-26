import type { PagePosition } from './ReportPosition';
import { getSqlPlusColumnWidthMode } from '@/store/sqlPlusColumnWidthMode';
import { asTypeInstance } from '../functions/TypeInstance';
import { formatNumberModel } from '../functions/numberFormatModel';
import { binaryFloatingDisplay, binaryFloatingTypeOf, type BinaryFloatingType } from '../functions/binaryFloating';
import type { ResultSet } from '../../engine/executor/ResultSet';
import type { TimeZone } from '@/network/core/time/TimeZone';
import { coerceDateValue } from '../functions/dateSupport';
import { dateColumnWidth, withFractionDigits, renderDateFormat } from '../functions/dateFormatModel';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';
import { formatInterval, intervalPrecisionOf, parseIntervalText, type IntervalPrecision } from '../functions/intervalValue';
import { alphanumericFormatWidth, findColumnFormat } from './ColumnCommand';
import { FUNCTION_ORDER, type BreakSpec, type ComputeFunction, type ComputeSpec } from './ReportSpecs';
import { renderReportTitle, renderTitle, type SqlPlusTitle, type TitleContext, type TitlePosition } from './SqlPlusTitle';
import type { SqlPlusDefineValue } from './SqlPlusDefine';
import { csvHeading, csvText, type CsvMarkup } from './SqlPlusMarkup';

export interface DataColumn {
  readonly name: string;
  readonly typeName: string;
  readonly width: number | null;
  readonly numeric: boolean;
  readonly texts: readonly string[];
}

const FULL_NUMBER_WIDTH = 40;
const DATE_SAMPLE = new Date(Date.UTC(2024, 8, 25, 15, 4, 5));

export interface ColumnFormat {
  name: string;
  format?: string;
  heading?: string;
  width?: number;
  noprint?: boolean;
  justify?: 'LEFT' | 'CENTER' | 'RIGHT';
  newValue?: string;
  typedName?: string;
  nullText?: string;
  wrap?: 'WRAPPED' | 'WORD_WRAPPED' | 'TRUNCATED';
  off?: boolean;
  newValueText?: string;
  oldValue?: string;
  oldValueText?: string;
  alias?: string;
  entmap?: boolean;
  foldBefore?: boolean;
  foldAfter?: boolean;
}

export interface PageTitles {
  readonly top: SqlPlusTitle;
  readonly bottom: SqlPlusTitle;
  readonly header: SqlPlusTitle;
  readonly footer: SqlPlusTitle;
  readonly statement: string;
  readonly date: string;
  readonly pageLabel: string;
  readonly headsep: string;
  readonly sqlCode: number;
  readonly user: string;
  readonly release: string;
  variable(name: string): SqlPlusDefineValue | undefined;
}

export interface RenderSettings {
  bytesPerCharacter?: number;
  typeAttributes?: (typeName: string) => string | undefined;
  heading: boolean;
  pagesize: number;
  linesize: number;
  colsep: string;
  underline: string;
  recsep: 'WRAP' | 'EACH' | 'OFF';
  recsepchar: string;
  newpage: number | 'NONE';
  breaks: readonly BreakSpec[];
  computes: readonly ComputeSpec[];
  numWidth?: number;
  numFormat?: string;
  longLength?: number;
  longChunkSize?: number;
  nullDisplay: string;
  wrap: boolean;
  /** NLS_DATE_FORMAT — applied to DATE columns with no explicit TO_CHAR/COLUMN format. */
  dateFormat: string;
  timestampFormat?: string;
  timestampTzFormat?: string;
  decimalCharacter?: string;
  dateLanguage?: string;
  serverZone?: TimeZone;
  titles?: PageTitles;
}

interface RenderColumn {
  name: string;
  header: string[];
  width: number;
  numeric: boolean;
  characterFormatOnNumber?: boolean;
  sourceIndex: number;
  format?: string;
  isDate: boolean;
  timestamp?: TimestampDisplay;
  interval?: IntervalPrecision;
  floating?: BinaryFloatingType;
  isLong?: boolean;
  justify?: 'LEFT' | 'CENTER' | 'RIGHT';
  nullText?: string;
  wrap?: 'WRAPPED' | 'WORD_WRAPPED' | 'TRUNCATED';
  foldBefore?: boolean;
  foldAfter?: boolean;
}

interface TimestampDisplay { precision: number; zone: boolean }

function wordWrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let rest = paragraph.trim();
    while (rest !== '') {
      const breakAt = rest.length <= width ? rest.length : rest.slice(0, width + 1).search(/\s+\S*$/);
      const taken = breakAt > 0 ? breakAt : width;
      lines.push(rest.slice(0, taken));
      rest = rest.slice(taken).trimStart();
    }
  }
  return lines.length === 0 ? [''] : lines;
}

const chunksOf = (line: string, width: number): string[] =>
  (line.length <= width ? [line] : Array.from({ length: Math.ceil(line.length / width) }, (_, i) => line.slice(i * width, (i + 1) * width)));

type BodyEntry =
  | { readonly kind: 'row'; readonly row: number; readonly lines: readonly string[]; readonly atPageTop: readonly string[] }
  | { readonly kind: 'line'; readonly text: string }
  | { readonly kind: 'skip' }
  | { readonly kind: 'page' };

const MINIMUM_LINES_FOR_HEADINGS = 2;

const FORM_FEED = '\f';

const DATETIME_DISPLAY_WIDTH = 75;

const BLOB_DISPLAY_WIDTH = 160;
const BOOLEAN_DISPLAY_WIDTH = 11;

const NUMBER_DISPLAY_WIDTH = 10;

export class QueryResultRenderer {
  constructor(
    private readonly settings: RenderSettings,
    private readonly columnFormats: ReadonlyMap<string, ColumnFormat>,
  ) {}

  private readonly absentCells = new WeakSet<string[]>();
  private lastPosition: PagePosition = { line: 0, page: 0 };

  get reached(): PagePosition {
    return this.lastPosition;
  }

  render(result: ResultSet): string[] {
    const plan = this.planColumns(result);
    if (plan.length === 0) return this.renderWithoutPrintedColumns(result);

    const cells = result.rows.map(row => plan.map(col => this.renderCell(row[col.sourceIndex], col)));
    const body = this.bodyEntries(result, plan, cells);
    if (this.settings.pagesize === 0) return body.flatMap(entry => (entry.kind === 'row' ? entry.lines : entry.kind === 'line' ? [entry.text] : entry.kind === 'skip' ? [''] : []));
    return this.paginate(body, this.headerLines(plan), result);
  }

  renderCsv(result: ResultSet, markup: CsvMarkup, heading: boolean): string[] {
    const columns = result.columns.map((column, index) => {
      const name = column.alias || column.name;
      const stored = this.columnFormats.get(name.toUpperCase());
      const format = stored?.off === true ? undefined : stored;
      return { index, format, heading: format?.noprint === true ? '' : this.headingLines(format?.heading ?? name)[0], display: this.valueDisplay(result, index, format) };
    });
    const cell = (value: unknown, { format, display }: (typeof columns)[number]): string => {
      const text = display.render(value);
      if (value === null || value === undefined) return text === '' ? '' : csvText(text, markup);
      return display.numeric && format?.format === undefined && (this.settings.numFormat ?? '') === '' ? text : csvText(text, markup);
    };
    const rows = result.rows.flatMap(row => columns.map(column => cell(row[column.index], column)).join(markup.delimiter).split('\n'));
    return heading ? ['', columns.map(column => csvHeading(column.heading, markup)).join(markup.delimiter), ...rows] : rows;
  }

  private valueDisplay(result: ResultSet, index: number, format?: ColumnFormat): { numeric: boolean; render: (value: unknown) => string } {
    const { dataType } = result.columns[index];
    const numeric = this.isNumericColumn(result, index);
    const isDate = dataType?.baseType === 'DATE';
    const timestamp = this.timestampDisplay(dataType);
    const interval = intervalPrecisionOf(dataType?.name ?? '') ?? undefined;
    const floating = binaryFloatingTypeOf(dataType) ?? undefined;
    const model = format?.format ?? (numeric ? this.settings.numFormat : undefined);
    return { numeric, render: value => {
      const text = this.renderValue(value, model, numeric, isDate, timestamp, dataType?.baseType === 'CLOB', format?.nullText, interval, floating);
      return numeric ? text.trim() : text;
    } };
  }

  private renderWithoutPrintedColumns(result: ResultSet): string[] {
    const rows = result.rows.map(() => '');
    if (this.settings.pagesize === 0 || rows.length === 0) return rows;
    return ['', ...(this.settings.heading ? [''] : []), ...rows];
  }

  dataColumns(result: ResultSet): DataColumn[] {
    return result.columns.map((column, index): DataColumn => {
      const { dataType } = column;
      const { numeric, render } = this.valueDisplay(result, index);
      return {
        name: column.alias || column.name,
        typeName: (dataType?.name ?? '').toUpperCase(),
        width: dataType?.baseType === 'DATE' ? this.dateDisplayWidth() : this.declaredWidth(dataType) ?? null,
        numeric,
        texts: result.rows.map(row => render(row[index])),
      };
    });
  }

  private timestampDisplay(dataType: ResultSet['columns'][number]['dataType'] | undefined): TimestampDisplay | undefined {
    return dataType?.baseType === 'TIMESTAMP' ? { precision: dataType.precision ?? 6, zone: dataType.name === 'TIMESTAMP WITH TIME ZONE' } : undefined;
  }

  private dateDisplayWidth(): number {
    return dateColumnWidth(DATE_SAMPLE, this.settings.dateFormat, this.settings.dateLanguage, this.settings.bytesPerCharacter ?? 1);
  }

  private declaredWidth(dataType: ResultSet['columns'][number]['dataType'] | undefined): number | undefined {
    if (dataType?.displayWidth !== undefined) return dataType.displayWidth;
    if (dataType?.precision === undefined) return undefined;
    if (dataType.baseType === 'VARCHAR' || dataType.baseType === 'CHAR') return dataType.precision;
    return dataType.baseType === 'RAW' ? 2 * dataType.precision : undefined;
  }

  private attributesOf(result: ResultSet, column: number): string | undefined {
    const instance = result.rows.map(row => asTypeInstance(row[column])).find(held => held !== null) ?? null;
    const typeName = instance === null ? result.columns[column].dataType?.name : `${instance.owner}.${instance.typeName}`;
    return typeName === undefined ? undefined : this.settings.typeAttributes?.(typeName);
  }

  numberText(value: number, model?: string): string {
    const width = this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH;
    const chosen = model ?? this.settings.numFormat;
    if (chosen !== undefined) return this.formatWithModel(value, chosen) ?? '#'.repeat(width);
    return padToWidth(this.renderValue(value, undefined, true, false), width, 'right');
  }

  defineValueAt(result: ResultSet, column: number, row: number): SqlPlusDefineValue {
    const value = result.rows[row]?.[column];
    if (value === null || value === undefined) return { text: '' };
    if (typeof value === 'number') return { text: this.numberText(value), number: value };
    return { text: this.renderValue(value, undefined, false, result.columns[column]?.dataType?.baseType === 'DATE') };
  }

  private pageVariable(name: string, result: ResultSet, newRow: number, oldRow: number): SqlPlusDefineValue | undefined {
    for (const [columnName, fmt] of this.columnFormats) {
      const row = fmt.newValue === name ? newRow : fmt.oldValue === name ? oldRow : -1;
      if (row < 0) continue;
      const column = result.columns.findIndex(col => (col.alias || col.name).toUpperCase() === columnName.toUpperCase());
      if (column >= 0) return this.defineValueAt(result, column, row);
    }
    return undefined;
  }

  private titleContext(titles: PageTitles, page: number, firstLine: number, result: ResultSet, newRow: number, oldRow: number): TitleContext {
    return {
      linesize: this.settings.linesize,
      page,
      firstLine,
      headsep: titles.headsep,
      statement: titles.statement,
      date: titles.date,
      pageLabel: titles.pageLabel,
      sqlCode: titles.sqlCode,
      user: titles.user,
      release: titles.release,
      variable: name => this.pageVariable(name, result, newRow, oldRow) ?? titles.variable(name),
      number: (value, model) => this.numberText(value, model),
    };
  }

  private pageTitle(position: TitlePosition, page: number, firstLine: number, result: ResultSet, newRow: number, oldRow: number): string[] {
    const titles = this.settings.titles;
    if (titles === undefined) return [];
    return renderTitle(position === 'top' ? titles.top : titles.bottom, position, this.titleContext(titles, page, firstLine, result, newRow, oldRow));
  }

  private reportTitle(which: 'header' | 'footer', page: number, firstLine: number, result: ResultSet, row: number, oldRow: number): { lines: string[]; page: boolean } {
    const titles = this.settings.titles;
    if (titles === undefined) return { lines: [], page: false };
    const title = which === 'header' ? titles.header : titles.footer;
    return { lines: renderReportTitle(title, this.titleContext(titles, page, firstLine, result, row, oldRow)), page: title.page };
  }

  private paginate(body: readonly BodyEntry[], header: readonly string[], result: ResultSet): string[] {
    const { pagesize, newpage } = this.settings;
    const blankLines = newpage === 'NONE' ? 0 : newpage;
    const headings = this.settings.heading && pagesize - blankLines >= MINIMUM_LINES_FOR_HEADINGS ? header : [];
    const topCount = this.pageTitle('top', 1, 1, result, 0, -1).length;
    const bottomTitle = this.settings.titles?.bottom;
    const bottomPrinted = this.pageTitle('bottom', 1, 1, result, 0, -1).length > 0;
    const bottomCount = bottomTitle?.source === null ? 0 : this.pageTitle('bottom', 1, 1, result, 0, -1).length;
    const pageRoom = Math.max(1, pagesize - blankLines - topCount - bottomCount);
    const capacity = Math.max(1, pageRoom - headings.length);
    const nextRow: number[] = new Array(body.length + 1).fill(-1);
    for (let index = body.length - 1; index >= 0; index--) {
      const entry = body[index];
      nextRow[index] = entry.kind === 'row' ? entry.row : nextRow[index + 1];
    }
    const output: string[] = [];
    let formFeedPending = false;
    let used = 0;
    let room = capacity;
    let printedOnPage = false;
    let trailingRoom: boolean | undefined;
    let page = 0;
    let lastRow = -1;
    let position = 0;
    const emit = (text: string): void => {
      output.push(formFeedPending ? FORM_FEED + text : text);
      formFeedPending = false;
    };
    const openPage = (withHeadings = true, leading: readonly string[] = []): void => {
      for (let line = 0; line < blankLines; line++) output.push('');
      formFeedPending = newpage === 0;
      page++;
      const first = nextRow[position] >= 0 ? nextRow[position] : lastRow;
      this.pageTitle('top', page, 1, result, first, first - 1).forEach(emit);
      leading.forEach(emit);
      if (withHeadings) headings.forEach(emit);
      room = withHeadings ? capacity : pageRoom;
      used = leading.length;
      printedOnPage = leading.length > 0;
    };
    const closePage = (): void => {
      if (!bottomPrinted) return;
      while (used < room) { emit(''); used++; }
      const following = nextRow[position] >= 0 ? nextRow[position] : lastRow;
      this.pageTitle('bottom', page, pagesize - blankLines - bottomCount + 1, result, following, lastRow).forEach(emit);
    };
    const place = (text: string, printed = true): void => {
      if (used >= room && printedOnPage) { closePage(); openPage(); }
      emit(text);
      used++;
      printedOnPage ||= printed;
    };
    const lastPrinted = body.reduce((last, entry, index) => (entry.kind === 'row' || entry.kind === 'line' ? index : last), -1);

    const reportHeader = this.reportTitle('header', 1, topCount + 1, result, nextRow[0], nextRow[0] - 1);
    if (reportHeader.lines.length === 0) openPage();
    else if (reportHeader.page) { openPage(false, reportHeader.lines); closePage(); openPage(); }
    else openPage(true, reportHeader.lines);
    body.forEach((entry, index) => {
      position = index;
      if (entry.kind === 'page') {
        position = index + 1;
        if (index < lastPrinted && used > 0) { closePage(); openPage(); }
      } else if (entry.kind === 'skip') {
        if (index < lastPrinted) place('', false);
        else if ((trailingRoom ??= used < room)) { emit(''); used++; }
      } else if (entry.kind === 'line') {
        place(entry.text);
      } else {
        (used >= room || !printedOnPage ? entry.atPageTop : entry.lines).forEach(line => place(line));
        lastRow = entry.row;
      }
    });
    position = body.length;
    const reportFooter = this.reportTitle('footer', page, topCount + headings.length + used + 1, result, lastRow, lastRow);
    if (reportFooter.lines.length > 0 && reportFooter.page) {
      closePage();
      openPage(false, reportFooter.lines);
    } else if (reportFooter.lines.length > 0) {
      if (used + reportFooter.lines.length + 1 > room) { closePage(); openPage(); }
      reportFooter.lines.forEach(emit);
      used += reportFooter.lines.length + 1;
    }
    closePage();
    const headed = room === pageRoom ? 0 : headings.length;
    this.lastPosition = { page, line: bottomCount > 0 ? pagesize : blankLines + topCount + headed + used };
    return output;
  }

  private bodyEntries(result: ResultSet, plan: RenderColumn[], cells: string[][][]): BodyEntry[] {
    const specs = this.settings.breaks;
    const levels = specs
      .filter(spec => spec.target.kind === 'column')
      .map(spec => ({ spec, name: spec.target.kind === 'column' ? spec.target.name : '' }))
      .map(level => ({ ...level, col: plan.find(col => col.name === (findColumnFormat(this.columnFormats, level.name)?.name ?? level.name)) }))
      .filter((level): level is typeof level & { col: RenderColumn } => level.col !== undefined);
    const reportSpec = specs.find(spec => spec.target.kind === 'report');
    const rowSpec = specs.find(spec => spec.target.kind === 'row');
    const entries: BodyEntry[] = [];
    const starts = levels.map(() => 0);
    const textOf = (row: number, col: RenderColumn): string => cells[row][plan.indexOf(col)].join('\n');
    const skipEntries = (spec: BreakSpec): BodyEntry[] => (spec.skip === 'PAGE' ? [{ kind: 'page' }] : Array.from({ length: spec.skip }, () => ({ kind: 'skip' as const })));
    const printedLines = (lines: readonly string[]): BodyEntry[] => lines.map(text => ({ kind: 'line' as const, text }));

    cells.forEach((rowCells, r) => {
      let firstChanged = 0;
      if (r > 0) {
        firstChanged = levels.findIndex(level => textOf(r, level.col) !== textOf(r - 1, level.col));
        if (firstChanged < 0) firstChanged = levels.length;
        for (let k = levels.length - 1; k >= firstChanged; k--) {
          entries.push(...printedLines(this.groupEnd(result, plan, cells, levels[k].spec, starts[k], r, levels[k].col)), ...skipEntries(levels[k].spec));
          starts[k] = r;
        }
      }
      const shown = rowCells.map((cell, colIdx) => {
        const k = levels.findIndex(level => plan.indexOf(level.col) === colIdx);
        return k >= firstChanged || k < 0 || r === 0 || levels[k].spec.duplicates ? cell : [''];
      });
      entries.push({ kind: 'row', row: r, lines: this.rowLines(shown, plan), atPageTop: this.rowLines(rowCells, plan) });
      if (this.recordSeparatorFollows(rowCells, plan)) entries.push({ kind: 'line', text: this.recordSeparatorLine() });
      if (rowSpec) entries.push(...skipEntries(rowSpec));
    });

    if (cells.length > 0) {
      for (let k = levels.length - 1; k >= 0; k--) {
        entries.push(...printedLines(this.groupEnd(result, plan, cells, levels[k].spec, starts[k], cells.length, levels[k].col)), ...skipEntries(levels[k].spec));
      }
      if (reportSpec) entries.push(...printedLines(this.groupEnd(result, plan, cells, reportSpec, 0, cells.length, undefined)), ...skipEntries(reportSpec));
    }
    return entries;
  }

  private groupEnd(result: ResultSet, plan: RenderColumn[], cells: string[][][], spec: BreakSpec, start: number, end: number, breakColumn: RenderColumn | undefined): string[] {
    const wanted = this.settings.computes.filter(compute => (spec.target.kind === 'column' ? compute.on.kind === 'column' && compute.on.name === spec.target.name : compute.on.kind === spec.target.kind));
    const applicable = wanted
      .map(compute => ({ compute, index: result.columns.findIndex(col => (col.alias || col.name).toUpperCase() === compute.column) }))
      .filter(item => item.index >= 0);
    if (applicable.length === 0) return [];
    const rows = result.rows.slice(start, end);
    const records: string[][] = [];
    const mark = (col: RenderColumn): string => {
      if (applicable.some(item => item.index === col.sourceIndex)) return '-'.repeat(col.width);
      if (breakColumn === col) return '*'.repeat(col.width);
      return ' '.repeat(col.width);
    };
    records.push(plan.map(mark));
    for (const fn of FUNCTION_ORDER) {
      const label = applicable.flatMap(item => item.compute.entries).find(entry => entry.fn === fn)?.label;
      if (label === undefined) continue;
      const parts = plan.map(col => {
        const here = applicable.find(item => item.index === col.sourceIndex && item.compute.entries.some(entry => entry.fn === fn));
        const text = here ? this.aggregateText(fn, rows.map(row => row[col.sourceIndex]), rows.length, col) : '';
        const labelled = (breakColumn !== undefined ? col === breakColumn : col === plan[0]) ? label : undefined;
        if (labelled !== undefined && here === undefined) return padToWidth(labelled.slice(0, col.width), col.width);
        return padToWidth(text, col.width, col.wrap === 'WORD_WRAPPED' ? 'left' : 'right');
      });
      records.push(parts);
    }
    const groups = this.columnGroups(plan);
    const separator = this.settings.recsep === 'WRAP' && groups.length > 1 ? [this.recordSeparatorLine()] : [];
    return records.flatMap(record => [...groups.map(group => group.map(col => record[plan.indexOf(col)]).join(this.settings.colsep).trimEnd()), ...separator]);
  }

  private aggregateText(fn: ComputeFunction, values: unknown[], rowCount: number, col: RenderColumn): string {
    const present = values.filter(value => value !== null && value !== undefined);
    const numbers = present.filter((value): value is number => typeof value === 'number');
    let result: number | undefined;
    if (fn === 'COUNT') result = present.length;
    else if (fn === 'NUMBER') result = rowCount;
    else if (numbers.length > 0) {
      const sum = numbers.reduce((total, value) => total + value, 0);
      const mean = sum / numbers.length;
      if (fn === 'SUM') result = sum;
      else if (fn === 'AVG') result = mean;
      else if (fn === 'MINIMUM') result = Math.min(...numbers);
      else if (fn === 'MAXIMUM') result = Math.max(...numbers);
      else if (numbers.length > 1) {
        const variance = numbers.reduce((total, value) => total + (value - mean) ** 2, 0) / (numbers.length - 1);
        result = fn === 'VARIANCE' ? variance : Math.sqrt(variance);
      }
    }
    return result === undefined ? '' : this.renderValue(result, col.format, true, false);
  }

  private planColumns(result: ResultSet): RenderColumn[] {
    const plan: RenderColumn[] = [];
    result.columns.forEach((col, i) => {
      const displayName = col.alias || col.name;
      const stored = this.columnFormats.get(displayName.toUpperCase());
      const fmt = stored?.off === true ? undefined : stored;
      if (fmt?.noprint) return;

      const numeric = this.isNumericColumn(result, i);
      const columnFormat = fmt?.format ?? (numeric ? this.settings.numFormat : undefined);
      const isDate = col.dataType?.baseType === 'DATE';
      const isLong = col.dataType?.baseType === 'CLOB';
      const timestamp = this.timestampDisplay(col.dataType);
      const interval = intervalPrecisionOf(col.dataType?.name ?? '') ?? undefined;
      const floating = binaryFloatingTypeOf(col.dataType) ?? undefined;
      const attributes = this.attributesOf(result, i);
      const header = this.headingLines(fmt?.heading ?? `${displayName}${attributes ?? ''}`);
      const headerWidth = Math.max(...header.map(line => line.length));

      const characterFormatOnNumber = numeric && fmt?.format !== undefined && alphanumericFormatWidth(fmt.format) !== null;
      let width = characterFormatOnNumber ? Math.max(headerWidth, this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH) : fmt?.width ?? 0;
      if (numeric && fmt?.format !== undefined && width > 0) width = Math.max(width, headerWidth);
      if (!width) {
        width = this.declaredWidth(col.dataType) ?? headerWidth;
        if (col.dataType?.baseType === 'BOOLEAN') width = BOOLEAN_DISPLAY_WIDTH;
        if (isLong) width = this.settings.longChunkSize ?? 80;
        if (col.dataType?.baseType === 'BLOB') width = BLOB_DISPLAY_WIDTH;
        if (col.dataType?.baseType === 'XMLTYPE') width = this.settings.linesize;
        if (numeric && !columnFormat) width = Math.max(headerWidth, this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH);
        if (numeric && columnFormat) width = Math.max(headerWidth, this.formatWithModel(0, columnFormat)?.length ?? 0);
        if (isDate && !columnFormat) width = this.dateDisplayWidth();
        if ((timestamp !== undefined || interval !== undefined) && !columnFormat) width = DATETIME_DISPLAY_WIDTH;
        if (getSqlPlusColumnWidthMode() === 'compact' && !columnFormat && !isLong && col.dataType?.baseType !== 'BLOB') width = headerWidth;
        if (attributes !== undefined || result.rows.some(row => asTypeInstance(row[i]) !== null)) width = this.settings.linesize;
        for (const row of result.rows) {
          if (row[i] === null || row[i] === undefined) continue;
          const len = isLong ? 0 : this.renderValue(row[i], columnFormat, numeric, isDate, timestamp, isLong, fmt?.nullText, interval, floating).length;
          if (len > width) width = len;
        }
      }
      width = Math.max(1, Math.min(width, this.settings.linesize));

      plan.push({ name: displayName.toUpperCase(), header, width, numeric, characterFormatOnNumber, sourceIndex: i, format: columnFormat, isDate, timestamp, interval, floating, isLong, justify: fmt?.justify, nullText: fmt?.nullText, wrap: fmt?.wrap, foldBefore: fmt?.foldBefore, foldAfter: fmt?.foldAfter });
    });
    return plan;
  }

  private columnGroups(plan: RenderColumn[]): RenderColumn[][] {
    const groups: RenderColumn[][] = [];
    let used = 0;
    plan.forEach((col, index) => {
      const need = col.width + (groups.length > 0 && used > 0 ? this.settings.colsep.length : 0);
      const folded = index > 0 && (col.foldBefore === true || plan[index - 1].foldAfter === true);
      if (groups.length === 0 || folded || (used + need > this.settings.linesize && getSqlPlusColumnWidthMode() !== 'compact')) {
        groups.push([col]);
        used = col.width;
      } else {
        groups[groups.length - 1].push(col);
        used += need;
      }
    });
    return groups;
  }

  private recordSeparatorLine(): string {
    return this.settings.recsepchar.repeat(this.settings.linesize).trimEnd();
  }

  private recordSeparatorFollows(rowCells: string[][], plan: RenderColumn[]): boolean {
    if (this.settings.recsep === 'OFF') return false;
    return this.settings.recsep === 'EACH' || Math.max(...rowCells.map(c => c.length)) > 1 || this.columnGroups(plan).length > 1;
  }

  private justifyHeading(name: string, col: RenderColumn): string {
    const justify = col.justify ?? (col.numeric ? 'RIGHT' : 'LEFT');
    if (justify === 'RIGHT') return padToWidth(name, col.width, 'right');
    if (justify === 'CENTER') return padToWidth(' '.repeat(Math.floor((col.width - name.length) / 2)) + name, col.width);
    return padToWidth(name, col.width);
  }

  private headingLines(heading: string): string[] {
    return heading.split('\n');
  }

  private headerLines(plan: RenderColumn[]): string[] {
    const lines: string[] = [];
    for (const group of this.columnGroups(plan)) {
      const height = Math.max(...group.map(col => col.header.length));
      for (let lineIdx = 0; lineIdx < height; lineIdx++) {
        const headers = group.map(col => {
          const text = col.header[lineIdx - (height - col.header.length)] ?? '';
          const name = text.length > col.width ? text.slice(0, col.width) : text;
          return this.justifyHeading(name, col);
        });
        lines.push(headers.join(this.settings.colsep));
      }
      const underline = group.map(col => this.settings.underline.repeat(col.width));
      lines.push(underline.join(this.settings.colsep));
    }
    return lines;
  }

  private rowLines(rowCells: string[][], plan: RenderColumn[]): string[] {
    const lines: string[] = [];
    for (const group of this.columnGroups(plan)) {
      const height = Math.max(...group.map(col => rowCells[plan.indexOf(col)].length));
      for (let lineIdx = 0; lineIdx < height; lineIdx++) {
        const parts = group.map(col => {
          const text = rowCells[plan.indexOf(col)][lineIdx] ?? '';
          const rightAligned = col.numeric && col.wrap !== 'WORD_WRAPPED' && !this.absentCells.has(rowCells[plan.indexOf(col)]);
          return rightAligned ? padToWidth(text, col.width, 'right') : padToWidth(text, col.width);
        });
        lines.push(parts.join(this.settings.colsep));
      }
    }
    return lines;
  }

  private renderCell(value: unknown, col: RenderColumn): string[] {
    const lines = this.renderCellLines(value, col);
    if (value === null || value === undefined) this.absentCells.add(lines);
    return lines;
  }

  private renderCellLines(value: unknown, col: RenderColumn): string[] {
    if (col.characterFormatOnNumber && value !== null && value !== undefined) return ['#'.repeat(col.width)];
    const text = this.renderValue(value, col.format, col.numeric, col.isDate, col.timestamp, col.isLong === true, col.nullText, col.interval, col.floating);
    const overflows = col.numeric && value !== null && value !== undefined && text.length > col.width;
    if (overflows) return ['#'.repeat(col.width)];
    const cut = col.wrap === 'TRUNCATED' || (col.wrap === undefined && !this.settings.wrap);
    if (cut) return [text.split('\n')[0].slice(0, col.width)];
    if (col.wrap === 'WORD_WRAPPED') return wordWrap(text, col.width);
    return text.split('\n').flatMap(line => chunksOf(line, col.width));
  }

  private renderTimestamp(value: string, display: TimestampDisplay): string | null {
    const match = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
    if (match === null) return null;
    const wall = coerceDateValue(match[1].replace('T', ' '));
    if (wall === null) return null;
    const digits = display.precision;
    const model = (display.zone ? this.settings.timestampTzFormat : this.settings.timestampFormat)
      ?? (display.zone ? 'DD-MON-RR HH.MI.SSXFF AM TZR' : 'DD-MON-RR HH.MI.SSXFF AM');
    const sized = withFractionDigits(model, digits);
    const zone = match[3] === undefined || match[3] === 'Z' ? '+00:00' : match[3];
    return renderDateFormat(wall, sized, 'timestamp', { language: this.settings.dateLanguage, decimal: this.settings.decimalCharacter, fraction: (match[2] ?? '').padEnd(digits, '0').slice(0, digits), zone });
  }

  private renderValue(value: unknown, format: string | undefined, numeric: boolean, isDate: boolean, timestamp?: TimestampDisplay, longText = false, nullText?: string, interval?: IntervalPrecision, floating?: BinaryFloatingType): string {
    if (value === null || value === undefined) return nullText ?? this.settings.nullDisplay;
    if (interval !== undefined && typeof value === 'string') {
      const parsed = parseIntervalText(value);
      if (parsed !== null) return formatInterval(parsed, interval);
    }
    if (longText && typeof value === 'string') return value.slice(0, this.settings.longLength ?? 80);
    const datetimeDefault = format === undefined || format === '' || alphanumericFormatWidth(format) !== null;
    if (timestamp !== undefined && datetimeDefault && (typeof value === 'string' || value instanceof Date)) {
      const rendered = this.renderTimestamp(value instanceof Date ? `${value.toISOString().slice(0, 19).replace('T', ' ')}.${String(value.getUTCMilliseconds()).padStart(3, '0')}` : value, timestamp);
      if (rendered !== null) return rendered;
    }
    if (isDate && datetimeDefault) {
      const d = coerceDateValue(value, this.settings.serverZone ?? null);
      if (d) return renderDateFormat(d, this.settings.dateFormat, 'date', { language: this.settings.dateLanguage });
    }
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (value instanceof Date) {
      return renderDateFormat(coerceDateValue(value, this.settings.serverZone ?? null) ?? value, this.settings.dateFormat, 'date', { language: this.settings.dateLanguage });
    }
    if (numeric && format && typeof value === 'number') {
      const formatted = this.formatWithModel(value, format);
      if (formatted !== null) return formatted;
    }
    if (typeof value === 'number') {
      const width = this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH;
      const text = floating !== undefined ? binaryFloatingDisplay(value, floating, width) : this.renderNumberToWidth(value, width);
      return this.settings.decimalCharacter === undefined || this.settings.decimalCharacter === '.' ? text : text.replace('.', this.settings.decimalCharacter);
    }
    return String(value);
  }

  private renderNumberToWidth(value: number, width: number): string {
    if (!Number.isFinite(value) || value === 0) return String(value);
    const sign = value < 0 ? '-' : '';
    const room = width - sign.length;
    const abs = Math.abs(value);
    const fixed = this.fixedNumberText(abs, room);
    const scientific = this.scientificNumberText(abs, room);
    const significant = (text: string): number => text.replace(/E.*$/, '').replace(/\./, '').replace(/^0+/, '').replace(/0+$/, '').length;
    if (scientific !== null && (fixed === null || significant(scientific) > significant(fixed))) return `${sign}${scientific}`;
    if (fixed !== null) return `${sign}${fixed}`;
    return abs >= 1 ? '#'.repeat(width) : '0';
  }

  private fixedNumberText(abs: number, room: number): string | null {
    const integerDigits = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 0;
    if (integerDigits > room) return null;
    const decimals = Math.max(0, abs >= 1 ? room - integerDigits - 1 : room - 1);
    const rounded = Number((Math.round(Number((abs * 10 ** decimals).toPrecision(15))) / 10 ** decimals).toPrecision(15));
    const text = /e/i.test(String(rounded)) ? rounded.toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: 0, maximumFractionDigits: 20 }) : String(rounded);
    const [whole, fraction = ''] = text.split('.');
    if (whole.replace(/^0+/, '').length > room) return null;
    const trimmed = fraction.replace(/0+$/, '');
    const shown = `${whole === '0' ? '' : whole}${trimmed ? `.${trimmed}` : ''}`;
    return shown === '' ? null : shown;
  }

  private scientificNumberText(abs: number, room: number): string | null {
    const [mantissa, exponent] = abs.toExponential(14).split('e');
    const decimals = Math.min(4, room - (Math.abs(Number(exponent)) >= 100 ? 7 : 6));
    if (decimals < 1) return null;
    const digits = mantissa.replace('.', '');
    let kept = BigInt(digits.slice(0, decimals + 1));
    if (Number(digits[decimals + 1]) >= 5) kept += 1n;
    let power = Number(exponent);
    let text = kept.toString();
    if (text.length > decimals + 1) { text = text.slice(0, decimals + 1); power += 1; }
    const magnitude = Math.abs(power);
    return `${text[0]}.${text.slice(1)}E${power < 0 ? '-' : '+'}${magnitude < 10 ? `0${magnitude}` : magnitude}`;
  }

  private isNumericColumn(result: ResultSet, index: number): boolean {
    let sawNumber = false;
    for (const row of result.rows) {
      const v = row[index];
      if (v === null || v === undefined) continue;
      if (typeof v !== 'number') return false;
      sawNumber = true;
    }
    return sawNumber || (!result.rows.some(row => row[index] !== null && row[index] !== undefined) && ['NUMERIC', 'INTEGER', 'DECIMAL', 'FLOAT', 'DOUBLE', 'SMALLINT', 'BIGINT', 'REAL'].includes(String(result.columns[index]?.dataType?.baseType)));
  }

  private formatWithModel(value: number, model: string): string | null {
    try {
      return formatNumberModel(value, model);
    } catch {
      return null;
    }
  }
}

export interface SessionDisplay {
  readonly nlsDateFormat?: string;
  readonly nlsTimestampFormat?: string;
  readonly nlsTimestampTzFormat?: string;
}

export function dataColumnsOf(result: ResultSet, session: SessionDisplay | undefined, serverZone: TimeZone | undefined, longLength: number): DataColumn[] {
  return new QueryResultRenderer({
    heading: true, pagesize: 0, linesize: longLength, colsep: ' ', underline: '-', recsep: 'OFF', recsepchar: ' ', newpage: 0,
    breaks: [], computes: [], nullDisplay: '', wrap: false, numWidth: FULL_NUMBER_WIDTH, longLength,
    dateFormat: session?.nlsDateFormat ?? 'DD-MON-RR', timestampFormat: session?.nlsTimestampFormat, timestampTzFormat: session?.nlsTimestampTzFormat, serverZone,
  }, new Map()).dataColumns(result);
}
