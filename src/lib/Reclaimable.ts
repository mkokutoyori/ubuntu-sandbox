interface Held<T extends object> {
  value: T | null;
}

const KEPT_IN_USE = 4;
const inUse: Held<object>[] = [];

function discard(held: Held<object>): void {
  const known = inUse.indexOf(held);
  if (known >= 0) inUse.splice(known, 1);
}

function keep(held: Held<object>): void {
  if (inUse[inUse.length - 1] === held) return;
  discard(held);
  inUse.push(held);
  if (inUse.length > KEPT_IN_USE) inUse.shift();
}

export function forgetValuesInUse(): void {
  inUse.length = 0;
}

export class Reclaimable<T extends object> {
  private held: WeakRef<Held<T>> | null = null;

  constructor(private readonly build: () => T) {}

  get(): T {
    const current = this.held?.deref();
    if (current?.value) {
      keep(current);
      return current.value;
    }
    const value = this.build();
    const built: Held<T> = { value };
    this.held = new WeakRef(built);
    keep(built);
    return value;
  }

  release(): void {
    const current = this.held?.deref();
    this.held = null;
    if (!current) return;
    current.value = null;
    discard(current);
  }
}
