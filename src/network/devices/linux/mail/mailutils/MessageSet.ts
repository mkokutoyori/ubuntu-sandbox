import type { MboxMessage } from './MboxFile';

export type DeletedMessages = 'accepted' | 'skipped' | 'refused';

export class MessageSetError extends Error {}

export interface MessageSetContext {
  readonly command: string;
  readonly total: number;
  readonly cursor: number;
  message(number: number): MboxMessage;
  senderOf(message: MboxMessage): string;
}

type Token =
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'header' | 'regexp' | 'body' | 'type' | 'name' | 'symbol'; readonly text: string };

const TYPES: Readonly<Record<string, (message: MboxMessage) => boolean>> = {
  d: (message) => message.deleted,
  n: (message) => message.isRecent,
  o: (message) => message.isSeen,
  r: (message) => message.isRead,
  u: (message) => !message.isRead,
  s: (message) => message.userFlags.has('saved'),
  t: (message) => message.userFlags.has('tagged'),
  T: (message) => !message.userFlags.has('tagged'),
};

function tokensOf(words: readonly string[]): Token[] {
  const tokens: Token[] = [];
  for (const word of words) {
    for (let rest = word; rest !== '';) {
      const [matched, digits, name, colon, body, regexp, type] = /^(?:(\d+)|([A-Za-z][^,:]*)(:?)|:\/([^/]*)\/?|\/([^/]*)\/?|:(.)|.)/s.exec(rest)!;
      if (digits !== undefined) tokens.push({ kind: 'number', value: Number(digits) });
      else if (name !== undefined) tokens.push({ kind: colon === ':' ? 'header' : 'name', text: name });
      else if (body !== undefined) tokens.push({ kind: 'body', text: body });
      else if (regexp !== undefined) tokens.push({ kind: 'regexp', text: regexp });
      else if (type !== undefined) tokens.push({ kind: 'type', text: type });
      else tokens.push({ kind: 'symbol', text: matched });
      rest = rest.slice(matched.length);
    }
  }
  return tokens;
}

function matcher(expression: string, ignoreCase: boolean): (text: string) => boolean {
  try {
    const pattern = new RegExp(expression, ignoreCase ? 'im' : 'm');
    return (text) => pattern.test(text);
  } catch {
    return () => false;
  }
}

class MessageSetParser {
  private at = 0;

  constructor(private readonly tokens: readonly Token[], private readonly context: MessageSetContext, private readonly deleted: DeletedMessages) {}

  parse(): number[] {
    const { cursor, total } = this.context;
    if (this.tokens.length === 0) return cursor === 0 ? [] : [cursor];
    const [only] = this.tokens;
    if (this.tokens.length === 1 && only.kind === 'symbol') {
      const numbers = Array.from({ length: total }, (_, index) => index + 1).filter((number) => !this.context.message(number).deleted);
      if (only.text === '.') return cursor === 0 ? [] : [cursor];
      if (only.text === '*') return numbers;
      if (only.text === '^' || only.text === '+') return numbers.slice(0, 1);
      if (only.text === '$' || only.text === '-') return numbers.slice(-1);
    }
    const numbers = this.set(() => this.at >= this.tokens.length);
    const beyond = numbers.find((number) => number > total);
    if (beyond !== undefined) throw new MessageSetError(`${beyond}: invalid message number`);
    return numbers;
  }

  private set(ended: () => boolean): number[] {
    const numbers: number[] = [];
    while (!ended()) {
      if (numbers.length > 0 && this.takes(',') && ended()) throw this.syntaxError();
      for (const number of this.expression()) if (!numbers.includes(number)) numbers.push(number);
    }
    return numbers;
  }

  private expression(): number[] {
    if (this.takes('{')) {
      const inner = this.set(() => this.sees('}') || this.at >= this.tokens.length);
      if (!this.takes('}')) throw this.syntaxError();
      return inner;
    }
    if (this.takes('!')) {
      const excluded = this.expression();
      return Array.from({ length: this.context.total }, (_, index) => index + 1).filter((number) => !excluded.includes(number));
    }
    const chosen = this.specification();
    if (this.deleted === 'accepted') return chosen;
    const inappropriate = chosen.find((number) => number <= this.context.total && this.context.message(number).deleted);
    if (inappropriate === undefined) return chosen;
    const kept = chosen.filter((number) => number > this.context.total || !this.context.message(number).deleted);
    if (this.deleted === 'refused' || kept.length === 0) {
      throw new MessageSetError(`${kept.length === 0 ? chosen[chosen.length - 1] : inappropriate}: Inappropriate message (has been deleted)`);
    }
    return kept;
  }

  private specification(): number[] {
    const token = this.tokens[this.at++];
    if (token === undefined) throw this.syntaxError();
    if (token.kind === 'number') return this.range(token.value);
    if (token.kind === 'header') {
      const expression = this.tokens[this.at++];
      if (expression?.kind !== 'regexp') throw this.syntaxError();
      return this.byHeader(token.text, expression.text);
    }
    if (token.kind === 'regexp') return this.byHeader(null, token.text);
    if (token.kind === 'body') {
      const matches = matcher(token.text, true);
      return this.select((message) => message.body.some(matches), `No applicable messages from {:/${token.text}}`);
    }
    if (token.kind === 'type') {
      const satisfies = TYPES[token.text];
      if (satisfies === undefined) throw this.syntaxError('unknown message type');
      return this.select(satisfies, `No messages satisfy :${token.text}`);
    }
    if (token.kind === 'name') return this.select((message) => this.context.senderOf(message) === token.text, `No applicable messages from {${token.text}}`);
    if (token.text !== '(') { this.at--; throw this.syntaxError(); }
    const inner = this.set(() => this.sees(')') || this.at >= this.tokens.length);
    if (!this.takes(')')) throw this.syntaxError();
    return inner;
  }

  private byHeader(header: string | null, expression: string): number[] {
    const name = header ?? 'Subject';
    const matches = matcher(expression, /^[a-z]/.test(name));
    return this.select((message) => {
      const value = message.header(name);
      return value !== null && matches(value);
    }, `No applicable messages from {${header === null ? '' : `${header}:`}/${expression}}`);
  }

  private range(low: number): number[] {
    if (!this.takes('-')) return [low];
    const last = this.tokens[this.at++];
    const high = last?.kind === 'number' ? last.value : last?.kind === 'symbol' && last.text === '*' ? this.context.total : null;
    if (high === null) { this.at--; throw this.syntaxError(); }
    if (low > high) throw this.syntaxError('range error');
    return Array.from({ length: high - low + 1 }, (_, index) => low + index);
  }

  private select(wanted: (message: MboxMessage) => boolean, otherwise: string): number[] {
    const chosen = Array.from({ length: this.context.total }, (_, index) => index + 1).filter((number) => wanted(this.context.message(number)));
    if (chosen.length === 0) throw new MessageSetError(otherwise);
    return chosen;
  }

  private sees(symbol: string): boolean {
    const token = this.tokens[this.at];
    return token?.kind === 'symbol' && token.text === symbol;
  }

  private takes(symbol: string): boolean {
    if (!this.sees(symbol)) return false;
    this.at++;
    return true;
  }

  private syntaxError(reason = 'syntax error'): MessageSetError {
    const token = this.tokens[this.at];
    return new MessageSetError(`${this.context.command}: ${reason} near ${token === undefined ? 'end' : token.kind === 'number' ? token.value : token.text}`);
  }
}

export function parseMessageSet(words: readonly string[], context: MessageSetContext, deleted: DeletedMessages = 'skipped'): number[] {
  const numbers = new MessageSetParser(tokensOf(words), context, deleted).parse();
  if (numbers.length === 0) throw new MessageSetError('No applicable messages');
  return numbers;
}
