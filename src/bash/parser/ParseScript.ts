import type { ShellProgram } from '@/bash/runtime/ShellInvocation';
import { BashLexer, type ExtglobPolicy } from '@/bash/lexer/BashLexer';
import { TokenType, type Token } from '@/bash/lexer/Token';
import { closingBacktick, closingParenthesis } from '@/bash/lexer/Spans';
import { BashParser } from './BashParser';
import { ParserError } from './ParserError';
import { describeLexerError, describeParserError, type SyntaxFailure } from './SyntaxFailure';
import type { Program } from './ASTNode';

const NESTED_SCRIPT_TOKENS: ReadonlySet<TokenType> = new Set([
  TokenType.CMD_SUB, TokenType.CMD_SUB_BACKTICK, TokenType.PROC_SUB_IN, TokenType.PROC_SUB_OUT,
]);

function restate(failure: SyntaxFailure, token: Token, source: string, firstLine: number): SyntaxFailure {
  const line = token.position.line;
  const outerText = source.split('\n')[line - firstLine] ?? '';
  const [head] = failure.diagnostics;
  if (head === undefined) return failure;
  const endOfInput = head.text === 'syntax error: unexpected end of file';
  if (!endOfInput && !head.text.startsWith('syntax error near')) return failure;
  return {
    line,
    diagnostics: [
      { line, text: endOfInput ? "syntax error near unexpected token `)'" : head.text },
      { line, text: `\`${outerText}'` },
    ],
  };
}

export interface SubstitutionSpan {
  readonly start: number;
  readonly end: number;
  readonly body: string;
}

export function quotedSubstitutions(text: string): SubstitutionSpan[] {
  const found: SubstitutionSpan[] = [];
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '\\') { at++; continue; }
    if (text[at] !== '$' || text[at + 1] !== '(' || text[at + 2] === '(') continue;
    const close = closingParenthesis(text, at + 1);
    if (close < 0) break;
    found.push({ start: at, end: close + 1, body: text.slice(at + 2, close) });
    at = close;
  }
  return found;
}

const LIST_ENDERS: ReadonlySet<string> = new Set(['fi', 'done', 'esac', '}', 'then', 'do', 'elif', 'else', ';;', ')']);

function straysAtListEnd(error: ParserError | null): boolean {
  const token = error?.detail.token;
  return token !== undefined && error?.detail.expecting === undefined && token.type !== TokenType.EOF && LIST_ENDERS.has(token.value);
}

export function tokensBeforeStray(tokens: readonly Token[], error: ParserError): readonly Token[] | null {
  if (!straysAtListEnd(error)) return null;
  const at = tokens.indexOf(error.detail.token!);
  return at < 0 ? null : [...tokens.slice(0, at), tokens[tokens.length - 1]];
}

function dashNestedFailure(body: string, backtick: boolean, line: number): SyntaxFailure | null {
  if (body.trim() === '') return null;
  const text = backtick ? body : `(${body})`;
  const { tokens, error: lexerError } = new BashLexer('dash').tokenizeRecovering(text, true, line, 'always');
  const deeper = nestedFailure(tokens, text, line, 'always', 'dash');
  if (deeper !== null) return deeper;
  const { error } = new BashParser('dash').parseRecovering(tokens, Infinity);
  if (error !== null && (lexerError === null || error.detail.token?.type !== TokenType.EOF)) {
    if (!straysAtListEnd(error)) return describeParserError(error, text, line);
    if (backtick) return null;
    return describeParserError(error.detail.token?.value === ')' ? error : new ParserError(error.message, error.position, { ...error.detail, expecting: ')' }), text, line);
  }
  return lexerError === null ? null : describeLexerError(lexerError, text, line);
}

function quotedBackticks(text: string): string[] {
  const found: string[] = [];
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '\\') { at++; continue; }
    if (text[at] !== '`') continue;
    const close = closingBacktick(text, at);
    if (close < 0) break;
    found.push(text.slice(at + 1, close));
    at = close;
  }
  return found;
}

function nestedFailure(tokens: readonly Token[], source: string, firstLine: number, extglob: ExtglobPolicy, dialect: ShellProgram): SyntaxFailure | null {
  for (const token of tokens) {
    const backtick = token.type === TokenType.CMD_SUB_BACKTICK;
    if (backtick && dialect === 'bash') continue;
    const bodies = NESTED_SCRIPT_TOKENS.has(token.type) ? [token.value]
      : token.type === TokenType.DOUBLE_QUOTED ? quotedSubstitutions(token.value).map((span) => span.body) : [];
    if (dialect === 'dash') {
      const legacy = backtick ? bodies : token.type === TokenType.DOUBLE_QUOTED ? quotedBackticks(token.value) : [];
      const failure = (backtick ? [] : bodies).map((body) => dashNestedFailure(body, false, token.position.line)).find((found) => found !== null)
        ?? legacy.map((body) => dashNestedFailure(body, true, 1)).find((found) => found !== null);
      if (failure) return { ...failure, line: token.position.line };
      continue;
    }
    for (const body of bodies) {
      const inner = parseScript(body, token.position.line, extglob, dialect);
      if (inner.syntaxFailure !== undefined) return { ...restate(inner.syntaxFailure, token, source, firstLine), inSubstitution: true };
    }
  }
  return null;
}

export function parseScript(source: string, firstLine = 1, extglob: ExtglobPolicy = 'always', dialect: ShellProgram = 'bash'): Program {
  const { tokens, error: lexerError, warnings } = new BashLexer(dialect).tokenizeRecovering(source, true, firstLine, extglob);
  const nested = nestedFailure(tokens, source, firstLine, extglob, dialect);
  const limit = Math.min(lexerError?.position.line ?? Infinity, nested?.line ?? Infinity);
  const { program, error: parserError, resumeLine } = new BashParser(dialect).parseRecovering(tokens, limit);
  const lines = source === '' ? [] : source.split('\n');
  if (source.endsWith('\n')) lines.pop();
  const withInput: Program = { ...program, input: { firstLine, lines } };
  const withWarnings: Program = warnings.length === 0 ? withInput : { ...withInput, warnings };
  const parserFirst = parserError !== null && (lexerError === null || parserError.detail.token?.type !== TokenType.EOF);
  const candidates: SyntaxFailure[] = [];
  if (parserFirst) candidates.push(describeParserError(parserError, source, firstLine));
  if (nested !== null) candidates.push(nested);
  if (candidates.length === 0 && lexerError !== null) candidates.push(describeLexerError(lexerError, source, firstLine));
  if (candidates.length === 0) return withWarnings;
  const earliest = candidates.reduce((best, next) => (next.line < best.line ? next : best));
  const resume = extglob === 'declared'
    ? { resume: { line: resumeLine, source: source.split('\n').slice(resumeLine - firstLine).join('\n') } }
    : {};
  return { ...withWarnings, syntaxFailure: earliest, ...resume };
}
