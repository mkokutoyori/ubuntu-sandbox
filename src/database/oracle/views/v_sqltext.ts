import { col } from './_columns';
import { queryResult, type ResultSet } from '../../engine/executor/ResultSet';
import { parseOracleType } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { singleLineSqlText } from './sqlId';
import type { OracleRuntimeState } from './OracleRuntimeState';

const SQL_TEXT_PIECE_LENGTH = 64;
const CURSOR_ADDRESS_BYTES = 8;

export function sqlTextPieces(runtime: OracleRuntimeState, render: (text: string) => string): ResultSet {
  const rows: (string | number | null)[][] = [];
  for (const cursor of runtime.sqlCache.values()) {
    const text = render(cursor.text);
    for (let piece = 0; piece * SQL_TEXT_PIECE_LENGTH < text.length; piece++) {
      const start = piece * SQL_TEXT_PIECE_LENGTH;
      rows.push([null, cursor.hashValue, cursor.sqlId, cursor.commandType, piece, text.slice(start, start + SQL_TEXT_PIECE_LENGTH)]);
    }
  }
  return queryResult(
    [
      { name: 'ADDRESS', dataType: parseOracleType('RAW', CURSOR_ADDRESS_BYTES) },
      col.num('HASH_VALUE'),
      col.str('SQL_ID', 13),
      col.num('COMMAND_TYPE'),
      col.num('PIECE'),
      col.str('SQL_TEXT', SQL_TEXT_PIECE_LENGTH),
    ],
    rows,
  );
}

registerView({
  name: 'V$SQLTEXT',
  comment: 'Text of SQL statements in the shared pool, newlines and tabs as spaces',
  query: ({ runtime }) => sqlTextPieces(runtime, singleLineSqlText),
});
