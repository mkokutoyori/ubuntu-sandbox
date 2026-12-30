import { bytesToFileText, joinFileText } from '@/crypto/encoding';
import { inPages, joinedPages, type PagedBytes } from './PagedBytes';

export interface ContentHolder {
  content: string;
  size: number;
}

export interface BytesOnDemand {
  readonly length: number;
  read(): Uint8Array;
  pages(): PagedBytes;
}

export interface TextOnDemand {
  readonly firstLine: string;
  read(): string;
}

export interface PackedText extends TextOnDemand {
  readonly packed: string;
  readonly bytes: number;
  readAhead(): Promise<string>;
}

interface PackedHold {
  readonly text: PackedText;
  appended: string;
}

const pending = new WeakMap<ContentHolder, () => string>();
const inBytes = new WeakMap<ContentHolder, BytesOnDemand>();
const inText = new WeakMap<ContentHolder, TextOnDemand>();
const inPacked = new WeakMap<ContentHolder, PackedHold>();

export function isContentDeferred(holder: ContentHolder): boolean {
  return pending.has(holder) && !inBytes.has(holder);
}

export function holdsBytes(holder: ContentHolder): boolean {
  return inBytes.has(holder);
}

export function bytesHeldBy(holder: ContentHolder): BytesOnDemand | undefined {
  return inBytes.get(holder);
}

function heldWhileUsed<T extends object>(produce: () => T, first?: T): () => T {
  let produced = first === undefined ? null : new WeakRef(first);
  return () => {
    const known = produced?.deref();
    if (known !== undefined) return known;
    const value = produce();
    produced = new WeakRef(value);
    return value;
  };
}

export function bytesOnDemand(length: number, produce: () => Uint8Array): BytesOnDemand {
  const read = heldWhileUsed(produce);
  return { length, read, pages: () => inPages(read()) };
}

export function pagesOnDemand(first: PagedBytes, produce: () => PagedBytes): BytesOnDemand {
  const pages = heldWhileUsed(produce, first);
  return { length: first.length, read: heldWhileUsed(() => joinedPages(pages())), pages };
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

export function holdPackedText(holder: ContentHolder, text: PackedText, declaredSize: number, appended = ''): void {
  const held: PackedHold = { text, appended };
  deferContent(holder, () => joinFileText(text.read(), held.appended), declaredSize, () => holder.size);
  pending.delete(holder);
  inPacked.set(holder, held);
}

export function packedTextOf(holder: ContentHolder): PackedText | null {
  const held = inPacked.get(holder);
  return held?.appended === '' ? held.text : null;
}

export function appendContent(holder: ContentHolder, added: string): void {
  const held = inPacked.get(holder);
  if (held === undefined) holder.content = joinFileText(holder.content, added);
  else held.appended = joinFileText(held.appended, added);
}

async function readHeldAhead(holder: ContentHolder, held: PackedHold): Promise<void> {
  const text = await held.text.readAhead();
  if (inPacked.get(holder) === held) settle(holder, joinFileText(text, held.appended));
}

export async function readPackedAhead(holders: Iterable<ContentHolder>): Promise<void> {
  const reads: Promise<void>[] = [];
  for (const holder of holders) {
    const held = inPacked.get(holder);
    if (held !== undefined) reads.push(readHeldAhead(holder, held));
  }
  await Promise.all(reads);
}

export function firstLineOf(holder: ContentHolder): string {
  return (inText.get(holder) ?? inPacked.get(holder)?.text)?.firstLine ?? holder.content.split('\n', 1)[0];
}

export function forgetDeferral(holder: ContentHolder): void {
  pending.delete(holder);
  inBytes.delete(holder);
  inText.delete(holder);
  inPacked.delete(holder);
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
  const packed = inPacked.get(from);
  if (packed !== undefined) {
    holdPackedText(to, packed.text, from.size, packed.appended);
    return;
  }
  if (produce === undefined) {
    Object.defineProperty(to, 'content', { value: from.content, writable: true, enumerable: true, configurable: true });
    to.size = from.size;
  } else deferContent(to, produce, from.size);
}
