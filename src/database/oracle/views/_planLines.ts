import type { OracleInstance } from '../OracleInstance';
import { cursorFilter, hasNoCost, hasNoEstimate } from '../plan/ExecutionPlan';
import { col } from './_columns';
import type { OracleRuntimeState } from './OracleRuntimeState';

export const PLAN_LINE_COLUMNS = [
  col.str('SQL_ID', 13),
  col.num('PLAN_HASH_VALUE'),
  col.num('CHILD_NUMBER'),
  col.num('ID'),
  col.num('PARENT_ID'),
  col.num('POSITION'),
  col.num('DEPTH'),
  col.str('OPERATION', 30),
  col.str('OPTIONS', 30),
  col.str('OBJECT_OWNER', 128),
  col.str('OBJECT_NAME', 128),
  col.str('OBJECT_TYPE', 30),
  col.num('COST'),
  col.num('CARDINALITY'),
  col.num('BYTES'),
  col.num('CPU_COST'),
  col.num('IO_COST'),
  col.str('ACCESS_PREDICATES', 4000),
  col.str('FILTER_PREDICATES', 4000),
  col.str('PROJECTION', 4000),
  col.str('OBJECT_ALIAS', 261),
];

export function planLineRows(instance: OracleInstance, runtime: OracleRuntimeState): (string | number | null)[][] {
  return instance.planCache.list().filter(plan => runtime.sqlCache.has(plan.sqlId)).flatMap(plan => plan.nodes.map(node => [
    plan.sqlId, plan.planHashValue, 0,
    node.id, node.parentId, node.position, node.depth,
    node.operation, node.options,
    node.objectOwner, node.objectName, node.objectType,
    hasNoCost(node) ? null : node.cost, hasNoEstimate(node) ? null : node.cardinality, hasNoEstimate(node) ? null : node.bytes,
    node.cpuCost, node.ioCost,
    node.accessPredicates, cursorFilter(node.filterPredicates), node.projection,
    node.objectAlias,
  ]));
}
