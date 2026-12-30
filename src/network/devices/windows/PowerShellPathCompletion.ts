import { hasWildcard, wildcardToRegex } from '@/powershell/runtime/PSWildcard';
import type { PathCompletionFileSystem } from './PathCompletion';
import { uncRootOf } from './windowsPath';

export type PowerShellQuote = '' | "'" | '"';

export interface PowerShellPathRequest {
  readonly token: string;
  readonly cwd: string;
  readonly home: string | null;
  readonly directoriesOnly: boolean;
  readonly literal: boolean;
  readonly sharesOf: (server: string) => readonly string[];
}

const SHARE_NAME = /^(?:\\\\|\/\/)(?![.|?])([^\\/]+)[\\/]([^\\/]*)$/;
const HOME_PREFIX = /^~[\\/]/;
const STARTS_A_TOKEN = /[#\-@]/;
const ENDS_A_TOKEN = /[\s,;(){}|&]/;

export function powerShellQuoteOf(token: string): PowerShellQuote {
  const first = token[0];
  return first === "'" || first === '"' ? first : '';
}

export function unquotedPath(token: string): string {
  const quote = powerShellQuoteOf(token);
  if (quote === '') return token;
  const inner = token.slice(1);
  const bare = inner.endsWith(quote) ? inner.slice(0, -1) : inner;
  return quote === "'" ? bare.replace(/''/g, "'") : bare.replace(/`(.)/g, '$1');
}

interface EscapedText {
  readonly text: string;
  readonly needsQuotes: boolean;
}

function escaped(path: string, quote: PowerShellQuote, literal: boolean): EscapedText {
  const doubled = quote === '"';
  let text = '';
  let needsQuotes = false;
  [...path].forEach((character, index) => {
    const follows = text.endsWith('`');
    if (character === '[' || character === ']') {
      if (!literal) {
        text += '`'.repeat(doubled ? (follows ? 4 : 2) : 1);
        needsQuotes = true;
      }
    } else if (character === '`') {
      if (doubled) text += '`'.repeat(!literal && follows ? 3 : 1);
      else if (!literal) text += '`';
      needsQuotes ||= quote !== "'";
    } else if (character === '$') {
      if (doubled) text += '`';
      needsQuotes ||= quote !== "'";
    } else if (character === "'" && !doubled) {
      text += "'";
      needsQuotes = true;
    } else if (character === '"') {
      if (doubled) text += '`';
      needsQuotes = true;
    } else if (quote === '' && (ENDS_A_TOKEN.test(character) || (index === 0 && STARTS_A_TOKEN.test(character)))) {
      needsQuotes = true;
    }
    text += character;
  });
  return { text, needsQuotes };
}

export function powerShellPathText(parent: string, leaf: string, quote: PowerShellQuote, literal = false): string {
  const [head, tail] = [escaped(parent, quote, literal), escaped(leaf, quote, literal)];
  const text = head.text + tail.text;
  if (quote !== '') return `${quote}${text}${quote}`;
  return head.needsQuotes || tail.needsQuotes ? `'${text}'` : text;
}

function withSeparator(path: string): string {
  return path.endsWith('\\') ? path : `${path}\\`;
}

function relativeTo(directory: string, cwd: string): string {
  const [target, base] = [directory, cwd].map((path) => path.split('\\').filter((part) => part !== ''));
  let shared = 0;
  while (shared < target.length && shared < base.length && target[shared].toLowerCase() === base[shared].toLowerCase()) shared++;
  const climbed = '..\\'.repeat(base.length - shared);
  return `${climbed === '' ? '.\\' : climbed}${target.slice(shared).map((part) => `${part}\\`).join('')}`;
}

function completeShareNames(server: string, typed: string, quote: PowerShellQuote, request: PowerShellPathRequest): string[] {
  return request.sharesOf(server)
    .filter((share) => share.toLowerCase().startsWith(typed.toLowerCase()))
    .sort((left, right) => left.toLowerCase().localeCompare(right.toLowerCase()))
    .map((share) => {
      const path = `\\\\${server}\\${share}\\`;
      return quote === '' && share.includes(' ') ? `'${path}'` : `${quote}${path}${quote}`;
    });
}

export function completePowerShellPath(fs: PathCompletionFileSystem, request: PowerShellPathRequest): string[] {
  const quote = powerShellQuoteOf(request.token);
  const word = unquotedPath(request.token);
  const share = SHARE_NAME.exec(word);
  if (share !== null) return completeShareNames(share[1], share[2], quote, request);

  const cut = Math.max(word.lastIndexOf('\\'), word.lastIndexOf('/'), word.lastIndexOf(':'));
  const typedBase = word.slice(0, cut + 1);
  const name = word.slice(cut + 1);
  const home = request.home !== null && HOME_PREFIX.test(typedBase) ? request.home + typedBase.slice(1) : null;
  const directory = fs.normalizePath(home ?? (typedBase === '' ? '.' : typedBase), request.cwd);
  const relative = home === null && !/^(?:[A-Za-z]:|[\\/])/.test(typedBase);
  const sameVolume = (uncRootOf(directory) ?? directory.slice(0, 2)).toLowerCase() === (uncRootOf(request.cwd) ?? request.cwd.slice(0, 2)).toLowerCase();
  const parent = relative && sameVolume ? relativeTo(directory, request.cwd) : withSeparator(directory);

  const pattern = hasWildcard(name) ? wildcardToRegex(`${name}*`) : null;
  const lowered = name.toLowerCase();
  return fs.listDirectory(directory)
    .filter((item) => (pattern ? pattern.test(item.name) : item.name.toLowerCase().startsWith(lowered)))
    .filter((item) => !request.directoriesOnly || item.entry.type === 'directory')
    .sort((left, right) => left.name.toLowerCase().localeCompare(right.name.toLowerCase()))
    .map((item) => powerShellPathText(parent, item.entry.type === 'directory' ? `${item.name}\\` : item.name, quote, request.literal));
}
