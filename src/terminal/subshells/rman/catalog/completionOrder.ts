interface CompletedSet {
  readonly completionTime: number;
  readonly bsKey: number;
}

export function oldestFirst(a: CompletedSet, b: CompletedSet): number {
  return a.completionTime - b.completionTime || a.bsKey - b.bsKey;
}

export function newestFirst(a: CompletedSet, b: CompletedSet): number {
  return oldestFirst(b, a);
}
