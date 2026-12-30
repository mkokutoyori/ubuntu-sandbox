export type WordClass =
  | 'BEGIN' | 'END' | 'BEGINFILE' | 'ENDFILE' | 'break' | 'case' | 'continue' | 'default' | 'delete' | 'do' | 'else' | 'exit' | 'for' | 'function' | 'getline' | 'if' | 'in'
  | 'include' | 'load' | 'namespace' | 'next' | 'nextfile' | 'print' | 'printf' | 'return' | 'switch' | 'while' | 'builtin' | 'length';

export interface ReservedWord {
  readonly class: WordClass;
  readonly gnu: boolean;
  readonly notPosix: boolean;
  readonly arguments: readonly number[] | null;
}

const word = (wordClass: WordClass, gnu = false, args: readonly number[] | null = null, notPosix = false): ReservedWord => ({ class: wordClass, gnu, notPosix, arguments: args });
const builtin = (gnu: boolean, ...args: number[]): ReservedWord => word('builtin', gnu, args.length === 0 ? null : args);

export const RESERVED: Readonly<Record<string, ReservedWord>> = {
  BEGIN: word('BEGIN'), BEGINFILE: word('BEGINFILE', true), END: word('END'), ENDFILE: word('ENDFILE', true), and: builtin(true), asort: builtin(true, 1, 2, 3), asorti: builtin(true, 1, 2, 3),
  atan2: builtin(false, 2), bindtextdomain: builtin(true, 1, 2), break: word('break'), case: word('case', true), close: builtin(false, 1, 2), compl: builtin(true, 1), continue: word('continue'),
  cos: builtin(false, 1), dcgettext: builtin(true, 1, 2, 3), dcngettext: builtin(true, 1, 2, 3, 4, 5), default: word('default', true), delete: word('delete'), do: word('do'), else: word('else'),
  exit: word('exit'), exp: builtin(false, 1), fflush: builtin(false, 0, 1), for: word('for'), func: word('function', false, null, true), function: word('function'), gensub: builtin(true, 3, 4),
  getline: word('getline'), gsub: builtin(false, 2, 3), if: word('if'), in: word('in'), include: word('include', true), index: builtin(false, 2), int: builtin(false, 1), isarray: builtin(true, 1),
  length: word('length', false, [0, 1]), load: word('load', true), log: builtin(false, 1), lshift: builtin(true, 2), match: builtin(false, 2, 3), mktime: builtin(true, 1, 2),
  namespace: word('namespace', true), next: word('next'), nextfile: word('nextfile'), or: builtin(true), patsplit: builtin(true, 2, 3, 4), print: word('print'), printf: word('printf'),
  rand: builtin(false, 0), return: word('return'), rshift: builtin(true, 2), sin: builtin(false, 1), split: builtin(false, 2, 3, 4), sprintf: builtin(false), sqrt: builtin(false, 1),
  srand: builtin(false, 0, 1), strftime: builtin(true, 0, 1, 2, 3), strtonum: builtin(true, 1), sub: builtin(false, 2, 3), substr: builtin(false, 2, 3), switch: word('switch', true),
  system: builtin(false, 1), systime: builtin(true, 0), tolower: builtin(false, 1), toupper: builtin(false, 1), typeof: builtin(true, 1, 2), while: word('while'), xor: builtin(true),
};

export const SPECIAL_VARIABLES: ReadonlySet<string> = new Set([
  'ARGC', 'ARGIND', 'ARGV', 'BINMODE', 'CONVFMT', 'ENVIRON', 'ERRNO', 'FIELDWIDTHS', 'FILENAME', 'FNR', 'FS', 'FPAT', 'IGNORECASE', 'LINT', 'PREC', 'NF', 'NR', 'OFMT', 'OFS', 'ORS',
  'PROCINFO', 'RLENGTH', 'ROUNDMODE', 'RS', 'RSTART', 'RT', 'SUBSEP', 'TEXTDOMAIN',
]);

export interface Dialect {
  readonly traditional: boolean;
  readonly posix: boolean;
}

export function reservedWord(name: string, { traditional, posix }: Dialect): ReservedWord | null {
  const found = Object.prototype.hasOwnProperty.call(RESERVED, name) ? RESERVED[name] : undefined;
  if (found === undefined || (traditional && found.gnu) || (posix && found.notPosix)) return null;
  return found;
}
