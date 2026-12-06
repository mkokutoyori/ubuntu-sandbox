import type { ResultSet } from '../../engine/executor/ResultSet';
import type { TimeZone } from '@/network/core/time/TimeZone';
import { coerceDateValue } from '../functions/dateSupport';
import { renderDateFormat } from '../functions/dateFormatModel';
import { padToWidth } from '@/network/devices/shells/cli/TextTable';

export interface ColumnFormat {
  name: string;
  format?: string;
  heading?: string;
  width?: number;
  noprint?: boolean;
  justify?: 'LEFT' | 'CENTER' | 'RIGHT';
  newValue?: string;
}

export interface RenderSettings {
  heading: boolean;
  pagesize: number;
  linesize: number;
  colsep: string;
  underline: string;
  recsep: 'WRAP' | 'EACH' | 'OFF';
  recsepchar: string;
  numWidth?: number;
  longLength?: number;
  nullDisplay: string;
  wrap: boolean;
  /** NLS_DATE_FORMAT — applied to DATE columns with no explicit TO_CHAR/COLUMN format. */
  dateFormat: string;
  serverZone?: TimeZone;
}

interface RenderColumn {
  header: string[];
  width: number;
  numeric: boolean;
  sourceIndex: number;
  format?: string;
  isDate: boolean;
  timestamp?: TimestampDisplay;
  isLong?: boolean;
  justify?: 'LEFT' | 'CENTER' | 'RIGHT';
}

interface TimestampDisplay { precision: number; zone: boolean }

const BOOLEAN_DISPLAY_WIDTH = 11;

const NUMBER_DISPLAY_WIDTH = 10;

export class QueryResultRenderer {
  constructor(
    private readonly settings: RenderSettings,
    private readonly columnFormats: ReadonlyMap<string, ColumnFormat>,
  ) {}

  render(result: ResultSet): string[] {
    const plan = this.planColumns(result);
    if (plan.length === 0) return [];

    const cells = result.rows.map(row => plan.map(col => this.renderCell(row[col.sourceIndex], col)));
    const output: string[] = [''];

    const showHeading = this.settings.heading && this.settings.pagesize !== 0;
    if (showHeading) output.push(...this.headerLines(plan));

    let rowCount = 0;
    const rowsPerPage = this.settings.pagesize > 0 ? Math.max(1, this.settings.pagesize - (showHeading ? 3 : 1)) : 0;
    for (const rowCells of cells) {
      const lines = this.rowLines(rowCells, plan);
      output.push(...lines);
      if (this.recordSeparatorFollows(rowCells)) output.push(this.settings.recsepchar.repeat(this.settings.linesize).trimEnd());
      rowCount++;
      if (rowsPerPage > 0 && rowCount % rowsPerPage === 0 && rowCount < cells.length) {
        output.push('');
        if (showHeading) output.push(...this.headerLines(plan));
      }
    }

    return output;
  }

  private planColumns(result: ResultSet): RenderColumn[] {
    const plan: RenderColumn[] = [];
    result.columns.forEach((col, i) => {
      const displayName = col.alias || col.name;
      const fmt = this.columnFormats.get(displayName.toUpperCase());
      if (fmt?.noprint) return;

      const numeric = this.isNumericColumn(result, i);
      const isDate = col.dataType?.baseType === 'DATE';
      const isLong = col.dataType?.baseType === 'CLOB';
      const timestamp = col.dataType?.baseType === 'TIMESTAMP' ? { precision: col.dataType.precision ?? 6, zone: col.dataType.name === 'TIMESTAMP WITH TIME ZONE' } : undefined;
      const header = this.headingLines(fmt?.heading ?? displayName);
      const headerWidth = Math.max(...header.map(line => line.length));

      let width = fmt?.width ?? 0;
      if (!width) {
        const declared = (col.dataType?.baseType === 'VARCHAR' || col.dataType?.baseType === 'CHAR') && col.dataType.precision !== undefined && col.dataType.precision < 4000 ? col.dataType.precision : undefined;
        width = declared !== undefined && !fmt?.heading ? declared : headerWidth;
        if (col.dataType?.baseType === 'BOOLEAN') width = BOOLEAN_DISPLAY_WIDTH;
        if (isLong) width = 80;
        if (numeric && !fmt?.format) width = Math.max(headerWidth, this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH);
        if (isDate && !fmt?.format) width = Math.max(headerWidth, renderDateFormat(new Date(Date.UTC(2024, 8, 25, 15, 4, 5)), this.settings.dateFormat, 'date').length);
        for (const row of result.rows) {
          const len = isLong ? 0 : this.renderValue(row[i], fmt?.format, numeric, isDate, timestamp, isLong).length;
          if (len > width) width = len;
        }
      }
      width = Math.max(1, Math.min(width, this.settings.linesize));

      plan.push({ header, width, numeric, sourceIndex: i, format: fmt?.format, isDate, timestamp, isLong, justify: fmt?.justify });
    });
    return plan;
  }

  private columnGroups(plan: RenderColumn[]): RenderColumn[][] {
    const groups: RenderColumn[][] = [];
    let used = 0;
    for (const col of plan) {
      const need = col.width + (groups.length > 0 && used > 0 ? this.settings.colsep.length : 0);
      if (groups.length === 0 || used + need > this.settings.linesize) {
        groups.push([col]);
        used = col.width;
      } else {
        groups[groups.length - 1].push(col);
        used += need;
      }
    }
    return groups;
  }

  private recordSeparatorFollows(rowCells: string[][]): boolean {
    if (this.settings.recsep === 'OFF') return false;
    return this.settings.recsep === 'EACH' || Math.max(...rowCells.map(c => c.length)) > 1;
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
    const height = Math.max(...plan.map(col => col.header.length));
    for (const group of this.columnGroups(plan)) {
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
    const height = Math.max(...rowCells.map(c => c.length));
    const lines: string[] = [];
    for (let lineIdx = 0; lineIdx < height; lineIdx++) {
      for (const group of this.columnGroups(plan)) {
        const parts = group.map(col => {
          const text = rowCells[plan.indexOf(col)][lineIdx] ?? '';
          return col.numeric ? padToWidth(text, col.width, 'right') : padToWidth(text, col.width);
        });
        lines.push(parts.join(this.settings.colsep));
      }
    }
    return lines;
  }

  private renderCell(value: unknown, col: RenderColumn): string[] {
    const text = this.renderValue(value, col.format, col.numeric, col.isDate, col.timestamp, col.isLong === true);
    if (col.isLong === true && text.includes('\n')) {
      return text.split('\n').flatMap(line => (line.length <= col.width ? [line] : Array.from({ length: Math.ceil(line.length / col.width) }, (_, i) => line.slice(i * col.width, (i + 1) * col.width))));
    }
    if (text.length <= col.width) return [text];
    if (col.numeric) return ['#'.repeat(col.width)];
    if (!this.settings.wrap) return [text.slice(0, col.width)];
    const chunks: string[] = [];
    for (let i = 0; i < text.length; i += col.width) {
      chunks.push(text.slice(i, i + col.width));
    }
    return chunks;
  }

  private renderTimestamp(value: string, display: TimestampDisplay): string | null {
    const match = /^(\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2})(?:\.(\d+))?\s*(Z|[+-]\d{2}:\d{2})?$/.exec(value.trim());
    if (match === null) return null;
    const wall = coerceDateValue(match[1].replace('T', ' '));
    if (wall === null) return null;
    const hours = wall.getUTCHours();
    const clock = `${String(hours % 12 || 12).padStart(2, '0')}.${String(wall.getUTCMinutes()).padStart(2, '0')}.${String(wall.getUTCSeconds()).padStart(2, '0')}`;
    const fraction = display.precision > 0 ? `.${(match[2] ?? '').padEnd(display.precision, '0').slice(0, display.precision)}` : '';
    const zone = display.zone ? ` ${match[3] === undefined || match[3] === 'Z' ? '+00:00' : match[3]}` : '';
    return `${renderDateFormat(wall, 'DD-MON-RR', 'date')} ${clock}${fraction} ${hours < 12 ? 'AM' : 'PM'}${zone}`;
  }

  private renderValue(value: unknown, format: string | undefined, numeric: boolean, isDate: boolean, timestamp?: TimestampDisplay, longText = false): string {
    if (value === null || value === undefined) return this.settings.nullDisplay;
    if (longText && typeof value === 'string') return value.slice(0, this.settings.longLength ?? 80);
    if (timestamp !== undefined && !format && (typeof value === 'string' || value instanceof Date)) {
      const rendered = this.renderTimestamp(value instanceof Date ? `${value.toISOString().slice(0, 19).replace('T', ' ')}.${String(value.getUTCMilliseconds()).padStart(3, '0')}` : value, timestamp);
      if (rendered !== null) return rendered;
    }
    if (isDate && !format) {
      const d = coerceDateValue(value, this.settings.serverZone ?? null);
      if (d) return renderDateFormat(d, this.settings.dateFormat, 'date');
    }
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
    if (value instanceof Date) {
      return renderDateFormat(coerceDateValue(value, this.settings.serverZone ?? null) ?? value, this.settings.dateFormat, 'date');
    }
    if (numeric && format && typeof value === 'number' && this.isNumericMask(format)) {
      return this.applyNumericMask(value, format);
    }
    if (typeof value === 'number') return this.renderNumberToWidth(value, this.settings.numWidth ?? NUMBER_DISPLAY_WIDTH);
    return String(value);
  }

  private renderNumberToWidth(value: number, width: number): string {
    if (!Number.isFinite(value) || value === 0) return String(value);
    const scientific = (): string => value.toExponential(4).toUpperCase().replace(/E([+-])(\d)$/, 'E$10$2');
    const sign = value < 0 ? '-' : '';
    const room = width - sign.length;
    const abs = Math.abs(value);
    const integerDigits = abs >= 1 ? Math.floor(Math.log10(abs)) + 1 : 0;
    if (integerDigits > room) return scientific();
    const decimals = Math.max(0, abs >= 1 ? room - integerDigits - 1 : room - 1);
    const rounded = Number((Math.round(Number((abs * 10 ** decimals).toPrecision(15))) / 10 ** decimals).toPrecision(15));
    const fixed = /e/i.test(String(rounded)) ? rounded.toLocaleString('en-US', { useGrouping: false, minimumFractionDigits: 0, maximumFractionDigits: 20 }) : String(rounded);
    const [whole, fraction = ''] = fixed.split('.');
    if (whole.replace(/^0+/, '').length > room) return scientific();
    if (abs < 1 && whole === '0') {
      const significant = fraction.replace(/^0+/, '').length;
      if (significant === 0 || (significant < 5 && Number(fixed) !== Number(abs.toPrecision(15)))) return scientific();
    }
    const trimmed = fraction.replace(/0+$/, '');
    const text = `${whole === '0' ? '' : whole}${trimmed ? `.${trimmed}` : ''}`;
    return `${sign}${text === '' ? '0' : text}`;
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

  private isNumericMask(format: string): boolean {
    return /^[$]?[09,.]+$/.test(format);
  }

  private applyNumericMask(value: number, mask: string): string {
    const hasDollar = mask.startsWith('$');
    const digitsMask = hasDollar ? mask.slice(1) : mask;
    const dotIndex = digitsMask.indexOf('.');
    const intMask = dotIndex >= 0 ? digitsMask.slice(0, dotIndex) : digitsMask;
    const decMask = dotIndex >= 0 ? digitsMask.slice(dotIndex + 1) : '';
    const intCapacity = (intMask.match(/[09]/g) ?? []).length;
    const negative = value < 0;
    const abs = Math.abs(value);
    const fixed = abs.toFixed(decMask.length);
    const [intPart, decPart] = fixed.split('.');

    if (intPart.length > intCapacity) return '#'.repeat(mask.length + (negative ? 1 : 0));

    const minIntDigits = ((/0/.test(intMask) ? intMask.slice(intMask.indexOf('0')) : '').match(/[09]/g) ?? []).length;
    const paddedInt = intPart.padStart(Math.max(intPart.length, minIntDigits || 1), '0');
    const grouped = intMask.includes(',')
      ? paddedInt.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      : paddedInt;

    let text = grouped;
    if (decMask.length > 0) text += `.${decPart}`;
    if (hasDollar) text = `$${text}`;
    if (negative) text = `-${text}`;
    return text;
  }
}
