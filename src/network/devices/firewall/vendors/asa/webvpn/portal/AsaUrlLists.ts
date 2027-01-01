import { elementOf, textOf, xmlUnescaped } from '@/network/sslvpn/AnyConnectMessages';

export interface PortalBookmark { readonly title: string; readonly url: string }

export interface UrlListFiles {
  read(path: string): string | null | undefined;
  write(path: string, content: string): boolean;
  remove(path: string): void;
  names(): readonly string[];
}

const FOLDER = 'csco_config/97/';
const MARKS = /^\s*(?:<\?xml[^>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*)*/;
const plain = (text: string): string => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();

export function isWellFormed(document: string): boolean {
  const open: string[] = [];
  const body = document.replace(MARKS, '').replace(/<!--[\s\S]*?-->/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  if (!/^<[A-Za-z]/.test(body)) return false;
  for (const [, closing, name, empty] of body.matchAll(/<(\/?)([A-Za-z][\w.:-]*)(?:\s[^<>]*?)?(\/?)>/g)) {
    if (closing !== '') { if (open.pop() !== name) return false; } else if (empty === '') open.push(name);
  }
  return open.length === 0 && !/<(?!\/?[A-Za-z])/.test(body);
}

export class AsaUrlLists {
  constructor(private readonly files: UrlListFiles) {}

  path(name: string): string { return `${FOLDER}${name}`; }

  names(): readonly string[] { return this.files.names().filter((path) => path.startsWith(FOLDER)).map((path) => path.slice(FOLDER.length)); }

  has(name: string): boolean { return this.names().includes(name); }

  content(name: string): string | undefined { return this.has(name) ? this.files.read(this.path(name)) ?? undefined : undefined; }

  store(name: string, document: string): boolean { return this.files.write(this.path(name), document); }

  forget(name: string): boolean {
    if (!this.has(name)) return false;
    this.files.remove(this.path(name));
    return true;
  }

  bookmarks(name: string): readonly PortalBookmark[] {
    const document = this.content(name) ?? '';
    return [...document.matchAll(/<bookmark(?:\s[^>]*)?>([\s\S]*?)<\/bookmark>/g)].flatMap(([, bookmark]) => {
      const url = xmlUnescaped(plain(elementOf(bookmark, 'url')?.content ?? ''));
      return url === '' ? [] : [{ url, title: xmlUnescaped(plain(elementOf(bookmark, 'title')?.content ?? '')) || url }];
    });
  }

  title(name: string): string { return plain(textOf((this.content(name) ?? '').replace(/<bookmark[\s\S]*<\/bookmark>/, ''), 'title') ?? '') || name; }
}
