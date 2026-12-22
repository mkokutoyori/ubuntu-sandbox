import { col } from './_columns';
import type { ColumnMeta } from '../../engine/executor/ResultSet';
import type { SgaComponentState } from '../memory/SystemGlobalArea';
import type { OracleInstance } from '../OracleInstance';

export const DYNAMIC_COMPONENT_COLUMNS: ColumnMeta[] = [
  col.str('COMPONENT', 64), col.num('CURRENT_SIZE'), col.num('MIN_SIZE'), col.num('MAX_SIZE'), col.num('USER_SPECIFIED_SIZE'),
  col.num('OPER_COUNT'), col.str('LAST_OPER_TYPE', 13), col.str('LAST_OPER_MODE', 9), col.date('LAST_OPER_TIME'), col.num('GRANULE_SIZE'),
];

export function dynamicComponentRow(component: SgaComponentState, granule: number): (string | number | null)[] {
  return [
    component.name, component.current, component.min, component.max, component.userSpecified,
    component.operCount, component.lastOperType, component.lastOperMode, component.lastOperTime?.toISOString() ?? null, granule,
  ];
}

export function staticMemoryRow(name: string, bytes: number, granule: number): (string | number | null)[] {
  return [name, bytes, bytes, bytes, bytes, 0, 'STATIC', null, null, granule];
}

export const RESIZE_OPERATION_COLUMNS: ColumnMeta[] = [
  col.str('COMPONENT', 64), col.str('OPER_TYPE', 13), col.str('OPER_MODE', 9), col.str('PARAMETER', 80),
  col.num('INITIAL_SIZE'), col.num('TARGET_SIZE'), col.num('FINAL_SIZE'), col.str('STATUS', 9), col.date('START_TIME'), col.date('END_TIME'),
];

export function resizeOperationRows(instance: OracleInstance): (string | number | null)[][] {
  return instance.sga.resizeOperations().map(operation => [
    operation.component, operation.operType, operation.operMode, operation.parameter,
    operation.initialSize, operation.targetSize, operation.finalSize, operation.status,
    operation.startTime.toISOString(), operation.endTime.toISOString(),
  ]);
}
