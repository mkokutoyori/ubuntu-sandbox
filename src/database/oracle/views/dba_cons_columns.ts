/**
 * DBA_CONS_COLUMNS — constraint column list, from real storage.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import type { ConstraintMeta, TableMeta } from '../../engine/storage/BaseStorage';
import { viewAsHolder } from '../storage/ConstraintHolders';

registerView({
  name: 'DBA_CONS_COLUMNS',
  comment: 'Constraint columns',
  query({ storage, catalog }) {
    const rows: (string | number | null)[][] = [];
    for (const t of [...storage.getAllTables(), ...storage.getAllViews().filter(v => v.constraints !== undefined).map(viewAsHolder)]) {
      for (const c of t.constraints) {
        const cols = c.columns ?? [];
        const positional = c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE' || c.type === 'FOREIGN_KEY';
        for (let i = 0; i < cols.length; i++) {
          rows.push([t.schema, c.name, t.name, cols[i], positional ? i + 1 : null, null, null]);
        }
      }
    }
    for (const dropped of (catalog as unknown as { recycledTables(): Array<{ owner: string; name: string; meta: TableMeta; constraintNames: Map<ConstraintMeta, string> }> }).recycledTables()) {
      for (const c of dropped.meta.constraints) {
        const positional = c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE' || c.type === 'FOREIGN_KEY';
        c.columns.forEach((column, i) => rows.push([dropped.owner, dropped.constraintNames.get(c)!, dropped.name, column, positional ? i + 1 : null, null, null]));
      }
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(30) },
        { name: 'CONSTRAINT_NAME', dataType: oracleVarchar2(30) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(30) },
        { name: 'COLUMN_NAME', dataType: oracleVarchar2(30) },
        { name: 'POSITION', dataType: oracleNumber(10) },
        { name: 'DOMAIN_OWNER', dataType: oracleVarchar2(128) },
        { name: 'DOMAIN_NAME', dataType: oracleVarchar2(128) },
      ],
      rows
    );
  },
});
