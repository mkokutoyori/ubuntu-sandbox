export type MultisetOperation = 'UNION' | 'INTERSECT' | 'EXCEPT';
export type Identical<T> = (left: T, right: T) => boolean;

export function withoutRepeats<T>(values: readonly T[], identical: Identical<T>): T[] {
  const kept: T[] = [];
  for (const value of values) if (!kept.some(other => identical(value, other))) kept.push(value);
  return kept;
}

export function combinedElements<T>(operation: MultisetOperation, distinct: boolean, left: readonly T[], right: readonly T[], identical: Identical<T>): T[] {
  const unmatched = [...right];
  const takeMatch = (value: T): boolean => {
    const at = unmatched.findIndex(candidate => identical(value, candidate));
    if (at < 0) return false;
    if (!distinct) unmatched.splice(at, 1);
    return true;
  };
  const kept = operation === 'UNION' ? [...left, ...right]
    : left.filter(value => takeMatch(value) === (operation === 'INTERSECT'));
  return distinct ? withoutRepeats(kept, identical) : kept;
}

export function containsElement<T>(values: readonly T[], wanted: T, equal: (left: T, right: T) => boolean | null): boolean | null {
  const outcomes = values.map(value => equal(value, wanted));
  if (outcomes.includes(true)) return true;
  return outcomes.includes(null) ? null : false;
}

export function includesElements<T>(outer: readonly T[], inner: readonly T[], identical: Identical<T>): boolean | null {
  if (inner.length > outer.length) return false;
  const known = outer.filter(value => value !== null);
  const unknowns = outer.length - known.length;
  const wanted = inner.filter(value => value !== null);
  let missing = 0;
  for (const value of wanted) {
    const at = known.findIndex(candidate => identical(value, candidate));
    if (at >= 0) known.splice(at, 1); else missing += 1;
  }
  if (missing > unknowns) return false;
  return missing > 0 || wanted.length < inner.length ? null : true;
}

export function sameElements<T>(left: readonly T[], right: readonly T[], identical: Identical<T>): boolean | null {
  return left.length === right.length ? includesElements(right, left, identical) : false;
}
