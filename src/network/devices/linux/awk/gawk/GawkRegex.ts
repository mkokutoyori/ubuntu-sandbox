import { GawkFailure } from './GawkMemory';
import { CompiledEre, type EreMatch } from '@/network/devices/linux/regex/PosixEre';

const KNOWN_OPERATORS = "<>`'BywWsS{}()|*+?.^$\\[]/-";
const METACHARACTERS = '()|*+?.^$\\[]/-';
const CONTROL_ESCAPES: Readonly<Record<string, string>> = { a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const CACHE_LIMIT = 500;

export interface EscapeResult {
  readonly text: string;
  readonly length: number;
}

export function readEscape(text: string, at: number): EscapeResult | null {
  const letter = text[at];
  if (letter in CONTROL_ESCAPES) return { text: CONTROL_ESCAPES[letter], length: 1 };
  const octal = /^[0-7]{1,3}/.exec(text.slice(at, at + 3));
  if (octal !== null) return { text: String.fromCharCode(parseInt(octal[0], 8) & 0xff), length: octal[0].length };
  if (letter !== 'x') return null;
  const digits = /^[0-9a-fA-F]{1,2}/.exec(text.slice(at + 1, at + 3));
  return digits === null ? { text: 'x', length: 1 } : { text: String.fromCharCode(parseInt(digits[0], 16)), length: digits[0].length + 1 };
}

export type RegexWarning = (message: string) => void;


function translated(source: string, warn: RegexWarning, takesOctalLiterally: boolean): string {
  let out = '';
  for (let at = 0; at < source.length; at++) {
    if (source[at] !== '\\') { out += source[at]; continue; }
    at++;
    const letter = source[at];
    if (letter === undefined) { out += '\\'; break; }
    if (letter === '8' || letter === '9') {
      warn(`regexp escape sequence \`\\${letter}' treated as plain \`${letter}'`);
      out += letter;
      continue;
    }
    const escape = readEscape(source, at);
    if (escape !== null) {
      if (takesOctalLiterally && /[0-9x]/.test(letter) && METACHARACTERS.includes(escape.text)) out += '\\';
      out += escape.text;
      at += escape.length - 1;
      continue;
    }
    if (letter === 'y') { out += '\\b'; continue; }
    if (!KNOWN_OPERATORS.includes(letter)) warn(`regexp escape sequence \`\\${letter}' is not a known regexp operator`);
    out += `\\${letter}`;
  }
  return out;
}

export class GawkRegex {
  private readonly compiled: CompiledEre;

  constructor(readonly source: string, ignoreCase: boolean, warn: RegexWarning, takesOctalLiterally: boolean) {
    const pattern = translated(source, warn, takesOctalLiterally);
    try {
      this.compiled = new CompiledEre(pattern, ignoreCase, true);
    } catch (error) {
      if (error instanceof SyntaxError) throw error;
      throw new GawkFailure(`invalid regexp: ${error instanceof Error ? error.message : String(error)}: /${pattern}/`);
    }
  }

  search(text: string, from = 0, notAtLineStart = false): EreMatch | null {
    return this.compiled.exec(text, from, notAtLineStart);
  }

  matches(text: string): boolean {
    return this.compiled.test(text);
  }
}

export class RegexCache {
  private readonly known = new Map<string, GawkRegex>();
  private readonly warned = new Set<string>();
  report: RegexWarning = () => undefined;

  constructor(private readonly takesOctalLiterally: boolean) {}

  private readonly warn = (message: string): void => {
    if (this.warned.has(message)) return;
    this.warned.add(message);
    this.report(message);
  };

  get(source: string, ignoreCase: boolean): GawkRegex {
    const key = `${ignoreCase ? 'i' : 'c'}${source}`;
    const found = this.known.get(key);
    if (found !== undefined) return found;
    const made = new GawkRegex(source, ignoreCase, this.warn, this.takesOctalLiterally);
    if (this.known.size >= CACHE_LIMIT) this.known.clear();
    this.known.set(key, made);
    return made;
  }
}
