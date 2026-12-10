import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export type ExitTransaction = 'COMMIT' | 'ROLLBACK';
export type ContinueTransaction = ExitTransaction | 'NONE';

export type ErrorAction =
  | { readonly kind: 'continue'; readonly transaction: ContinueTransaction }
  | { readonly kind: 'exit'; readonly clause: string };

export const CONTINUE_WITHOUT_TRANSACTION: ErrorAction = { kind: 'continue', transaction: 'NONE' };

export type ErrorCondition = 'SQLERROR' | 'OSERROR';

export const EXIT_USAGE: readonly string[] = [
  'Usage: { EXIT | QUIT }\t[ SUCCESS | FAILURE | WARNING | n |',
  '       <variable> | :<bindvariable> ]  [ COMMIT | ROLLBACK ]',
];

const WHENEVER_USAGE: Readonly<Record<ErrorCondition, readonly string[]>> = {
  SQLERROR: [
    'Usage: WHENEVER SQLERROR',
    '     { CONTINUE  [ COMMIT | ROLLBACK | NONE ]',
    '     | EXIT  [ SUCCESS | FAILURE | WARNING | n | <variable> | :<bindvariable> ] ',
    '\t     [ COMMIT | ROLLBACK ] }',
  ],
  OSERROR: [
    'Usage: WHENEVER OSERROR',
    '     { CONTINUE  [ COMMIT | ROLLBACK | NONE ]  |  EXIT [ SUCCESS | FAILURE |',
    '\t WARNING | n | <variable> | :<bindvariable> | OSCODE ]',
    '\t     [ COMMIT | ROLLBACK ] }',
  ],
};

export interface OsError {
  readonly code: number;
  readonly text: string;
}

export const NO_SUCH_FILE: OsError = { code: 2, text: 'No such file or directory' };

export const osMessage = (error: OsError): string => `O/S Message: ${error.text}`;

export interface ExitStatusContext {
  substitution(name: string): string | undefined;
  bind(name: string): { readonly value: unknown } | undefined;
  sqlCode(): number;
  osCode(): number;
}

export interface ExitDecision {
  readonly status: number;
  readonly transaction: ExitTransaction;
  readonly lines: readonly string[];
}

const EXIT_FAILURE = 1;
const STATUS_WORDS: Readonly<Record<string, number>> = { SUCCESS: 0, FAILURE: EXIT_FAILURE, WARNING: 2 };
const STATUS_RANGE = 256;
const NUMERIC_LITERAL = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

const statusOf = (value: number): number => ((Math.trunc(value) % STATUS_RANGE) + STATUS_RANGE) % STATUS_RANGE;

const numericValue = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  return NUMERIC_LITERAL.test(text) ? Number(text) : null;
};

const refused = (lines: readonly string[]): { readonly status: number; readonly lines: readonly string[] } => ({ status: EXIT_FAILURE, lines });

function evaluateStatus(word: string, context: ExitStatusContext): { readonly status: number; readonly lines: readonly string[] } {
  const upper = word.toUpperCase();
  if (upper in STATUS_WORDS) return { status: STATUS_WORDS[upper], lines: [] };
  if (NUMERIC_LITERAL.test(word)) return { status: statusOf(Number(word)), lines: [] };
  if (upper === 'SQL.SQLCODE') return { status: statusOf(context.sqlCode()), lines: [] };
  if (upper === 'SQL.OSCODE') return { status: statusOf(context.osCode()), lines: [] };
  if (word.startsWith(':')) {
    const bind = context.bind(word.slice(1).toUpperCase());
    if (bind === undefined) return refused(EXIT_USAGE);
    const value = numericValue(bind.value);
    return value === null ? refused([ORACLE_ERRORS.SP2_0670, ...EXIT_USAGE]) : { status: statusOf(value), lines: [] };
  }
  const substituted = context.substitution(upper);
  if (substituted === undefined) return refused([oracleError(ORACLE_ERRORS.SP2_0584, word), ...EXIT_USAGE]);
  const value = numericValue(substituted);
  return value === null ? refused([oracleError(ORACLE_ERRORS.SP2_0584, upper), ...EXIT_USAGE]) : { status: statusOf(value), lines: [] };
}

export function decideExit(clause: string, context: ExitStatusContext): ExitDecision {
  const words = clause.replace(/;\s*$/, '').trim().split(/\s+/).filter(word => word !== '');
  const last = words.length > 0 ? words[words.length - 1].toUpperCase() : '';
  const transaction: ExitTransaction = last === 'ROLLBACK' ? 'ROLLBACK' : 'COMMIT';
  if (last === 'COMMIT' || last === 'ROLLBACK') words.pop();
  if (words.length > 1) return { transaction, ...refused(EXIT_USAGE) };
  if (words.length === 0) return { status: 0, transaction, lines: [] };
  return { transaction, ...evaluateStatus(words[0], context) };
}

export type WheneverOutcome =
  | { readonly kind: 'set'; readonly condition: ErrorCondition; readonly action: ErrorAction }
  | { readonly kind: 'usage'; readonly lines: readonly string[] };

const CONTINUE_TRANSACTIONS: readonly ContinueTransaction[] = ['COMMIT', 'ROLLBACK', 'NONE'];

export function wheneverCondition(command: string): ErrorCondition | null {
  const match = /^WHENEVER\s+(\S+?);?(?:\s|$)/i.exec(command.trim());
  const condition = match?.[1].toUpperCase();
  return condition === 'SQLERROR' || condition === 'OSERROR' ? condition : null;
}

export function parseWhenever(condition: ErrorCondition, command: string): WheneverOutcome {
  const words = command.trim().replace(/;\s*$/, '').split(/\s+/).slice(2);
  const verb = words[0]?.toUpperCase();
  if (verb === 'EXIT') return { kind: 'set', condition, action: { kind: 'exit', clause: words.slice(1).join(' ') } };
  if (verb === 'CONTINUE') {
    const transaction = (words[1]?.toUpperCase() ?? 'NONE') as ContinueTransaction;
    if (words.length <= 2 && CONTINUE_TRANSACTIONS.includes(transaction)) return { kind: 'set', condition, action: { kind: 'continue', transaction } };
  }
  return { kind: 'usage', lines: WHENEVER_USAGE[condition] };
}
