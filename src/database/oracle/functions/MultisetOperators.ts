import type { CellValue } from '../../engine/storage/BaseStorage';
import { ORACLE_ERRORS } from '../OracleConfig';
import { oracleFailureAt } from '../OracleFailure';
import { combinedElements, containsElement, includesElements, sameElements, withoutRepeats, type MultisetOperation } from './Multiset';
import { asTypeInstance, TypeInstance, typeInstanceCell } from './TypeInstance';

export type CompareScalars = (left: CellValue, right: CellValue) => number;

export const MULTISET_CONDITIONS: ReadonlySet<string> = new Set(['MEMBER OF', 'SUBMULTISET OF']);
export const COLLECTION_TESTS: ReadonlySet<string> = new Set(['IS EMPTY', 'IS A SET']);
export const MULTISET_FUNCTIONS: ReadonlySet<string> = new Set(['CARDINALITY', 'SET', 'POWERMULTISET', 'POWERMULTISET_BY_CARDINALITY']);

export const COLLECTED_TYPE_NAME = '';

export function qualifiedTypeName(instance: TypeInstance): string {
  if (instance.typeName === COLLECTED_TYPE_NAME) return 'ANYDATA';
  return instance.owner === '' ? instance.typeName : `${instance.owner}.${instance.typeName}`;
}

export function typeOfCell(value: CellValue): string {
  const instance = asTypeInstance(value);
  return instance !== null ? qualifiedTypeName(instance) : typeof value === 'number' ? 'NUMBER' : 'CHAR';
}

export function nestedTableAt(value: CellValue, position: number | undefined): TypeInstance | null {
  if (value === null) return null;
  const instance = asTypeInstance(value);
  if (instance === null || instance.kind !== 'NESTED TABLE' || instance.typeName === COLLECTED_TYPE_NAME) throw oracleFailureAt(position, ORACLE_ERRORS.ORA_00932, 'UDT', typeOfCell(value));
  return instance;
}

const withElements = (collection: TypeInstance, values: readonly unknown[]): CellValue => typeInstanceCell(collection.holding(values));

export class MultisetOperators {
  constructor(private readonly compare: CompareScalars) {}

  combined(operation: MultisetOperation, distinct: boolean, left: TypeInstance, right: TypeInstance): CellValue {
    return withElements(left, combinedElements(operation, distinct, left.values, right.values, this.identical));
  }

  distinctElements(collection: TypeInstance): CellValue {
    return withElements(collection, withoutRepeats(collection.values, this.identical));
  }

  submultisets(collection: TypeInstance, cardinality: number | null): CellValue {
    const { values } = collection;
    const found: CellValue[] = [];
    for (let mask = 1; mask < 2 ** values.length; mask += 1) {
      const chosen = values.filter((_value, index) => Math.floor(mask / 2 ** index) % 2 === 1);
      if (cardinality === null || chosen.length === cardinality) found.push(withElements(collection, chosen));
    }
    return typeInstanceCell(new TypeInstance('', 'POWERMULTISET', 'NESTED TABLE', [], found));
  }

  isSet(collection: TypeInstance): boolean {
    return withoutRepeats(collection.values, this.identical).length === collection.values.length;
  }

  contains(collection: TypeInstance, wanted: CellValue): boolean | null {
    return containsElement(collection.values as readonly CellValue[], wanted, (left, right) => this.equal(left, right));
  }

  includes(outer: TypeInstance, inner: TypeInstance): boolean | null {
    return includesElements(outer.values, inner.values, this.identical);
  }

  equal(left: CellValue, right: CellValue): boolean | null {
    if (left === null || right === null) return null;
    const [first, second] = [asTypeInstance(left), asTypeInstance(right)];
    if (first === null || second === null) return this.compare(left, right) === 0;
    if (first.kind !== 'OBJECT') return sameElements(first.values, second.values, this.identical);
    const outcomes = first.values.map((value, index) => this.equal(value as CellValue, second.values[index] as CellValue));
    if (outcomes.includes(false)) return false;
    return outcomes.includes(null) ? null : true;
  }

  private readonly identical = (left: unknown, right: unknown): boolean => {
    if (left === null || right === null) return left === right;
    const [first, second] = [asTypeInstance(left), asTypeInstance(right)];
    if (first === null || second === null) return this.compare(left as CellValue, right as CellValue) === 0;
    return first.values.length === second.values.length && first.values.every((value, index) => this.identical(value, second.values[index]));
  };
}
