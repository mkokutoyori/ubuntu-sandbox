/**
 * ConstraintValidator — row-level integrity enforcement for DML.
 *
 * Owns the Oracle constraint semantics that previously lived inside the
 * executor: NOT NULL / PRIMARY KEY (ORA-01400), UNIQUE (ORA-00001),
 * FOREIGN KEY parent lookup (ORA-02291), CHECK (ORA-02290), column data
 * types (ORA-12899 / ORA-01438), and DELETE-side referential actions
 * (ON DELETE CASCADE / SET NULL, else ORA-02292).
 *
 * CHECK expressions are parsed once per distinct expression and cached —
 * the executor used to instantiate a fresh lexer + parser for every row
 * of every INSERT/UPDATE.
 */

import { indexOwnerOf } from '../../engine/storage/BaseStorage';
import type { IndexedKeys } from '../indexes/IndexedExpression';
import type { BaseStorage, CellValue, StorageRow, TableMeta, ColumnMeta, ConstraintMeta } from '../../engine/storage/BaseStorage';
import type { Expression, SelectStatement } from '../../engine/parser/ASTNode';
import { OracleError } from '../../engine/types/DatabaseError';
import { invalidNumber, oracleFailure } from '../OracleFailure';
import { checkReference, type PendingReferences } from './PendingReferences';
import { uniqueViolation } from './UniqueViolation';
import { ORACLE_ERRORS } from '../OracleConfig';
import { OracleLexer } from '../OracleLexer';
import { OracleParser } from '../OracleParser';
import { compareValues } from '../functions/valueUtils';
import { roundNumber } from '../functions/numericFunctions';
import { withFractionalPrecision } from '../time/OracleTimeZone';
import { binaryFloatingAsNumber, parseBinaryFloating, toBinaryFloating } from '../functions/binaryFloating';

/** Condition evaluator supplied by the executor (full expression machinery). */
export type ConditionEvaluator = (
  condition: Expression,
  row: StorageRow,
  columns: ColumnMeta[],
) => boolean;

/** Parsed CHECK predicates, keyed by their source text. `null` = unparseable. */
const checkExpressionCache = new Map<string, Expression | null>();
const CHECK_CACHE_MAX = 512;

export function conditionWrittenAs(checkExpression: string): Expression | null {
  if (checkExpressionCache.has(checkExpression)) {
    return checkExpressionCache.get(checkExpression) ?? null;
  }
  let where: Expression | null = null;
  try {
    const tokens = new OracleLexer().tokenize(`SELECT 1 FROM DUAL WHERE ${checkExpression}`);
    const stmt = new OracleParser().parse(tokens) as SelectStatement;
    where = stmt.where ?? null;
  } catch {
    where = null; // unparseable CHECK — skip validation, matching legacy behaviour
  }
  if (checkExpressionCache.size >= CHECK_CACHE_MAX) {
    const oldest = checkExpressionCache.keys().next().value;
    if (oldest !== undefined) checkExpressionCache.delete(oldest);
  }
  checkExpressionCache.set(checkExpression, where);
  return where;
}

const EVALUATION_ORDER: readonly { readonly covers: (type: string) => boolean; readonly newestFirst: boolean }[] = [
  { covers: type => type === 'CHECK', newestFirst: true },
  { covers: type => type === 'PRIMARY_KEY', newestFirst: false },
  { covers: type => type !== 'CHECK' && type !== 'PRIMARY_KEY' && type !== 'FOREIGN_KEY', newestFirst: false },
  { covers: type => type === 'FOREIGN_KEY', newestFirst: true },
];

function inEvaluationOrder(constraints: readonly ConstraintMeta[]): readonly ConstraintMeta[] {
  if (constraints.length < 2) return constraints;
  return EVALUATION_ORDER.flatMap(({ covers, newestFirst }) => {
    const covered = constraints.filter(constraint => covers(constraint.type));
    return newestFirst ? covered.reverse() : covered;
  });
}

export interface ParentRemoval {
  deleteChildren(schema: string, table: string, matches: (row: StorageRow) => boolean, pending: PendingReferences | undefined): void;
  updateChildren(schema: string, table: string, columns: readonly string[], matches: (row: StorageRow) => boolean, changed: (row: StorageRow) => StorageRow): void;
}

export function valueTooLarge(column: readonly string[], actual: number, maximum: number): OracleError {
  return oracleFailure(ORACLE_ERRORS.ORA_12899, column.map(part => `"${part}"`).join('.'), String(actual), String(maximum));
}

export class ConstraintValidator {
  constructor(
    private readonly storage: BaseStorage,
    private readonly evaluateCondition: ConditionEvaluator,
    private readonly parentRemoval: ParentRemoval,
    private readonly indexedKeys: IndexedKeys,
  ) {}

  /**
   * Validate one row against the table's declared constraints.
   * @param excludeRow For UPDATE: the pre-update row excluded from uniqueness checks.
   */
  validateConstraints(
    schema: string,
    tableName: string,
    tableMeta: TableMeta,
    row: StorageRow,
    excludeRow?: StorageRow,
    isDeferred?: (c: ConstraintMeta) => boolean,
    pending?: PendingReferences,
  ): void {
    for (const constraint of tableMeta.constraints) {
      if (constraint.enabled === false) continue;
      if (constraint.type === 'NOT_NULL' || constraint.type === 'PRIMARY_KEY') {
        for (const colName of constraint.columns) {
          const colIdx = tableMeta.columns.findIndex(c => c.name === colName);
          if (colIdx >= 0 && row[colIdx] === null && !(constraint.validated === false && excludeRow !== undefined && excludeRow[colIdx] === null)) {
            throw excludeRow !== undefined
              ? new OracleError(1407, `cannot update ("${schema}"."${tableName}"."${colName}") to NULL`)
              : new OracleError(1400, `cannot insert NULL into ("${schema}"."${tableName}"."${colName}")`);
          }
        }
      }
    }
    for (const constraint of inEvaluationOrder(tableMeta.constraints)) {
      if (constraint.enabled === false) continue;
      if ((constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') && !isDeferred?.(constraint)) {
        this.assertUniqueKey(schema, tableName, tableMeta, constraint.columns, constraint.name, row, excludeRow);
      }
      if (constraint.type === 'FOREIGN_KEY' && constraint.refTable && constraint.refColumns) {
        if (isDeferred?.(constraint)) continue;
        checkReference(pending, () => {
          if (!this.isForeignKeySatisfied(schema, tableMeta, constraint, row)) throw oracleFailure(ORACLE_ERRORS.ORA_02291, `${schema}.${constraint.name}`);
        });
      }
      // CHECK constraint — parsed once per expression, evaluated per row.
      if (constraint.type === 'CHECK' && constraint.checkExpression && !isDeferred?.(constraint)) {
        const where = conditionWrittenAs(constraint.checkExpression);
        if (!where) continue;
        try {
          if (!this.evaluateCondition(where, row, tableMeta.columns)) {
            throw new OracleError(2290, `check constraint (${schema}.${constraint.name}) violated`);
          }
        } catch (e) {
          if (e instanceof OracleError && e.code !== 'ORA-00904') throw e;
        }
      }
    }
  }

  validateUniqueIndexes(
    schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow, excludeRow?: StorageRow,
  ): void {
    this.refuseRepeatedExpressions(schema, tableName, tableMeta, row, excludeRow);
    const backsConstraint = (owner: string, name: string): boolean => tableMeta.constraints.some(c => c.enabled !== false
      && ((c.name === name && owner === schema) || ((c.indexName ?? c.name) === name && (c.indexOwner ?? schema) === owner)));
    for (const index of this.storage.getIndexes(schema, tableName)) {
      if (!index.unique || backsConstraint(indexOwnerOf(index, schema), index.name) || index.expressions?.some(e => e != null)) continue;
      if (index.unusable === true) {
        throw new OracleError(1502, `index '${indexOwnerOf(index, schema)}.${index.name}' or partition of such index is in unusable state`);
      }
      this.assertUniqueKey(schema, tableName, tableMeta, index.columns, index.name, row, excludeRow, indexOwnerOf(index, schema));
    }
  }

  private refuseRepeatedExpressions(schema: string, tableName: string, table: TableMeta, row: StorageRow, excluded?: StorageRow): void {
    for (const index of this.storage.getIndexes(schema, tableName)) {
      if (!index.expressions?.some(expression => expression != null)) continue;
      const key = this.indexedKeys.keyOf(index, table, row);
      if (!index.unique || key.every(value => value === null)) continue;
      const repeated = this.storage.getRows(schema, tableName).some(existing => existing !== excluded
        && this.indexedKeys.keyOf(index, table, existing).every((value, position) => compareValues(value, key[position]) === 0));
      if (repeated) throw uniqueViolation(indexOwnerOf(index, schema), index.name);
    }
  }

  private assertUniqueKey(
    schema: string, tableName: string, tableMeta: TableMeta, columns: readonly string[], name: string,
    row: StorageRow, excludeRow?: StorageRow, keyOwner = schema,
  ): void {
    const colIndexes = columns.map(cn => tableMeta.columns.findIndex(c => c.name === cn));
    const newKey = colIndexes.map(i => row[i]);
    if (newKey.every(v => v === null)) return;
    const candidates = this.storage.findRowsByKey(schema, tableName, colIndexes, newKey)
      ?? this.storage.getRows(schema, tableName);
    for (const existing of candidates) {
      if (excludeRow && existing === excludeRow) continue;
      const existingKey = colIndexes.map(i => existing[i]);
      if (newKey.every((v, i) => compareValues(v, existingKey[i]) === 0)) {
        throw uniqueViolation(keyOwner, name);
      }
    }
  }

  private isForeignKeySatisfied(
    schema: string, tableMeta: TableMeta, constraint: ConstraintMeta, row: StorageRow,
  ): boolean {
    if (!constraint.refTable || !constraint.refColumns) return true;
    const colIndexes = constraint.columns.map(cn => tableMeta.columns.findIndex(c => c.name === cn));
    const fkValues = colIndexes.map(i => row[i]);
    if (fkValues.some(v => v === null)) return true; // NULL FK is allowed
    const refSchema = schema; // FK references are within the same schema by default
    const refTable = constraint.refTable;
    if (!this.storage.tableExists(refSchema, refTable)) return true;
    const refMeta = this.storage.getTableMeta(refSchema, refTable)!;
    const refColIndexes = constraint.refColumns.map(cn => refMeta.columns.findIndex(c => c.name === cn));
    if (refMeta === tableMeta && refColIndexes.every((ri, i) => ri >= 0 && compareValues(row[ri], fkValues[i]) === 0)) return true;
    const parentRows = this.storage.findRowsByKey(refSchema, refTable, refColIndexes, fkValues)
      ?? this.storage.getRows(refSchema, refTable);
    return parentRows.some(pRow =>
      refColIndexes.every((ri, i) => ri >= 0 && compareValues(pRow[ri], fkValues[i]) === 0));
  }

  findDeferredViolation(select: (c: ConstraintMeta) => boolean): { code: number; text: string } | null {
    for (const schema of this.storage.getSchemas()) {
      for (const tableName of this.storage.getTableNames(schema)) {
        const meta = this.storage.getTableMeta(schema, tableName);
        if (!meta) continue;
        for (const constraint of meta.constraints) {
          if (constraint.enabled === false || !select(constraint)) continue;
          for (const row of this.storage.getRows(schema, tableName)) {
            const violation = this.violationOf(schema, tableName, meta, constraint, row);
            if (violation) return violation;
          }
        }
      }
    }
    return null;
  }

  private violationOf(
    schema: string, tableName: string, meta: TableMeta, constraint: ConstraintMeta, row: StorageRow,
  ): { code: number; text: string } | null {
    if (constraint.type === 'FOREIGN_KEY') {
      return this.isForeignKeySatisfied(schema, meta, constraint, row)
        ? null : { code: 2291, text: `integrity constraint (${schema}.${constraint.name}) violated - parent key not found` };
    }
    if (constraint.type === 'CHECK' && constraint.checkExpression) {
      const where = conditionWrittenAs(constraint.checkExpression);
      try {
        return where && !this.evaluateCondition(where, row, meta.columns)
          ? { code: 2290, text: `check constraint (${schema}.${constraint.name}) violated` } : null;
      } catch {
        return null;
      }
    }
    if (constraint.type === 'PRIMARY_KEY' || constraint.type === 'UNIQUE') {
      try {
        this.assertUniqueKey(schema, tableName, meta, constraint.columns, constraint.name, row, row);
      } catch {
        return { code: 1, text: `unique constraint (${schema}.${constraint.name}) violated` };
      }
    }
    return null;
  }

  /** Validate data type constraints (VARCHAR2 length, NUMBER precision/scale). */
  validateDataTypes(schema: string, tableName: string, tableMeta: TableMeta, row: StorageRow): void {
    for (let i = 0; i < tableMeta.columns.length; i++) {
      const col = tableMeta.columns[i];
      let val = row[i];
      if (val === null) continue;

      const dt = col.dataType;
      const typeName = (typeof dt === 'string' ? dt : dt.name)?.toUpperCase();

      if (typeName === 'BINARY_DOUBLE' || typeName === 'BINARY_FLOAT') {
        const converted = typeof val === 'number' ? toBinaryFloating(val, typeName) : parseBinaryFloating(String(val), typeName);
        if (converted === undefined) throw invalidNumber();
        row[i] = converted;
        continue;
      }

      if (typeName === 'NUMBER' && typeof val === 'number') {
        val = binaryFloatingAsNumber(val);
        row[i] = val;
      }

      if (typeName === 'NUMBER' && typeof val === 'string') {
        const converted = val.trim() === '' ? Number.NaN : Number(val.trim());
        if (Number.isNaN(converted)) throw invalidNumber();
        val = binaryFloatingAsNumber(converted);
        row[i] = val;
      }

      // VARCHAR2/CHAR length enforcement (ORA-12899)
      if ((typeName === 'VARCHAR2' || typeName === 'NVARCHAR2' || typeName === 'CHAR' || typeName === 'NCHAR') && typeof dt !== 'string') {
        const maxLen = dt.precision;
        if (maxLen != null && maxLen > 0) {
          const strVal = String(val);
          if (strVal.length > maxLen) {
            throw valueTooLarge([schema, tableName, col.name], strVal.length, maxLen);
          }
          if (typeName === 'CHAR' || typeName === 'NCHAR') row[i] = strVal.padEnd(maxLen);
        }
      }

      if (typeName.startsWith('TIMESTAMP') && typeof dt !== 'string' && typeof val === 'string') row[i] = withFractionalPrecision(val, dt.precision ?? undefined);

      if (typeName === 'RAW' && typeof dt !== 'string') {
        if (typeof val === 'string' && !/^[0-9A-Fa-f]*$/.test(val)) throw oracleFailure(ORACLE_ERRORS.ORA_01465);
        const bytes = Math.ceil(String(val).length / 2);
        if (dt.precision != null && dt.precision > 0 && bytes > dt.precision) {
          throw valueTooLarge([schema, tableName, col.name], bytes, dt.precision);
        }
      }

      if (typeName === 'NUMBER' && typeof dt !== 'string' && typeof val === 'number') {
        const precision = dt.precision;
        const scale = dt.scale ?? 0;
        if (precision != null && precision > 0 || dt.scale != null) {
          const rounded = roundNumber(val, scale);
          if (precision != null && precision > 0 && Math.abs(rounded) >= 10 ** (precision - scale)) {
            throw oracleFailure(ORACLE_ERRORS.ORA_01438).about(col.name);
          }
          row[i] = rounded;
        }
      }
    }
  }

  /**
   * Enforce DELETE-side referential integrity for one parent row: apply
   * ON DELETE CASCADE / SET NULL actions, otherwise raise ORA-02292 when a
   * child row still references the key.
   */
  private referencingForeignKeys(schema: string, tableName: string, includingItself = false): Array<{ childTableName: string; childMeta: TableMeta; constraint: ConstraintMeta }> {
    const found: Array<{ childTableName: string; childMeta: TableMeta; constraint: ConstraintMeta }> = [];
    for (const childTableName of this.storage.getTableNames(schema)) {
      if (childTableName === tableName && !includingItself) continue;
      const childMeta = this.storage.getTableMeta(schema, childTableName);
      if (!childMeta) continue;
      for (const constraint of childMeta.constraints) {
        if (constraint.type === 'FOREIGN_KEY' && constraint.enabled !== false && constraint.refTable === tableName && constraint.refColumns) found.push({ childTableName, childMeta, constraint });
      }
    }
    return found;
  }

  cascadedTables(schema: string, tableName: string): string[] {
    return [...new Set([...this.referencingForeignKeys(schema, tableName)].filter(({ constraint }) => constraint.onDelete === 'CASCADE').map(({ childTableName }) => childTableName))];
  }

  validateDeleteForeignKeys(schema: string, tableName: string, row: StorageRow, pending?: PendingReferences): void {
    const tableMeta = this.storage.getTableMeta(schema, tableName);
    if (!tableMeta) return;
    for (const { childTableName, childMeta, constraint } of this.referencingForeignKeys(schema, tableName, pending !== undefined)) {
      const refColIndexes = constraint.refColumns!.map(cn => tableMeta.columns.findIndex(c => c.name === cn));
      const parentKey = refColIndexes.map(i => i >= 0 ? row[i] : null);
      if (parentKey.some(v => v === null)) continue;
      const childColIndexes = constraint.columns.map(cn => childMeta.columns.findIndex(c => c.name === cn));
      const matchesParentKey = (cRow: StorageRow): boolean =>
        childColIndexes.every((ci, i) => ci >= 0 && compareValues(cRow[ci], parentKey[i]) === 0);
      const childRows = this.storage.getRows(schema, childTableName);
      if (constraint.onDelete !== 'SET_NULL' && !childRows.some(matchesParentKey)) continue;
      const removeReferences = (removal: () => void): void => {
        if (childTableName === tableName) pending?.addCascade(removal);
        else removal();
      };
      if (constraint.onDelete === 'CASCADE') {
        removeReferences(() => this.parentRemoval.deleteChildren(schema, childTableName, matchesParentKey, pending));
      } else if (constraint.onDelete === 'SET_NULL') {
        removeReferences(() => this.parentRemoval.updateChildren(schema, childTableName, constraint.columns, matchesParentKey,
          cRow => {
            const newRow = [...cRow];
            childColIndexes.forEach(ci => { if (ci >= 0) newRow[ci] = null; });
            return newRow;
          }));
      } else {
        checkReference(pending, () => this.requireNoOrphan(schema, constraint, { table: tableName, columns: refColIndexes, key: parentKey }, childTableName, matchesParentKey, pending !== undefined));
      }
    }
  }

  private requireNoOrphan(
    schema: string, constraint: ConstraintMeta, parent: { table: string; columns: readonly number[]; key: readonly CellValue[] },
    childTable: string, references: (row: StorageRow) => boolean, applied: boolean,
  ): void {
    if (!this.storage.getRows(schema, childTable).some(references)) return;
    const holdsKey = (row: StorageRow): boolean => parent.columns.every((column, at) => compareValues(row[column], parent.key[at]) === 0);
    if (applied && (this.storage.findRowsByKey(schema, parent.table, [...parent.columns], [...parent.key]) ?? this.storage.getRows(schema, parent.table)).some(holdsKey)) return;
    throw oracleFailure(ORACLE_ERRORS.ORA_02292, `${schema}.${constraint.name}`);
  }

  validateParentKeyUpdate(schema: string, tableName: string, oldRow: StorageRow, newRow: StorageRow, pending?: PendingReferences): void {
    const tableMeta = this.storage.getTableMeta(schema, tableName);
    if (!tableMeta) return;
    const keyChanged = tableMeta.constraints.some(key => (key.type === 'PRIMARY_KEY' || key.type === 'UNIQUE')
      && key.columns.some(name => {
        const at = tableMeta.columns.findIndex(c => c.name === name);
        return at >= 0 && compareValues(oldRow[at], newRow[at]) !== 0;
      }));
    if (!keyChanged) return;
    for (const { childTableName, childMeta, constraint } of this.referencingForeignKeys(schema, tableName, pending !== undefined)) {
      const refColIndexes = constraint.refColumns!.map(cn => tableMeta.columns.findIndex(c => c.name === cn));
      if (refColIndexes.every(i => i < 0 || compareValues(oldRow[i], newRow[i]) === 0)) continue;
      const oldKey = refColIndexes.map(i => i >= 0 ? oldRow[i] : null);
      if (oldKey.some(v => v === null)) continue;
      const childColIndexes = constraint.columns.map(cn => childMeta.columns.findIndex(c => c.name === cn));
      const references = (childRow: StorageRow): boolean => childColIndexes.every((ci, i) => ci >= 0 && compareValues(childRow[ci], oldKey[i]) === 0);
      if (!this.storage.getRows(schema, childTableName).some(references)) continue;
      checkReference(pending, () => this.requireNoOrphan(schema, constraint, { table: tableName, columns: refColIndexes, key: oldKey }, childTableName, references, pending !== undefined));
    }
  }
}
