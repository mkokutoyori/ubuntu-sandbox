import { ORACLE_ERRORS, oracleError } from '../OracleConfig';

export interface PasswordCandidate {
  readonly username: string;
  readonly password: string;
  readonly oldPassword?: string;
  readonly databaseName: string;
}

type PasswordFunction = (candidate: PasswordCandidate) => string | null;

interface Composition {
  readonly chars: number;
  readonly letter?: number;
  readonly uppercase?: number;
  readonly lowercase?: number;
  readonly digit?: number;
  readonly special?: number;
}

const APPLICATION_ERROR = 'ORA-20000: ';
const reasonOf = (template: string, ...values: readonly string[]): string => APPLICATION_ERROR + oracleError(template, ...values).replace(/^ORA-\d+: /, '');
const countOf = (text: string, pattern: RegExp): number => [...text].filter(character => pattern.test(character)).length;
const reversed = (text: string): string => [...text].reverse().join('');
const contains = (text: string, part: string): boolean => part !== '' && text.toLowerCase().includes(part.toLowerCase());
const same = (left: string, right: string): boolean => left.toLowerCase() === right.toLowerCase();

function complexityFault(password: string, required: Composition): string | null {
  if (password.includes('"')) return reasonOf(ORACLE_ERRORS.ORA_28212);
  if (password.length < required.chars) return reasonOf(ORACLE_ERRORS.ORA_28206, String(required.chars));
  const rules: readonly (readonly [number | undefined, RegExp, string])[] = [
    [required.letter, /\p{L}/u, ORACLE_ERRORS.ORA_28213],
    [required.uppercase, /\p{Lu}/u, ORACLE_ERRORS.ORA_28214],
    [required.lowercase, /\p{Ll}/u, ORACLE_ERRORS.ORA_28215],
    [required.digit, /\d/, ORACLE_ERRORS.ORA_28216],
    [required.special, /[^\p{L}\d]/u, ORACLE_ERRORS.ORA_28217],
  ];
  for (const [minimum, pattern, template] of rules) {
    if (minimum !== undefined && countOf(password, pattern) < minimum) return reasonOf(template, String(minimum));
  }
  return null;
}

function editDistance(from: string, to: string): number {
  let previous = Array.from({ length: to.length + 1 }, (_, index) => index);
  for (let i = 1; i <= from.length; i++) {
    const current = [i];
    for (let j = 1; j <= to.length; j++) {
      current[j] = from[i - 1] === to[j - 1] ? previous[j - 1] : 1 + Math.min(previous[j], current[j - 1], previous[j - 1]);
    }
    previous = current;
  }
  return previous[to.length];
}

const tooClose = (candidate: PasswordCandidate, minimum: number): boolean =>
  candidate.oldPassword !== undefined && candidate.oldPassword !== '' && editDistance(candidate.oldPassword, candidate.password) < minimum;

const resemblanceFault = (candidate: PasswordCandidate, minimum: number, spelled: string): string | null =>
  tooClose(candidate, minimum) ? reasonOf(ORACLE_ERRORS.ORA_28211, spelled) : null;

const LARGEST_SUFFIX = 100;
const isNumbered = (password: string, stem: string): boolean => {
  const suffix = same(password.slice(0, stem.length), stem) ? password.slice(stem.length) : '';
  return /^[1-9]\d*$/.test(suffix) && Number(suffix) <= LARGEST_SUFFIX;
};

const SIMPLE_WORDS: ReadonlySet<string> = new Set(['welcome', 'database', 'account', 'user', 'password', 'oracle', 'computer', 'abcd']);
const SIMPLE_WORDS_11G: ReadonlySet<string> = new Set(['welcome1', 'database1', 'account1', 'user1234', 'password1', 'oracle123', 'computer1', 'abcdefg1', 'change_on_install']);

const BUILT_IN_FUNCTIONS: ReadonlyMap<string, PasswordFunction> = new Map<string, PasswordFunction>([
  ['ORA12C_VERIFY_FUNCTION', candidate => {
    const { username, password, databaseName } = candidate;
    const fault = complexityFault(password, { chars: 8, letter: 1, digit: 1, special: 1 });
    if (fault) return fault;
    if (contains(password, username)) return reasonOf(ORACLE_ERRORS.ORA_28207);
    if (contains(password, reversed(username))) return reasonOf(ORACLE_ERRORS.ORA_28208);
    if (contains(password, databaseName)) return reasonOf(ORACLE_ERRORS.ORA_28209);
    if (contains(password, 'oracle')) return reasonOf(ORACLE_ERRORS.ORA_28210);
    return resemblanceFault(candidate, 3, 'three');
  }],
  ['ORA12C_STRONG_VERIFY_FUNCTION', candidate =>
    complexityFault(candidate.password, { chars: 9, uppercase: 2, lowercase: 2, digit: 2, special: 2 }) ?? resemblanceFault(candidate, 4, 'four')],
  ['ORA12C_STIG_VERIFY_FUNCTION', candidate =>
    complexityFault(candidate.password, { chars: 15, uppercase: 1, lowercase: 1, digit: 1, special: 1 }) ?? resemblanceFault(candidate, 8, 'eight')],
  ['VERIFY_FUNCTION_11G', candidate => {
    const { username, password, databaseName } = candidate;
    const fault = complexityFault(password, { chars: 8, letter: 1, digit: 1 });
    if (fault) return fault;
    if (same(password, username)) return 'ORA-20002: Password same as or similar to user';
    if (isNumbered(password, username)) return 'ORA-20005: Password same as or similar to username ';
    if (same(password, reversed(username))) return 'ORA-20003: Password same as username reversed';
    if (same(password, databaseName)) return 'ORA-20004: Password same as or similar to server name';
    if (isNumbered(password, databaseName)) return 'ORA-20005: Password same as or similar to server name ';
    if (SIMPLE_WORDS_11G.has(password.toLowerCase())) return 'ORA-20006: Password too simple';
    if (isNumbered(password, 'oracle')) return 'ORA-20006: Password too simple ';
    return tooClose(candidate, 3) ? 'ORA-20011: Password should differ from the old password by at least 3 characters' : null;
  }],
  ['VERIFY_FUNCTION', candidate => {
    if (same(candidate.password, candidate.username)) return 'ORA-20001: Password same as or similar to user';
    const fault = complexityFault(candidate.password, { chars: 4, letter: 1, digit: 1, special: 1 });
    if (fault) return fault;
    if (SIMPLE_WORDS.has(candidate.password.toLowerCase())) return 'ORA-20002: Password too simple';
    return tooClose(candidate, 3) ? 'ORA-20004: Password should differ by atleast 3 characters' : null;
  }],
]);

export const builtInPasswordFunction = (name: string): PasswordFunction | undefined => BUILT_IN_FUNCTIONS.get(name.toUpperCase());

export type SitePasswordFunction =
  | { readonly kind: 'missing' }
  | { readonly kind: 'invalid-signature' }
  | { readonly kind: 'callable'; readonly fault: (candidate: PasswordCandidate) => string | null };

export interface PasswordSite {
  databaseName(): string;
  functionNamed(name: string): SitePasswordFunction;
}
