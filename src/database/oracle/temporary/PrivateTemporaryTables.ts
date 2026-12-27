import type { SelectStatement, TableRef } from '../../engine/parser/ASTNode';
import type { BaseStorage, TableMeta } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import { parameterDefinition } from '../parameterDefinitions';
import { oracleFailureAt } from '../OracleFailure';

interface ParameterReader {
  getParameter(name: string): string | undefined;
}

const PREFIX_PARAMETER = 'private_temp_table_prefix';
const prefixOf = (parameters: ParameterReader): string => (parameters.getParameter(PREFIX_PARAMETER) ?? parameterDefinition(PREFIX_PARAMETER)?.defaultValue ?? '').toUpperCase();

export function refusePrivatePrefix(parameters: ParameterReader, name: string, offset = 0): void {
  const prefix = prefixOf(parameters);
  if (prefix !== '' && name.toUpperCase().startsWith(prefix)) throw oracleFailureAt(offset, ORACLE_ERRORS.ORA_32463);
}

export function requirePrivateTableAllowed(
  parameters: ParameterReader, target: { readonly schema: string; readonly name: string }, currentUser: string, homeType: string | undefined,
): void {
  const prefix = prefixOf(parameters);
  if (!target.name.startsWith(prefix) || target.name.length === prefix.length) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_00903);
  if (target.schema !== currentUser || currentUser === 'SYS') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14451);
  if (homeType !== undefined && homeType !== 'TEMPORARY') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_02195, 'TEMPORARY', 'NON-TEMPORARY');
}

export const isPrivateTable = (meta: TableMeta | undefined): boolean => meta?.privateDefinition !== undefined;

export function refusePrivateTableIn(
  query: SelectStatement, storage: Pick<BaseStorage, 'getTableMeta'>, schemaOf: (written: string | undefined) => string, offsetOf: (reference: TableRef) => number,
): void {
  for (const reference of [...(query.from ?? []), ...(query.joins ?? []).map(join => join.table)]) {
    if (reference.type === 'TableRef' && isPrivateTable(storage.getTableMeta(schemaOf(reference.schema), reference.name))) {
      throw oracleFailureAt(offsetOf(reference), ORACLE_ERRORS.ORA_14451);
    }
    if (reference.type === 'SubqueryTableRef') refusePrivateTableIn(reference.query, storage, schemaOf, offsetOf);
  }
  if (query.setOp !== undefined) refusePrivateTableIn(query.setOp.right, storage, schemaOf, offsetOf);
}

export function durationOf(table: TableMeta | undefined): string | null {
  if (table?.temporary !== true) return null;
  return table.onCommit === 'PRESERVE_ROWS' ? 'SYS$SESSION' : 'SYS$TRANSACTION';
}
