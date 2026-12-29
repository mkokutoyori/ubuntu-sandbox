import { bytesToFileText } from '@/crypto/encoding';

export interface ContentHolder {
  content: string;
  size: number;
}

export interface BytesOnDemand {
  readonly length: number;
  read(): Uint8Array;
}

export interface TextOnDemand {
  readonly firstLine: string;
  read(): string;
}

const pending = new WeakMap<ContentHolder, () => string>();
const inBytes = new WeakMap<ContentHolder, BytesOnDemand>();
const inText = new WeakMap<ContentHolder, TextOnDemand>();

export function isContentDeferred(holder: ContentHolder): boolean {
  return pending.has(holder) && !inBytes.has(holder);
}

export function holdsBytes(holder: ContentHolder): boolean {
  return inBytes.has(holder);
}

export function bytesHeldBy(holder: ContentHolder): Uint8Array | undefined {
  return inBytes.get(holder)?.read();
}

export function bytesOnDemand(length: number, produce: () => Uint8Array): BytesOnDemand {
  let produced: WeakRef<Uint8Array> | null = null;
  return {
    length,
    read(): Uint8Array {
      const known = produced?.deref();
      if (known !== undefined) return known;
      const bytes = produce();
      produced = new WeakRef(bytes);
      return bytes;
    },
  };
}

export function holdBytes(holder: ContentHolder, bytes: BytesOnDemand): void {
  deferContent(holder, () => bytesToFileText(bytes.read()), bytes.length, () => bytes.length);
  inBytes.set(holder, bytes);
}

export function textOnDemand(firstLine: string, produce: () => string): TextOnDemand {
  let produced: WeakRef<{ readonly text: string }> | null = null;
  return {
    firstLine,
    read(): string {
      const known = produced?.deref();
      if (known !== undefined) return known.text;
      const text = produce();
      produced = new WeakRef({ text });
      return text;
    },
  };
}

export function holdText(holder: ContentHolder, text: TextOnDemand, declaredSize: number): void {
  forgetDeferral(holder);
  holder.size = declaredSize;
  inText.set(holder, text);
  Object.defineProperty(holder, 'content', {
    configurable: true,
    enumerable: true,
    get: () => text.read(),
    set(value: string) {
      settle(holder, value);
    },
  });
}

export function firstLineOf(holder: ContentHolder): string {
  return inText.get(holder)?.firstLine ?? holder.content.split('\n', 1)[0];
}

export function forgetDeferral(holder: ContentHolder): void {
  pending.delete(holder);
  inBytes.delete(holder);
  inText.delete(holder);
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
  const text = inText.get(from);
  if (text !== undefined) {
    holdText(to, text, from.size);
    return;
  }
  if (produce === undefined) {
    Object.defineProperty(to, 'content', { value: from.content, writable: true, enumerable: true, configurable: true });
    to.size = from.size;
  } else deferContent(to, produce, from.size);
}
