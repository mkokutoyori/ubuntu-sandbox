import type { TypeRef } from '../plsql/PlsqlAst';
import type { DescribedColumn } from './RelationColumns';

const DISPLAYED: Readonly<Record<string, string>> = {
  INTEGER: 'NUMBER(38)', INT: 'NUMBER(38)', SMALLINT: 'NUMBER(38)', DEC: 'NUMBER(38)', DECIMAL: 'NUMBER(38)', NUMERIC: 'NUMBER(38)',
  REAL: 'NUMBER(63)', FLOAT: 'NUMBER(126)', 'DOUBLE PRECISION': 'NUMBER(126)',
  PLS_INTEGER: 'BINARY_INTEGER', NATURAL: 'BINARY_INTEGER', NATURALN: 'BINARY_INTEGER', POSITIVE: 'BINARY_INTEGER', POSITIVEN: 'BINARY_INTEGER',
  SIGNTYPE: 'BINARY_INTEGER', SIMPLE_INTEGER: 'BINARY_INTEGER', SIMPLE_FLOAT: 'BINARY_FLOAT', SIMPLE_DOUBLE: 'BINARY_DOUBLE',
  STRING: 'VARCHAR2', VARCHAR: 'VARCHAR2', CHARACTER: 'CHAR', UROWID: 'ROWID', BFILE: 'BINARY FILE LOB', SYS_REFCURSOR: 'REF CURSOR',
};

export function typeRefText(ref: TypeRef): string {
  if (ref.anchored !== undefined) return `${ref.anchored.target}%${ref.anchored.kind}`;
  const [head, ...rest] = ref.name.split(' ');
  const name = ref.args.length > 0 ? [`${head}(${ref.args.join(',')})`, ...rest].join(' ') : ref.name;
  return ref.qualifier === undefined ? name : `${name} ${ref.qualifier}`;
}

export function describedType(declared: string, columnsOf: (relation: string) => readonly DescribedColumn[]): string {
  const text = declared.trim().toUpperCase().replace(/\s+/g, ' ');
  const anchored = /^(.+)%(TYPE|ROWTYPE)$/.exec(text);
  if (anchored !== null) {
    const path = anchored[1].split('.');
    if (anchored[2] === 'ROWTYPE') return path[path.length - 1];
    const column = columnsOf(path.slice(0, -1).join('.')).find(candidate => candidate.name.toUpperCase() === path[path.length - 1]);
    return column === undefined ? text : columnTypeText(column);
  }
  const constrained = /^([\w$#.]+)(\([^)]*\))$/.exec(text);
  if (constrained !== null) {
    const displayed = describedType(constrained[1], columnsOf).replace(/\(.*\)$/, '');
    return `${displayed}${constrained[2].replace(/\s/g, '')}`;
  }
  return DISPLAYED[text] ?? text.slice(text.lastIndexOf('.') + 1);
}

function columnTypeText(column: DescribedColumn): string {
  if (column.precision === undefined) return column.type;
  const scale = column.scale !== undefined && column.scale !== 0 ? `,${column.scale}` : '';
  return `${column.type}(${column.precision}${scale})`;
}
