const KEPT_IN_USE = 4;
const inUse: object[] = [];

function keep(value: object): void {
  if (inUse[inUse.length - 1] === value) return;
  const known = inUse.indexOf(value);
  if (known >= 0) inUse.splice(known, 1);
  inUse.push(value);
  if (inUse.length > KEPT_IN_USE) inUse.shift();
}

export function forgetValuesInUse(): void {
  inUse.length = 0;
}

export class Reclaimable<T extends object> {
  private held: WeakRef<T> | null = null;

  constructor(private readonly build: () => T) {}

  get(): T {
    const current = this.held?.deref() ?? this.build();
    if (this.held?.deref() !== current) this.held = new WeakRef(current);
    keep(current);
    return current;
  }
}
