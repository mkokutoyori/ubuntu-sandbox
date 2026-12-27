export interface ContentHolder {
  content: string;
  size: number;
}

const pending = new WeakMap<ContentHolder, () => string>();

export function isContentDeferred(holder: ContentHolder): boolean {
  return pending.has(holder);
}

export function deferContent(holder: ContentHolder, produce: () => string, declaredSize: number): void {
  holder.size = declaredSize;
  pending.set(holder, produce);
  Object.defineProperty(holder, 'content', {
    configurable: true,
    enumerable: true,
    get(): string {
      pending.delete(holder);
      const value = produce();
      Object.defineProperty(holder, 'content', { value, writable: true, enumerable: true, configurable: true });
      holder.size = value.length;
      return value;
    },
    set(value: string) {
      pending.delete(holder);
      Object.defineProperty(holder, 'content', { value, writable: true, enumerable: true, configurable: true });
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
