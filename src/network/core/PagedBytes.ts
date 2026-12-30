export const PAGE_SHIFT = 14;
export const PAGE_BYTES = 1 << PAGE_SHIFT;

export interface PagedBytes {
  readonly length: number;
  readonly pages: ReadonlyMap<number, Uint8Array>;
}

export function inPages(content: Uint8Array | PagedBytes): PagedBytes {
  if (!(content instanceof Uint8Array)) return content;
  const pages = new Map<number, Uint8Array>();
  for (let page = 0; page * PAGE_BYTES < content.length; page++) pages.set(page, content.subarray(page * PAGE_BYTES, (page + 1) * PAGE_BYTES));
  return { length: content.length, pages };
}

export function joinedPages({ length, pages }: PagedBytes): Uint8Array {
  const bytes = new Uint8Array(length);
  for (const [page, held] of pages) bytes.set(held.subarray(0, length - page * PAGE_BYTES), page * PAGE_BYTES);
  return bytes;
}
