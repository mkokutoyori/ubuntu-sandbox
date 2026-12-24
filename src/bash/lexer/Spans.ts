export function closingSingleQuote(text: string, open: number): number {
  return text.indexOf("'", open + 1);
}

export function closingBacktick(text: string, open: number): number {
  for (let index = open + 1; index < text.length; index++) {
    if (text[index] === '\\') index++;
    else if (text[index] === '`') return index;
  }
  return -1;
}

export function closingDoubleQuote(text: string, open: number): number {
  for (let index = open + 1; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') { index++; continue; }
    if (character === '"') return index;
    if (character === '$' && text[index + 1] === '(') {
      const close = closingParenthesis(text, index + 1);
      if (close < 0) return -1;
      index = close;
    } else if (character === '$' && text[index + 1] === '{') {
      const close = closingBrace(text, index + 1);
      if (close < 0) return -1;
      index = close;
    } else if (character === '`') {
      const close = closingBacktick(text, index);
      if (close < 0) return -1;
      index = close;
    }
  }
  return -1;
}

function skipQuoted(text: string, index: number): number {
  const character = text[index];
  if (character === "'") return closingSingleQuote(text, index);
  if (character === '"') return closingDoubleQuote(text, index);
  return closingBacktick(text, index);
}

export function closingBrace(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') { index++; continue; }
    if (character === "'" || character === '"' || character === '`') {
      const close = skipQuoted(text, index);
      if (close < 0) return -1;
      index = close;
      continue;
    }
    if (character === '$' && text[index + 1] === '(') {
      const close = closingParenthesis(text, index + 1);
      if (close < 0) return -1;
      index = close;
      continue;
    }
    if (character === '$' && text[index + 1] === '{') { depth++; index++; continue; }
    if (index === open && character === '{') { depth++; continue; }
    if (character === '}' && --depth === 0) return index;
  }
  return -1;
}

type CaseState = 'subject' | 'in' | 'pattern' | 'body';

const KEYWORDS_BEFORE_COMMAND: ReadonlySet<string> = new Set(['!', '{', 'do', 'elif', 'else', 'if', 'then', 'time', 'until', 'while']);
const PLAIN_WORD = /[^\s;&|()<>'"`\\$]/;

class ParenthesisScanner {
  private depth = 0;
  private readonly cases: CaseState[] = [];
  private commandStart = true;

  constructor(private readonly text: string) {}

  closing(open: number): number {
    const { text } = this;
    for (let index = open; index < text.length; index++) {
      const character = text[index];
      if (character === '\\') { this.word(null); index++; continue; }
      if (character === "'" || character === '"' || character === '`') {
        const close = skipQuoted(text, index);
        if (close < 0) return -1;
        this.word(null);
        index = close;
        continue;
      }
      if (character === '#' && (index === 0 || /\s/.test(text[index - 1]))) {
        const newline = text.indexOf('\n', index);
        if (newline < 0) return -1;
        index = newline;
        continue;
      }
      if (character === '$' && text[index + 1] === '{') {
        const close = closingBrace(text, index + 1);
        if (close < 0) return -1;
        this.word(null);
        index = close;
        continue;
      }
      if (character === '(') {
        if (this.state() === 'pattern' && text[index - 1] !== '$') continue;
        this.depth++;
        this.commandStart = true;
        continue;
      }
      if (character === ')') {
        if (index > open && this.state() === 'pattern') {
          this.cases[this.cases.length - 1] = 'body';
          this.commandStart = true;
          continue;
        }
        if (--this.depth === 0) return index;
        this.commandStart = false;
        continue;
      }
      if (character === ';' && this.state() === 'body' && (text[index + 1] === ';' || text[index + 1] === '&')) {
        this.cases[this.cases.length - 1] = 'pattern';
        index += text.startsWith(';;&', index) ? 2 : 1;
        continue;
      }
      if (character === '|' && this.state() === 'pattern') continue;
      if (character === ';' || character === '&' || character === '|' || character === '\n') {
        this.commandStart = true;
        continue;
      }
      if (/\s/.test(character) || character === '<' || character === '>') continue;
      let end = index;
      while (end < text.length && PLAIN_WORD.test(text[end])) end++;
      if (end === index) { this.word(null); continue; }
      const complete = end >= text.length || !/['"`\\$]/.test(text[end]);
      this.word(complete ? text.slice(index, end) : null);
      index = end - 1;
    }
    return -1;
  }

  private state(): CaseState | undefined {
    return this.cases[this.cases.length - 1];
  }

  private word(reserved: string | null): void {
    const state = this.state();
    if (state === 'subject') {
      this.cases[this.cases.length - 1] = 'in';
      return;
    }
    if (state === 'in') {
      if (reserved === 'in') this.cases[this.cases.length - 1] = 'pattern';
      return;
    }
    if (state === 'pattern') {
      if (reserved === 'esac') {
        this.cases.pop();
        this.commandStart = false;
      }
      return;
    }
    if (!this.commandStart) return;
    if (reserved === 'case') this.cases.push('subject');
    else if (reserved === 'esac' && state === 'body') this.cases.pop();
    this.commandStart = reserved !== null && KEYWORDS_BEFORE_COMMAND.has(reserved);
  }
}

export function closingParenthesis(text: string, open: number): number {
  return new ParenthesisScanner(text).closing(open);
}
