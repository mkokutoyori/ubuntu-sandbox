import type { HistoryExpansionOutcome } from './HistoryExpansion';
import { BashLexer } from '@/bash/lexer/BashLexer';
import { TokenType, type Token } from '@/bash/lexer/Token';

export type TypedLine =
  | { readonly kind: 'run'; readonly line: string; readonly echo: string }
  | { readonly kind: 'edit'; readonly line: string }
  | { readonly kind: 'stop'; readonly output: string };

const NO_SEMICOLON_AFTER: ReadonlySet<TokenType> = new Set([
  TokenType.NEWLINE, TokenType.LBRACE, TokenType.LPAREN, TokenType.SEMI, TokenType.AMP, TokenType.PIPE,
  TokenType.DSEMI, TokenType.SEMI_AMP, TokenType.DSEMI_AMP, TokenType.AND_IF, TokenType.OR_IF,
]);
const COMMAND_STARTERS: ReadonlySet<TokenType> = new Set([...NO_SEMICOLON_AFTER, TokenType.RPAREN]);
const OPENING_WORDS: ReadonlySet<string> = new Set(['case', 'do', 'else', 'elif', 'if', 'then', 'until', 'while', 'in']);
const QUOTED: ReadonlySet<TokenType> = new Set([TokenType.SINGLE_QUOTED, TokenType.DOUBLE_QUOTED, TokenType.CMD_SUB, TokenType.CMD_SUB_BACKTICK]);

function reservedWord(tokens: readonly Token[], index: number): string | null {
  const token = tokens[index];
  if (token === undefined || token.type !== TokenType.WORD) return null;
  const before = tokens[index - 1];
  const starts = before === undefined || COMMAND_STARTERS.has(before.type)
    || (OPENING_WORDS.has(before.value) && reservedWord(tokens, index - 1) !== null);
  if (starts) return token.value;
  const loopHead = tokens[index - 2];
  return token.value === 'in' && loopHead !== undefined && ['for', 'case', 'select'].includes(loopHead.value) ? 'in' : null;
}

function insideCase(tokens: readonly Token[]): boolean {
  let depth = 0;
  tokens.forEach((_token, index) => {
    const word = reservedWord(tokens, index);
    if (word === 'case') depth++;
    else if (word === 'esac') depth--;
  });
  return depth > 0;
}

function joint(before: readonly Token[], next: string): string {
  const last = before.at(-1);
  const previous = before.at(-2);
  if (last === undefined || NO_SEMICOLON_AFTER.has(last.type)) return ' ';
  if (last.type === TokenType.RPAREN) return previous?.type === TokenType.LPAREN || insideCase(before) ? ' ' : '; ';
  const head = previous === undefined ? null : reservedWord(before, before.length - 2);
  if (head === 'function') return ' ';
  if (head === 'for') return /^\s*in/.test(next) ? ' ' : ';';
  if (head === 'case') return ' ';
  const word = reservedWord(before, before.length - 1);
  if (word !== null && OPENING_WORDS.has(word)) return ' ';
  return next.trim() === '' ? '' : '; ';
}

function comments(line: string): boolean {
  return /^\s*#/.test(line);
}

export function historyEntryOf(typed: string, literal: boolean): string {
  if (literal || !typed.includes('\n')) return typed;
  const { tokens } = new BashLexer().tokenizeRecovering(typed);
  if (tokens.some((token) => token.type === TokenType.HEREDOC)) return `${typed}\n`;
  const words = tokens.filter((token) => token.type !== TokenType.EOF);
  const lines = typed.split('\n');
  let entry = lines[0];
  let offset = lines[0].length;
  let afterComment = false;
  for (const line of lines.slice(1)) {
    const at = offset;
    offset += 1 + line.length;
    const ending = words.findIndex((token) => token.type === TokenType.NEWLINE && token.position.offset === at);
    const spanning = words.filter((token) => token.position.offset < at).at(-1);
    if (ending < 0 && spanning !== undefined && QUOTED.has(spanning.type)) { entry += `\n${line}`; continue; }
    if (/(^|[^\\])(\\\\)*\\$/.test(entry) && ending < 0) { entry = entry.slice(0, -1) + line; continue; }
    if (comments(line)) { afterComment = true; continue; }
    const separator = afterComment || /(^|\s)#/.test(entry.split('\n').at(-1) ?? '') ? '\n'
      : joint(words.slice(0, ending < 0 ? undefined : ending), line);
    entry += (entry.endsWith('\n') && separator.startsWith(';') ? separator.slice(1) : separator) + line;
    afterComment = false;
  }
  return entry;
}

function hereDocumentSpans(typed: string): readonly { readonly start: number; readonly end: number }[] {
  if (!typed.includes('<<') || !typed.includes('\n')) return [];
  return new BashLexer().tokenizeRecovering(typed).tokens.flatMap(({ hereDocument }) => (hereDocument === undefined ? [] : [hereDocument]));
}

export function expandTypedCommand(typed: string, expand: (text: string) => HistoryExpansionOutcome): HistoryExpansionOutcome {
  const bodies = hereDocumentSpans(typed);
  if (bodies.length === 0) return expand(typed);
  let kind: 'unchanged' | 'expanded' | 'print' = 'unchanged';
  let line = '';
  let at = 0;
  for (const { start, end } of [...bodies, { start: typed.length, end: typed.length }]) {
    const outcome = expand(typed.slice(at, start));
    if (outcome.kind === 'error') return outcome;
    if (outcome.kind !== 'unchanged' && kind !== 'print') kind = outcome.kind;
    line += outcome.line + typed.slice(start, end);
    at = end;
  }
  return { kind, line };
}
