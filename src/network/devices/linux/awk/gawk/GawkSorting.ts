import { GawkArray } from './GawkArray';
import type { GawkInterpreter } from './GawkInterpreter';
import { GawkFailure, Slot } from './GawkMemory';
import { isNumeric, leadingNumber, numberOf, type Scalar, type Value } from './GawkValues';

interface Element {
  readonly key: string;
  readonly value: Value;
}

type Comparison = (left: Element, right: Element) => number;

const byNumber = (left: number, right: number): number => (left < right ? -1 : left > right ? 1 : left === right ? 0 : Number.isNaN(left) ? (Number.isNaN(right) ? 0 : 1) : -1);

function comparisons(machine: GawkInterpreter): Readonly<Record<string, Comparison>> {
  const { memory } = machine;
  const byKey: Comparison = (left, right) => machine.compareText(left.key, right.key);
  const byType = (left: Element, right: Element): number => {
    if (left.value instanceof GawkArray) return right.value instanceof GawkArray ? 0 : 1;
    if (right.value instanceof GawkArray) return -1;
    const [first, second] = [isNumeric(left.value), isNumeric(right.value)];
    if (first && second) return byNumber(numberOf(left.value), numberOf(right.value));
    if (first !== second) return first ? -1 : 1;
    return machine.compareText(memory.textOf(left.value), memory.textOf(right.value));
  };
  const typed: Comparison = (left, right) => byType(left, right) || byKey(left, right);
  const onScalars = (compare: (left: Scalar, right: Scalar) => number): Comparison => (left, right) => {
    if (left.value instanceof GawkArray || right.value instanceof GawkArray) return typed(left, right);
    return compare(left.value, right.value) || byKey(left, right);
  };
  const text = (value: Scalar): string => memory.textOf(value);
  return {
    '@ind_str_asc': byKey,
    '@ind_num_asc': (left, right) => byNumber(leadingNumber(left.key), leadingNumber(right.key)) || byKey(left, right),
    '@val_str_asc': onScalars((left, right) => machine.compareText(text(left), text(right))),
    '@val_num_asc': onScalars((left, right) => byNumber(numberOf(left), numberOf(right)) || machine.compareText(text(left), text(right))),
    '@val_type_asc': typed,
  };
}

function userComparison(machine: GawkInterpreter, name: string): Comparison {
  if (!/^[A-Za-z_][A-Za-z0-9_:]*$/.test(name)) throw new GawkFailure(`\`${name}' is invalid as a function name`);
  const called = machine.functions.get(name.replace(/^awk::/, ''));
  if (called === undefined) throw new GawkFailure(`sort comparison function \`${name}' is not defined`);
  const { place } = machine;
  return (left, right) => Math.sign(numberOf(machine.invoke(called, [left.key, left.value, right.key, right.value].map((value, at) => Slot.holding(called.parameters[at] ?? '', value)), place)));
}

export function sortedElements(machine: GawkInterpreter, array: GawkArray, order: string | null): Element[] {
  const elements = array.keys().map((key): Element => ({ key, value: array.get(key) ?? '' }));
  if (order === null || order === '' || order === '@unsorted') return elements;
  if (!order.startsWith('@')) return elements.sort(userComparison(machine, order));
  const descends = order.endsWith('_desc');
  const compare = comparisons(machine)[order.replace(/_desc$/, '_asc')];
  if (compare === undefined) throw new GawkFailure(`\`${order}' is invalid as a function name`);
  return elements.sort(descends ? (left, right) => compare(right, left) : compare);
}

export function arrayKeys(machine: GawkInterpreter, array: GawkArray, order: string | null): string[] {
  return sortedElements(machine, array, order).map(({ key }) => key);
}
