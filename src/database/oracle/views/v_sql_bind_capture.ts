import { columnsOf, rowsOf, type ColumnSpec } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import type { CursorBind } from '../cursor/CursorBinds';
import { registerView } from './registry';

const SPEC: readonly ColumnSpec[] = [
  ['ADDRESS', 'raw', 8], ['HASH_VALUE', 'num'], ['SQL_ID', 'str', 13], ['CHILD_ADDRESS', 'raw', 8], ['CHILD_NUMBER', 'num'],
  ['NAME', 'str', 128], ['POSITION', 'num'], ['DUP_POSITION', 'num'], ['DATATYPE', 'num'], ['DATATYPE_STRING', 'str', 15],
  ['CHARACTER_SID', 'num'], ['PRECISION', 'num'], ['SCALE', 'num'], ['MAX_LENGTH', 'num'], ['WAS_CAPTURED', 'str', 3],
  ['LAST_CAPTURED', 'date'], ['VALUE_STRING', 'str', 4000], ['VALUE_ANYDATA', 'str', 4000], ['CON_ID', 'num'],
];

const DATATYPE_NUMBERS: Readonly<Record<string, number>> = {
  VARCHAR2: 1, NUMBER: 2, BINARY_FLOAT: 100, BINARY_DOUBLE: 101, CLOB: 112, BLOB: 113,
};
const NUMBER_LENGTH = 22;
const INSERT_COMMAND = 2;

function bindRow(bind: CursorBind, captured: boolean, capturedAt: number): Record<string, string | number | null> {
  return {
    NAME: `:${bind.name}`,
    POSITION: bind.position,
    DUP_POSITION: bind.duplicateOf,
    DATATYPE: DATATYPE_NUMBERS[bind.datatype] ?? null,
    DATATYPE_STRING: bind.length === null ? bind.datatype : `${bind.datatype}(${bind.length})`,
    MAX_LENGTH: bind.length ?? (bind.datatype === 'NUMBER' ? NUMBER_LENGTH : null),
    WAS_CAPTURED: captured ? 'YES' : 'NO',
    LAST_CAPTURED: captured ? new Date(capturedAt).toISOString() : null,
    VALUE_STRING: captured ? bind.value ?? 'NULL' : null,
  };
}

registerView({
  name: 'V$SQL_BIND_CAPTURE',
  comment: 'Captured bind variable values for each cursor',
  query({ runtime }) {
    return queryResult(columnsOf(SPEC), rowsOf(SPEC, [...runtime.sqlCache.values()].flatMap(cursor =>
      cursor.binds.map(bind => ({
        HASH_VALUE: cursor.hashValue, SQL_ID: cursor.sqlId, CHILD_NUMBER: 0, CON_ID: 0,
        ...bindRow(bind, cursor.commandType !== INSERT_COMMAND, cursor.bindsCapturedAt),
      })))));
  },
});
