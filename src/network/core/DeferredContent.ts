export interface ContentHolder {
  content: string;
  size: number;
}

const pending = new WeakMap<ContentHolder, () => string>();

export function isContentDeferred(holder: ContentHolder): boolean {
  return pending.has(holder);
}

export function deferContent(holder: ContentHolder, produce: () => string, declaredSize: number | (() => number)): void {
  if (typeof declaredSize === 'number') holder.size = declaredSize;
  else deferSize(holder, declaredSize);
  pending.set(holder, produce);
  Object.defineProperty(holder, 'content', {
    configurable: true,
    enumerable: true,
    get(): string {
      pending.delete(holder);
      const value = produce();
      Object.defineProperty(holder, 'content', { value, writable: true, enumerable: true, configurable: true });
      if (typeof declaredSize === 'number') holder.size = value.length;
      return value;
    },
    set(value: string) {
      pending.delete(holder);
      Object.defineProperty(holder, 'content', { value, writable: true, enumerable: true, configurable: true });
    },
  });
}

function deferSize(holder: ContentHolder, measure: () => number): void {
  const settle = (value: number): number => {
    Object.defineProperty(holder, 'size', { value, writable: true, enumerable: true, configurable: true });
    return value;
  };
  Object.defineProperty(holder, 'size', { configurable: true, enumerable: true, get: () => settle(measure()), set: settle });
}

export function deferProperty<K extends string, T>(holder: Record<K, T>, key: K, initial: T, populate: () => void): void {
  Object.defineProperty(holder, key, {
    configurable: true,
    enumerable: true,
    get(): T {
      Object.defineProperty(holder, key, { value: initial, writable: true, enumerable: true, configurable: true });
      populate();
      return initial;
    },
    set(value: T) {
      Object.defineProperty(holder, key, { value, writable: true, enumerable: true, configurable: true });
    },
  });
}

export function rewriteContent(holder: ContentHolder, change: (text: string) => string): void {
  const produce = pending.get(holder);
  if (produce === undefined) {
    holder.content = change(holder.content);
    holder.size = holder.content.length;
  } else deferContent(holder, () => change(produce()), holder.size);
}

export function copyContent(from: ContentHolder, to: ContentHolder): void {
  const produce = pending.get(from);
  if (produce === undefined) {
    Object.defineProperty(to, 'content', { value: from.content, writable: true, enumerable: true, configurable: true });
    to.size = from.size;
  } else deferContent(to, produce, from.size);
}
