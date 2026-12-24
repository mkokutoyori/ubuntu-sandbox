import type { CryptMethod } from '@/crypto/passwords';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

export const batchPasswordUsage = (program: string): string => [
  `Usage: ${program} [options]`, '', 'Options:',
  '  -c, --crypt-method METHOD     the crypt method (one of NONE DES MD5 SHA256 SHA512)',
  '  -e, --encrypted               supplied passwords are encrypted',
  '  -h, --help                    display this help message and exit',
  '  -m, --md5                     encrypt the clear text password using',
  '                                the MD5 algorithm',
  '  -R, --root CHROOT_DIR         directory to chroot into',
  '  -s, --sha-rounds              number of rounds for the SHA or BCRYPT',
  '                                crypt algorithms', '', '',
].join('\n');

const LONG_OPTIONS: readonly LongOption[] = [
  { name: 'crypt-method', letter: 'c', takesArgument: true }, { name: 'encrypted', letter: 'e', takesArgument: false },
  { name: 'help', letter: 'h', takesArgument: false }, { name: 'md5', letter: 'm', takesArgument: false },
  { name: 'root', letter: 'R', takesArgument: true }, { name: 'sha-rounds', letter: 's', takesArgument: true },
];

const METHODS: Readonly<Record<string, CryptMethod | null>> = { NONE: null, DES: 'des', MD5: 'md5', SHA256: 'sha256', SHA512: 'sha512' };
const DEFAULT_SHA_ROUNDS = 5000;
const MIN_SHA_ROUNDS = 1000;
const MAX_SHA_ROUNDS = 999_999_999;
const INTEGER = /^\s*[+-]?(?:0[xX][0-9a-fA-F]+|\d+)$/;

export interface BatchPasswordResult { readonly output: string; readonly stderr: string; readonly exitCode: number }

export interface BatchPasswordRequest { method: CryptMethod | null; throughPam: boolean; rounds: number | null; root: string }

export function batchPasswordRequest(program: string, directoryExists: (path: string) => boolean, args: readonly string[]): BatchPasswordRequest | BatchPasswordResult {
  const usage = batchPasswordUsage(program);
  const failure = (message: string): BatchPasswordResult => ({ output: '', stderr: message, exitCode: 1 });
  const refused = (message: string): BatchPasswordResult => ({ output: '', stderr: `${message}\n${usage}`, exitCode: 2 });
  let method: string | null = null;
  let rounds: number | null = null;
  let encrypted = false;
  let md5 = false;
  let root = '';
  for (const option of shortOptions(args, 'c:ehmR:s:', LONG_OPTIONS)) {
    if (option.kind === 'operand') continue;
    if (option.kind !== 'option') return refused(getoptDiagnostic(program, option));
    const value = option.argument ?? '';
    if (option.letter === 'h') return { output: usage, stderr: '', exitCode: 0 };
    if (option.letter === 'e') encrypted = true;
    else if (option.letter === 'm') md5 = true;
    else if (option.letter === 'c') method = value;
    else if (option.letter === 'R') {
      if (!value.startsWith('/')) return failure(`${program}: invalid chroot path '${value}'`);
      if (!directoryExists(value)) return failure(`${program}: cannot access chroot directory ${value}: No such file or directory`);
      root = value.replace(/\/+$/, '');
    } else {
      if (!INTEGER.test(value)) return refused(`${program}: invalid numeric argument '${value}'`);
      rounds = Number(value);
    }
  }
  if (rounds !== null && method === null) return refused(`${program}: -s flag is only allowed with the -c flag`);
  if ((encrypted && (md5 || method !== null)) || (md5 && method !== null)) return refused(`${program}: the -c, -e, and -m flags are exclusive`);
  if (method !== null && !(method in METHODS)) return refused(`${program}: unsupported crypt method: ${method}`);
  return { method: md5 ? 'md5' : method === null ? null : METHODS[method], throughPam: !encrypted && !md5 && method === null, rounds, root };
}

export function shaRounds(rounds: number | null): number | null {
  if (rounds === null || rounds === 0) return null;
  return Math.min(MAX_SHA_ROUNDS, Math.max(MIN_SHA_ROUNDS, rounds || DEFAULT_SHA_ROUNDS));
}

