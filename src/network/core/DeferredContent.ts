import { bytesToFileText } from '@/crypto/encoding';

export interface ContentHolder {
  content: string;
  size: number;
}

const pending = new WeakMap<ContentHolder, () => string>();
const inBytes = new WeakMap<ContentHolder, Uint8Array>();

export function isContentDeferred(holder: ContentHolder): boolean {
  return pending.has(holder) && !inBytes.has(holder);
}

export function bytesHeldBy(holder: ContentHolder): Uint8Array | undefined {
  return inBytes.get(holder);
}

export function holdBytes(holder: ContentHolder, bytes: Uint8Array): void {
  deferContent(holder, () => bytesToFileText(bytes), bytes.length, () => bytes.length);
  inBytes.set(holder, bytes);
}

export function forgetDeferral(holder: ContentHolder): void {
  pending.delete(holder);
  inBytes.delete(holder);
}

function settle(holder: ContentHolder, value: string): void {
  forgetDeferral(holder);
  Object.defineProperty(holder, 'content', { value, writable: true, enumerable: true, configurable: true });
}

export function deferContent(holder: ContentHolder, produce: () => string, declaredSize: number, sizeOf = (value: string): number => value.length): void {
  holder.size = declaredSize;
  pending.set(holder, produce);
  Object.defineProperty(holder, 'content', {
    configurable: true,
    enumerable: true,
    get(): string {
      pending.delete(holder);
      const value = produce();
      settle(holder, value);
      holder.size = sizeOf(value);
      return value;
    },
    set(value: string) {
      settle(holder, value);
    },
  });
}

export function copyContent(from: ContentHolder, to: ContentHolder): void {
  const produce = pending.get(from);
  const bytes = inBytes.get(from);
  if (bytes !== undefined) {
    holdBytes(to, bytes);
    return;
  }
  if (produce === undefined) {
    Object.defineProperty(to, 'content', { value: from.content, writable: true, enumerable: true, configurable: true });
    to.size = from.size;
  } else deferContent(to, produce, from.size);
}
