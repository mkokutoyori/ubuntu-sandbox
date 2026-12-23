const POSIX_CLASSES: Readonly<Record<string, string>> = {
  alpha: 'A-Za-z', digit: '0-9', alnum: '0-9A-Za-z', upper: 'A-Z', lower: 'a-z', space: ' \\t\\n\\v\\f\\r', blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~', print: ' -~', graph: '!-~', cntrl: '\\x00-\\x1f\\x7f', xdigit: '0-9A-Fa-f', word: '0-9A-Za-z_', ascii: '\\x00-\\x7f',
};

const QUANTIFIER = /^(?:[*+?]|\{\d+(?:,\d*)?\})[?]?/;
const GROUP_OPENING = /^\((?:\?(?::|=|!|<=|<!|P?<([A-Za-z_]\w*)>))?/;
const SYNTAX = /[\\^$.*+?()[\]{}|/]/;

export class PcreCompileError extends Error {
  constructor(message: string, readonly offset: number) {
    super(message);
  }
}

interface Piece {
  readonly complete: string;
  readonly partial: string;
}

export type PcreMatch = 'match' | 'partial' | 'none';

const atEnd = (source: string): Piece => ({ complete: source, partial: `(?:${source}|$)` });
const zeroWidth = (source: string): Piece => ({ complete: source, partial: source });
const literal = (character: string): string => (SYNTAX.test(character) ? `\\${character}` : character);

class PcreTranslator {
  private at = 0;

  constructor(private readonly pattern: string) {}

  translate(): Piece {
    const whole = this.alternatives();
    if (this.at < this.pattern.length) throw new PcreCompileError('unmatched parentheses', this.at);
    return whole;
  }

  private alternatives(): Piece {
    const branches = [this.branch()];
    while (this.pattern[this.at] === '|') {
      this.at++;
      branches.push(this.branch());
    }
    return { complete: branches.map((branch) => branch.complete).join('|'), partial: branches.map((branch) => branch.partial).join('|') };
  }

  private branch(): Piece {
    let complete = '';
    let partial = '';
    while (this.at < this.pattern.length && this.pattern[this.at] !== '|' && this.pattern[this.at] !== ')') {
      const start = this.at;
      if (QUANTIFIER.test(this.pattern.slice(start))) throw new PcreCompileError('nothing to repeat', start);
      const piece = this.atom();
      const quantifier = this.quantifier();
      complete += piece.complete + quantifier;
      partial += piece.partial + quantifier;
    }
    return { complete, partial };
  }

  private quantifier(): string {
    const found = QUANTIFIER.exec(this.pattern.slice(this.at))?.[0] ?? '';
    const bounds = /^\{(\d+),(\d+)\}/.exec(found);
    if (bounds !== null && Number(bounds[1]) > Number(bounds[2])) {
      throw new PcreCompileError('numbers out of order in {} quantifier', this.at + bounds[0].length);
    }
    this.at += found.length;
    return found;
  }

  private atom(): Piece {
    const character = this.pattern[this.at];
    if (character === '(') return this.group();
    if (character === '[') return this.characterClass();
    if (character === '\\') return this.escape();
    this.at++;
    if (character === '^' || character === '$') return zeroWidth(character);
    if (character === '.') return atEnd('[^\\n]');
    return atEnd(literal(character));
  }

  private group(): Piece {
    const opening = GROUP_OPENING.exec(this.pattern.slice(this.at)) as RegExpExecArray;
    this.at += opening[0].length;
    if (opening[0] === '(' && this.pattern[this.at] === '?') throw new PcreCompileError('unrecognized character after (? or (?-', this.at + 1);
    const inner = this.alternatives();
    if (this.pattern[this.at] !== ')') throw new PcreCompileError('missing )', this.pattern.length);
    this.at++;
    const head = opening[1] === undefined ? opening[0] : `(?<${opening[1]}>`;
    const looks = /^\(\?<?[=!]/.test(opening[0]);
    return { complete: `${head}${inner.complete})`, partial: `${head}${looks ? inner.complete : inner.partial})` };
  }

  private escape(): Piece {
    const escaped = this.pattern[this.at + 1];
    if (escaped === undefined) throw new PcreCompileError('\\ at end of pattern', this.pattern.length);
    const code = /^\\x(?:\{([0-9A-Fa-f]+)\}|([0-9A-Fa-f]{0,2}))/.exec(this.pattern.slice(this.at));
    if (code !== null) {
      this.at += code[0].length;
      return atEnd(`\\u${(parseInt(code[1] ?? code[2], 16) || 0).toString(16).padStart(4, '0')}`);
    }
    this.at += 2;
    if (escaped === 'A') return zeroWidth('^');
    if (escaped === 'z' || escaped === 'Z') return zeroWidth('$');
    if (/[bB]/.test(escaped)) return zeroWidth(`\\${escaped}`);
    if (/[dDwWsS1-9nrtfv]/.test(escaped)) return atEnd(`\\${escaped}`);
    return atEnd(literal(escaped));
  }

  private characterClass(): Piece {
    let body = '[';
    let at = this.at + 1;
    if (this.pattern[at] === '^') {
      body += '^';
      at++;
    }
    for (let first = true; first || this.pattern[at] !== ']'; first = false) {
      const character = this.pattern[at];
      if (character === undefined) throw new PcreCompileError('missing terminating ] for character class', this.pattern.length);
      const named = /^\[:([a-z^]+):\]/.exec(this.pattern.slice(at));
      if (named !== null) {
        const set = POSIX_CLASSES[named[1]];
        if (set === undefined) throw new PcreCompileError('unknown POSIX class name', at);
        body += set;
        at += named[0].length;
      } else if (character === '\\' && this.pattern[at + 1] !== undefined) {
        body += `\\${this.pattern[at + 1]}`;
        at += 2;
      } else {
        body += character === '[' || character === ']' ? `\\${character}` : character;
        at++;
      }
    }
    const source = `${body}]`;
    try {
      new RegExp(source);
    } catch {
      throw new PcreCompileError('range out of order in character class', at - 1);
    }
    this.at = at + 1;
    return atEnd(source);
  }
}

export class PcrePattern {
  private readonly unanchored: RegExp;
  private readonly complete: RegExp;
  private readonly partialSource: string;
  private partial: RegExp | null = null;

  constructor(readonly source: string) {
    const translated = new PcreTranslator(source).translate();
    this.unanchored = new RegExp(translated.complete);
    this.complete = new RegExp(`^(?:${translated.complete})`);
    this.partialSource = `^(?:${translated.partial})$`;
  }

  matchesSomewhere(text: string): boolean {
    return this.unanchored.test(text);
  }

  matchAtStart(text: string): PcreMatch {
    if (this.complete.test(text)) return 'match';
    this.partial ??= new RegExp(this.partialSource);
    return this.partial.test(text) ? 'partial' : 'none';
  }
}
