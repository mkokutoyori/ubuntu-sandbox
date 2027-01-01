import { binaryStringToBytes, bytesToBinaryString, bytesToHex, hexToBytes } from '@/crypto/encoding';

const MANGLED = /^\/\+CSCO\+00([0-9A-Fa-f]+)\+\+(\/.*)?$/;
const LETTERS_IN_HALF = 13;
const ATTRIBUTE = /(\s(?:href|src|action|background|poster|data|formaction)\s*=\s*)("[^"]*"|'[^']*'|[^\s"'>]+)/gi;
const STYLE_ADDRESS = /(url\(\s*)("[^"]*"|'[^']*'|[^)"']+)(\s*\))/gi;
const REFRESH = /(<meta[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*content\s*=\s*["'][^"']*?url=)([^"']+)/gi;
const WITHOUT_ADDRESS = /^(?:#|javascript:|data:|mailto:|about:|$)/i;

const rotated = (text: string): string => text.replace(/[a-z]/gi, (letter) => {
  const base = letter <= 'Z' ? 65 : 97;
  return String.fromCharCode(base + ((letter.charCodeAt(0) - base + LETTERS_IN_HALF) % (2 * LETTERS_IN_HALF)));
});

export function mangledUrl({ origin, pathname, search, hash }: URL): string {
  return `/+CSCO+00${bytesToHex(binaryStringToBytes(rotated(origin))).toUpperCase()}++${pathname}${search}${hash}`;
}

export function demangledUrl(target: string): URL | undefined {
  const [, hex, path = '/'] = MANGLED.exec(target) ?? [];
  if (hex === undefined || hex.length % 2 !== 0) return undefined;
  return webUrl(`${rotated(bytesToBinaryString(hexToBytes(hex)))}${path}`);
}

export function webUrl(text: string, base?: URL): URL | undefined {
  try {
    const url = new URL(text, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
  } catch { return undefined; }
}

export type HtmlContentFilter = 'java' | 'images' | 'scripts' | 'cookies';

const REMOVED: Readonly<Record<Exclude<HtmlContentFilter, 'cookies'>, RegExp>> = {
  java: /<(embed|applet|object)\b[^>]*>(?:[\s\S]*?<\/\1\s*>)?/gi, images: /<img\b[^>]*>/gi, scripts: /<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,
};

export class PageRewriter {
  constructor(private readonly base: URL) {}

  address(text: string): string {
    const url = WITHOUT_ADDRESS.test(text.trim()) ? undefined : webUrl(text.trim(), this.base);
    return url === undefined ? text : mangledUrl(url);
  }

  private quoted(value: string): string {
    const quote = /^["']/.exec(value)?.[0] ?? '';
    return `${quote}${this.address(quote === '' ? value : value.slice(1, -1))}${quote}`;
  }

  styles(text: string): string { return text.replace(STYLE_ADDRESS, (_, before: string, value: string, after: string) => `${before}${this.quoted(value)}${after}`); }

  html(text: string, filters: readonly HtmlContentFilter[]): string {
    const kept = filters.reduce((page, filter) => (filter === 'cookies' ? page : page.replace(REMOVED[filter], '')), text);
    return this.styles(kept.replace(ATTRIBUTE, (_, before: string, value: string) => `${before}${this.quoted(value)}`)
      .replace(REFRESH, (_, before: string, address: string) => `${before}${this.address(address)}`));
  }
}
