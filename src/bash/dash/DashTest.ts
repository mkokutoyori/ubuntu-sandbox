const UNARY: ReadonlySet<string> = new Set(['-r', '-w', '-x', '-e', '-f', '-d', '-c', '-b', '-p', '-u', '-g', '-k', '-s', '-t', '-z', '-n', '-h', '-O', '-G', '-L', '-S']);
const NUMERIC: ReadonlySet<string> = new Set(['-eq', '-ne', '-ge', '-gt', '-le', '-lt']);
const BINARY: ReadonlySet<string> = new Set(['=', '!=', '<', '>', ...NUMERIC, '-nt', '-ot', '-ef']);

class TestComplaint extends Error {}

type Token = 'end' | 'operand' | 'unary' | 'binary' | 'not' | 'and' | 'or' | 'open' | 'close';

const SYNTAX: Readonly<Record<string, Token>> = { '!': 'not', '-a': 'and', '-o': 'or', '(': 'open', ')': 'close' };

class TestWalk {
  private at = 0;

  constructor(private readonly words: readonly string[]) {}

  run(start: Token | null): void {
    this.disjunction(start ?? this.token(0));
    if (this.words[this.at] !== undefined && this.words[this.at + 1] !== undefined) this.complain(this.words[this.at], 'unexpected operator');
  }

  private complain(word: string | null, message: string): never {
    throw new TestComplaint(word ? `${word}: ${message}` : message);
  }

  private token(index: number): Token {
    const word = this.words[index];
    if (word === undefined) return 'end';
    const operator: Token | undefined = UNARY.has(word) ? 'unary' : BINARY.has(word) ? 'binary' : SYNTAX[word];
    if (operator === undefined) return 'operand';
    if ((operator === 'unary' || operator === 'open') && this.standsAsOperand(index, operator)) return 'operand';
    return operator;
  }

  private standsAsOperand(index: number, operator: Token): boolean {
    const [next, after] = [this.words[index + 1], this.words[index + 2]];
    if (next === undefined) return true;
    if (after === undefined) return false;
    return BINARY.has(next) && !(operator === 'open' && after === ')');
  }

  private disjunction(first: Token): void {
    for (let token = first; ;) {
      this.conjunction(token);
      if (this.token(this.at + 1) !== 'or') return;
      token = this.token(this.at += 2);
    }
  }

  private conjunction(first: Token): void {
    for (let token = first; ;) {
      this.negation(token);
      if (this.token(this.at + 1) !== 'and') return;
      token = this.token(this.at += 2);
    }
  }

  private negation(token: Token): void {
    if (token !== 'not') return this.primary(token);
    const next = this.token(this.at + 1);
    if (next !== 'end') this.at++;
    this.negation(next);
  }

  private primary(token: Token): void {
    if (token === 'end') return;
    if (token === 'open') {
      const inner = this.token(++this.at);
      if (inner === 'close') return;
      this.disjunction(inner);
      if (this.token(++this.at) !== 'close') this.complain(null, 'closing paren expected');
      return;
    }
    if (token === 'unary') {
      const operator = this.words[this.at++];
      if (this.words[this.at] === undefined) this.complain(operator, 'argument expected');
      if (operator === '-t') this.number(this.words[this.at]);
      return;
    }
    const operator = this.words[this.at + 1];
    if (operator === undefined || !BINARY.has(operator)) return;
    const left = this.words[this.at];
    this.at += 2;
    const right = this.words[this.at];
    if (right === undefined) this.complain(operator, 'argument expected');
    if (NUMERIC.has(operator)) {
      this.number(left);
      this.number(right);
    }
  }

  private number(word: string): void {
    if (!/^\s*[-+]?[0-9]+\s*$/.test(word)) this.complain(null, `Illegal number: ${word}`);
  }
}

export function dashTestComplaint(name: string, args: readonly string[]): string | null {
  let words = args;
  if (name === '[') {
    if (args[args.length - 1] !== ']') return 'missing ]';
    words = args.slice(0, -1);
  }
  try {
    while (words.length > 0) {
      if (words.length === 3 && BINARY.has(words[1])) {
        new TestWalk(words).run('operand');
        return null;
      }
      if (words.length !== 3 && words.length !== 4) break;
      if (words[0] === '(' && words[words.length - 1] === ')') {
        words = words.slice(1, -1);
        break;
      }
      if (words[0] !== '!') break;
      words = words.slice(1);
    }
    if (words.length > 0) new TestWalk(words).run(null);
    return null;
  } catch (complaint) {
    if (complaint instanceof TestComplaint) return complaint.message;
    throw complaint;
  }
}
