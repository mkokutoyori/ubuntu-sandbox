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
  newValue?: string;
}

export interface RenderSettings {
  heading: boolean;
  pagesize: number;
  linesize: number;
  colsep: string;
  underline: string;
  nullDisplay: string;
  wrap: boolean;
  /** NLS_DATE_FORMAT — applied to DATE columns with no explicit TO_CHAR/COLUMN format. */
  dateFormat: string;
  serverZone?: TimeZone;
}

interface RenderColumn {
  header: string;
  width: number;
  numeric: boolean;
  sourceIndex: number;
  format?: string;
  isDate: boolean;
}

const BOOLEAN_DISPLAY_WIDTH = 11;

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

    if (this.settings.heading) output.push(...this.headerLines(plan));

    let rowCount = 0;
    for (const rowCells of cells) {
      output.push(...this.rowLines(rowCells, plan));
      rowCount++;
      if (this.settings.pagesize > 0 && rowCount % this.settings.pagesize === 0 && rowCount < cells.length) {
        output.push('');
        if (this.settings.heading) output.push(...this.headerLines(plan));
      }
    }

    return output;
  }

  private planColumns(result: ResultSet): RenderColumn[] {
    const plan: RenderColumn[] = [];
    result.columns.forEach((col, i) => {
      const displayName = (col.alias || col.name).toUpperCase();
      const fmt = this.columnFormats.get(displayName);
      if (fmt?.noprint) return;

      const numeric = this.isNumericColumn(result, i);
      const isDate = col.dataType?.baseType === 'DATE';
      const header = fmt?.heading ?? displayName;

      let width = fmt?.width ?? 0;
      if (!width) {
        const declared = col.dataType?.baseType === 'VARCHAR' && !fmt?.heading ? col.dataType.precision : undefined;
        width = declared !== undefined && declared < header.length ? declared : header.length;
        if (col.dataType?.baseType === 'BOOLEAN') width = BOOLEAN_DISPLAY_WIDTH;
        for (const row of result.rows) {
          const len = this.renderValue(row[i], fmt?.format, numeric, isDate).length;
          if (len > width) width = len;
        }
      }
      width = Math.max(1, Math.min(width, this.settings.linesize));

      plan.push({ header, width, numeric, sourceIndex: i, format: fmt?.format, isDate });
    });
    return plan;
  }

  private headerLines(plan: RenderColumn[]): string[] {
    const headers = plan.map(col => {
      const name = col.header.length > col.width ? col.header.slice(0, col.width) : col.header;
      return col.numeric ? padToWidth(name, col.width, 'right') : padToWidth(name, col.width);
    });
    const underline = plan.map(col => this.settings.underline.repeat(col.width));
    return [headers.join(this.settings.colsep), underline.join(this.settings.colsep)];
  }

  private rowLines(rowCells: string[][], plan: RenderColumn[]): string[] {
    const height = Math.max(...rowCells.map(c => c.length));
    const lines: string[] = [];
    for (let lineIdx = 0; lineIdx < height; lineIdx++) {
      const parts = plan.map((col, i) => {
        const text = rowCells[i][lineIdx] ?? '';
        return col.numeric ? padToWidth(text, col.width, 'right') : padToWidth(text, col.width);
      });
      lines.push(parts.join(this.settings.colsep));
    }
    return lines;
  }

  private renderCell(value: unknown, col: RenderColumn): string[] {
    const text = this.renderValue(value, col.format, col.numeric, col.isDate);
    if (text.length <= col.width) return [text];
    if (col.numeric) return ['#'.repeat(col.width)];
    if (!this.settings.wrap) return [text.slice(0, col.width)];
    const chunks: string[] = [];
    for (let i = 0; i < text.length; i += col.width) {
      chunks.push(text.slice(i, i + col.width));
    }
    return chunks;
  }

  private renderValue(value: unknown, format: string | undefined, numeric: boolean, isDate: boolean): string {
    if (value === null || value === undefined) return this.settings.nullDisplay;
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
    if (typeof value === 'number' && value !== 0 && Math.abs(value) < 1) return String(value).replace(/^(-?)0\./, '$1.');
    if (typeof value === 'number' && /e/.test(String(value))) return value.toExponential(4).toUpperCase().replace(/E([+-])(\d)$/, 'E$10$2');
    return String(value);
  }

  private isNumericColumn(result: ResultSet, index: number): boolean {
    let sawNumber = false;
    for (const row of result.rows) {
      const v = row[index];
      if (v === null || v === undefined) continue;
      if (typeof v !== 'number') return false;
      sawNumber = true;
    }
    return sawNumber;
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
