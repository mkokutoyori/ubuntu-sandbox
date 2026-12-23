import type { DescribedColumn } from '../commands/RelationColumns';
import type { FieldSpec, TableSpec } from './ControlFile';

export const DEFAULT_DATE_MASK = 'DD-MON-RR';
const DEFAULT_TIMESTAMP_MASK = 'DD-MON-RR HH.MI.SSXFF AM';
const PLAIN_NAME = /^[A-Z][A-Z0-9_$#]*$/;
const BIND = /('(?:[^']|'')*')|(?<![:\w]):(?:"([^"]+)"|([A-Za-z_][\w$#]*))/g;

export type BoundValues = ReadonlyMap<string, string | null>;

function quoted(name: string): string {
  return PLAIN_NAME.test(name) ? name : `"${name}"`;
}

function literal(value: string | null | undefined): string {
  return value === null || value === undefined ? 'NULL' : `'${value.replace(/'/g, "''")}'`;
}

export class InsertStatement {
  private readonly fields: readonly FieldSpec[];

  constructor(private readonly table: TableSpec) {
    this.fields = table.fields.filter(field => field.filler === null);
  }

  get cursorText(): string {
    return `INSERT INTO ${this.table.label}   (${this.fields.map(field => quoted(field.name)).join(',')}) VALUES (${this.fields.map(field => this.expression(field)).join(',')}) `;
  }

  directCursorText(schema: string): string {
    const names = this.fields.map(field => `"${field.name}"`).join(',');
    return `INSERT /*+ SYS_DL_CURSOR */ INTO "${this.table.schema ?? schema}"."${this.table.name}" (${names}) VALUES (${this.fields.map(() => 'NULL').join(',')})`;
  }

  bound(values: BoundValues): string {
    return this.withValues(this.cursorText, values);
  }

  conversionOf(field: FieldSpec, column: DescribedColumn, values: BoundValues): string {
    const size = column.precision === undefined || column.precision === null ? '' : `(${column.precision}${column.scale === undefined || column.scale === null ? '' : `,${column.scale}`})`;
    const type = /^(?:NUMBER|FLOAT)$/.test(column.type) ? `${column.type}${size}` : column.type;
    return this.withValues(`SELECT CAST(${this.expression(field)} AS ${type}) FROM DUAL`, values);
  }

  loadedFields(): readonly FieldSpec[] {
    return this.fields;
  }

  private withValues(text: string, values: BoundValues): string {
    return text.replace(BIND, (whole, text: string | undefined, exact: string | undefined, plain: string | undefined) => (
      text === undefined ? literal(values.get(exact ?? plain!.toUpperCase())) : whole));
  }

  private expression(field: FieldSpec): string {
    if (field.source === 'SYSDATE') return 'SYSDATE';
    if (field.sqlString !== null) return field.sqlString.replace(BIND, (whole, text: string | undefined, exact: string | undefined, plain: string | undefined) => (text === undefined ? `:"${exact ?? plain!.toUpperCase()}"` : whole));
    const bind = PLAIN_NAME.test(field.name) ? `:${field.name}` : `:"${field.name}"`;
    if (field.source === 'DATA' && field.datatype === 'DATE') return `CAST(TO_DATE(${bind}, '${field.mask ?? DEFAULT_DATE_MASK}') AS DATE)`;
    if (field.source === 'DATA' && field.datatype === 'DATETIME') return `TO_TIMESTAMP(${bind}, '${field.mask ?? DEFAULT_TIMESTAMP_MASK}')`;
    return bind;
  }
}
