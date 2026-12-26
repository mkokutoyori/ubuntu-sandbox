/**
 * DBA_CONSTRAINTS — table constraints, from real storage.
 */

import { col } from './_columns';
import { queryResult } from '../../engine/executor/ResultSet';
import { oracleVarchar2, oracleNumber, oracleDate } from '../../engine/catalog/DataType';
import { registerView } from './registry';
import { hostNowDate } from '../time/OracleHostClock';
import { isValidated, type ConstraintMeta } from '../../engine/storage/BaseStorage';
import { constraintHolder, viewAsHolder, type ConstraintHolder } from '../storage/ConstraintHolders';

const VIEW_CONSTRAINT = 'DEPEND ON VIEW';
const GENERATED_NAME = /^SYS_C\d+$/;

function typeCodeOf(c: ConstraintMeta): string {
  if (c.type === 'PRIMARY_KEY') return 'P';
  if (c.type === 'UNIQUE') return 'U';
  if (c.type === 'FOREIGN_KEY') return 'R';
  return 'C';
}

function searchConditionOf(c: ConstraintMeta): string | null {
  if (c.type === 'CHECK') return c.checkExpression ?? null;
  return c.type === 'NOT_NULL' ? `"${c.columns[0]}" IS NOT NULL` : null;
}

function deleteRuleOf(c: ConstraintMeta): string | null {
  if (c.type !== 'FOREIGN_KEY') return null;
  return c.onDelete === 'CASCADE' ? 'CASCADE' : c.onDelete === 'SET_NULL' ? 'SET NULL' : 'NO ACTION';
}

function referencedKeyOf(c: ConstraintMeta, parent: ConstraintHolder | undefined): ConstraintMeta | undefined {
  if (c.type !== 'FOREIGN_KEY' || !parent) return undefined;
  const wanted = c.refColumns && c.refColumns.length > 0 ? c.refColumns : parent.constraints.find(k => k.type === 'PRIMARY_KEY')?.columns;
  return parent.constraints.find(k => (k.type === 'PRIMARY_KEY' || k.type === 'UNIQUE') && wanted !== undefined && k.columns.join(',') === wanted.join(','));
}

registerView({
  name: 'DBA_CONSTRAINTS',
  comment: 'Constraints',
  query({ storage, catalog }) {
    const rows: (string | number | Date | null)[][] = [];
    const holders = [...storage.getAllTables().map(t => constraintHolder(storage, t.schema, t.name)!), ...storage.getAllViews().filter(v => v.constraints !== undefined).map(viewAsHolder)];
    for (const t of holders) {
      for (const c of t.constraints) {
        const searchCondition = searchConditionOf(c);
        const parent = c.type === 'FOREIGN_KEY' && c.refTable ? constraintHolder(storage, t.schema, c.refTable) : undefined;
        const referenced = referencedKeyOf(c, parent);
        const enabled = c.enabled !== false;
        const indexName = c.indexName ?? c.name;
        const backedByIndex = enabled && (c.type === 'PRIMARY_KEY' || c.type === 'UNIQUE') && storage.getIndexes(t.schema, t.name).some(i => i.name === indexName);
        rows.push([
          t.schema, c.name, typeCodeOf(c), t.name, searchCondition, searchCondition,
          referenced && parent ? parent.schema : null, referenced?.name ?? null,
          null, null, null,
          deleteRuleOf(c), enabled ? 'ENABLED' : 'DISABLED',
          c.deferrable ? 'DEFERRABLE' : 'NOT DEFERRABLE', c.initiallyDeferred ? 'DEFERRED' : 'IMMEDIATE',
          isValidated(c) ? 'VALIDATED' : 'NOT VALIDATED',
          (c.generated ?? GENERATED_NAME.test(c.name)) ? 'GENERATED NAME' : 'USER NAME',
          null, c.rely ? 'RELY' : null, null, c.lastChange ?? hostNowDate(),
          backedByIndex ? c.indexOwner ?? t.schema : null, backedByIndex ? indexName : null, null, t.kind === 'VIEW' || parent?.kind === 'VIEW' ? VIEW_CONSTRAINT : null, null,
        ]);
      }
    }
    for (const table of storage.getAllTables()) {
      for (const { keyName } of table.nestedColumns ?? []) {
        rows.push([
          table.schema, keyName, 'U', table.name, null, null, null, null, null, null, null, null, 'ENABLED', 'NOT DEFERRABLE', 'IMMEDIATE', 'VALIDATED', 'GENERATED NAME',
          null, null, null, hostNowDate(), table.schema, keyName, null, null, null,
        ]);
      }
    }
    for (const dropped of catalog.recycledTables()) {
      for (const [c, name] of dropped.constraintNames) {
        const backing = dropped.backingIndexNames.get(c);
        const searchCondition = searchConditionOf(c);
        const enabled = c.enabled !== false;
        rows.push([
          dropped.owner, name, typeCodeOf(c), dropped.name, searchCondition, searchCondition,
          null, null, null, null, null,
          deleteRuleOf(c), enabled ? 'ENABLED' : 'DISABLED',
          c.deferrable ? 'DEFERRABLE' : 'NOT DEFERRABLE', c.initiallyDeferred ? 'DEFERRED' : 'IMMEDIATE',
          isValidated(c) ? 'VALIDATED' : 'NOT VALIDATED',
          (c.generated ?? GENERATED_NAME.test(c.name)) ? 'GENERATED NAME' : 'USER NAME',
          null, c.rely ? 'RELY' : null, null, c.lastChange ?? hostNowDate(), backing === undefined ? null : c.indexOwner ?? dropped.owner, backing ?? null, null, null, null,
        ]);
      }
    }
    for (const v of storage.getAllViews()) {
      if (v.constraintName === undefined) continue;
      rows.push([
        v.schema, v.constraintName, v.withReadOnly ? 'O' : 'V', v.name, null, null, null, null, null, null, null, null, 'ENABLED',
        'NOT DEFERRABLE', 'IMMEDIATE', 'NOT VALIDATED', /^SYS_C\d+$/.test(v.constraintName) ? 'GENERATED NAME' : 'USER NAME',
        null, null, null, hostNowDate(), null, null, null, null, null,
      ]);
    }
    return queryResult(
      [
        { name: 'OWNER', dataType: oracleVarchar2(128) },
        { name: 'CONSTRAINT_NAME', dataType: oracleVarchar2(128) },
        { name: 'CONSTRAINT_TYPE', dataType: oracleVarchar2(1) },
        { name: 'TABLE_NAME', dataType: oracleVarchar2(128) },
        col.long('SEARCH_CONDITION'),
        { name: 'SEARCH_CONDITION_VC', dataType: oracleVarchar2(4000) },
        { name: 'R_OWNER', dataType: oracleVarchar2(128) },
        { name: 'R_CONSTRAINT_NAME', dataType: oracleVarchar2(128) },
        { name: 'DOMAIN_OWNER', dataType: oracleVarchar2(128) },
        { name: 'DOMAIN_NAME', dataType: oracleVarchar2(128) },
        { name: 'DOMAIN_CONSTRAINT_NAME', dataType: oracleVarchar2(128) },
        { name: 'DELETE_RULE', dataType: oracleVarchar2(9) },
        { name: 'STATUS', dataType: oracleVarchar2(8) },
        { name: 'DEFERRABLE', dataType: oracleVarchar2(14) },
        { name: 'DEFERRED', dataType: oracleVarchar2(9) },
        { name: 'VALIDATED', dataType: oracleVarchar2(13) },
        { name: 'GENERATED', dataType: oracleVarchar2(14) },
        { name: 'BAD', dataType: oracleVarchar2(3) },
        { name: 'RELY', dataType: oracleVarchar2(4) },
        { name: 'PRECHECK', dataType: oracleVarchar2(7) },
        { name: 'LAST_CHANGE', dataType: oracleDate() },
        { name: 'INDEX_OWNER', dataType: oracleVarchar2(128) },
        { name: 'INDEX_NAME', dataType: oracleVarchar2(128) },
        { name: 'INVALID', dataType: oracleVarchar2(7) },
        { name: 'VIEW_RELATED', dataType: oracleVarchar2(14) },
        { name: 'ORIGIN_CON_ID', dataType: oracleNumber() },
      ],
      rows
    );
  },
});
