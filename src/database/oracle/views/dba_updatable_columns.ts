/**
 * DBA_UPDATABLE_COLUMNS — which columns of a view accept INSERT, UPDATE and DELETE.
 */

import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2 } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { classifyViewForDml, classifyJoinView, keyPreservedAliasesOf } from './UpdatableView';
import type { SelectStatement } from '../../engine/parser/ASTNode';
import { isAggregateFunction } from '../functions/aggregateFunctions';


function hasAggregate(query: SelectStatement): boolean {
  const visit = (node: unknown): boolean => {
    if (Array.isArray(node)) return node.some(visit);
    if (!node || typeof node !== 'object') return false;
    const record = node as Record<string, unknown>;
    if (record.type === 'FunctionCall' && !record.over && isAggregateFunction(String(record.name))) return true;
    if (record.type === 'SubqueryExpr' || record.type === 'SelectStatement') return false;
    return Object.values(record).some(visit);
  };
  return query.columns.some(item => visit(item.expr));
}

registerView({
  name: 'DBA_UPDATABLE_COLUMNS',
  comment: 'Updatable columns of tables and views',
  query({ storage }) {
    const rows: string[][] = [];
    for (const table of storage.getAllTables()) {
      for (const column of table.columns) rows.push([table.schema, table.name, column.name, 'YES', 'YES', 'YES']);
    }
    for (const view of storage.getAllViews()) {
      const classification = classifyViewForDml(view, hasAggregate);
      const join = classifyJoinView(view, hasAggregate);
      const preserved = join === null ? new Set<string>() : keyPreservedAliasesOf(join, view.schema, (owner, table) => storage.getTableMeta(owner, table));
      (view.columns ?? []).forEach((column, index) => {
        const allowed = join !== null ? (preserved.has(join.columns[index]?.alias ?? '') ? 'YES' : 'NO') : classification.kind === 'UPDATABLE' && classification.view.baseColumns[index] !== null ? 'YES' : 'NO';
        rows.push([view.schema, view.name, column, allowed, allowed, allowed]);
      });
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        { name: 'COLUMN_NAME', dataType: oracleVarchar2(128) },
        { name: 'UPDATABLE', dataType: oracleVarchar2(3) },
        { name: 'INSERTABLE', dataType: oracleVarchar2(3) },
        { name: 'DELETABLE', dataType: oracleVarchar2(3) },
      ],
      rows
    );
  },
});
