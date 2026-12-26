import type { AlterTableAction } from '../../engine/parser/ASTNode';
import type { TableCluster } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';

const ILLEGAL_FOR_CLUSTERED: ReadonlySet<AlterTableAction['action']> = new Set(['PHYSICAL', 'STORAGE', 'ALLOCATE_EXTENT', 'DEALLOCATE_UNUSED', 'MOVE_COMPRESS']);

function columnsChangedBy(action: AlterTableAction): readonly string[] {
  switch (action.action) {
    case 'MODIFY_COLUMN': return [action.column.name];
    case 'DROP_COLUMN': return [action.columnName];
    case 'SET_UNUSED': return action.columnNames;
    default: return [];
  }
}

function offsetOfColumn(sql: string, column: string): number {
  const from = Math.max(0, sql.search(/\b(?:modify|drop|unused)\b/i));
  const found = new RegExp(`(?<![\\w$#])"?${column.replace(/[$#]/g, '\\$&')}(?![\\w$#])`, 'gi');
  const words = [...sql.slice(from).matchAll(found)];
  return words.length === 0 ? 0 : from + words[0].index;
}

export function requireAlterableInCluster(actions: readonly AlterTableAction[], cluster: TableCluster, sql: string, tableOffset: number): void {
  for (const action of actions) {
    const clustered = columnsChangedBy(action).find(name => cluster.columns.includes(name.toUpperCase()));
    if (clustered !== undefined) throw oracleFailureAt(offsetOfColumn(sql, clustered), ORACLE_ERRORS.ORA_01447);
    if (action.action === 'MOVE_TABLESPACE') throw oracleFailureAt(tableOffset, ORACLE_ERRORS.ORA_14512);
    if (action.action === 'SHRINK_SPACE') throw oracleFailureAt(0, ORACLE_ERRORS.ORA_10653);
    if (action.action === 'PHYSICAL' && action.attributes.logging !== undefined) throw oracleFailureAt(0, ORACLE_ERRORS.ORA_14106);
    if (ILLEGAL_FOR_CLUSTERED.has(action.action)) throw oracleFailureAt(tableOffset, ORACLE_ERRORS.ORA_01771);
  }
}
