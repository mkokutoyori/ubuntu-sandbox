export type Eventual<T> = T | Promise<T>;

export function whenReady<T, U>(value: Eventual<T>, next: (value: T) => Eventual<U>): Eventual<U> {
  return value instanceof Promise ? value.then(next) : next(value);
}

export function inSequence<T>(items: readonly T[], step: (item: T) => Eventual<boolean>): Eventual<boolean> {
  const from = (index: number): Eventual<boolean> => (index >= items.length ? true
    : whenReady(step(items[index]), (goesOn) => (goesOn ? from(index + 1) : false)));
  return from(0);
}
