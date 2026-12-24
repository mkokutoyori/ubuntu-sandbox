import { hashPassword, type CryptMethod } from '@/crypto/passwords';
import { getoptDiagnostic, shortOptions, type LongOption } from '../commands/Getopt';

const PROGRAM = 'chpasswd';
const USAGE = [
  `Usage: ${PROGRAM} [options]`, '', 'Options:',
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

export interface ChpasswdHost {
  readonly callerIsRoot: boolean;
  readonly today: number;
  directoryExists(path: string): boolean;
  readFile(path: string): string | null;
  writeFile(path: string, content: string): void;
  userExists(name: string): boolean;
  changeThroughPam(name: string, password: string): string | null;
  storeHash(name: string, hash: string): void;
}

export interface ChpasswdResult { readonly output: string; readonly stderr: string; readonly exitCode: number }

interface Request { method: CryptMethod | null; throughPam: boolean; rounds: number | null; root: string }

const failure = (...lines: string[]): ChpasswdResult => ({ output: '', stderr: lines.join('\n'), exitCode: 1 });
const refused = (message: string): ChpasswdResult => ({ output: '', stderr: `${message}\n${USAGE}`, exitCode: 2 });

function requestOf(host: ChpasswdHost, args: readonly string[]): Request | ChpasswdResult {
  let method: string | null = null;
  let rounds: number | null = null;
  let encrypted = false;
  let md5 = false;
  let root = '';
  for (const option of shortOptions(args, 'c:ehmR:s:', LONG_OPTIONS)) {
    if (option.kind === 'operand') continue;
    if (option.kind !== 'option') return refused(getoptDiagnostic(PROGRAM, option));
    const value = option.argument ?? '';
    if (option.letter === 'h') return { output: USAGE, stderr: '', exitCode: 0 };
    if (option.letter === 'e') encrypted = true;
    else if (option.letter === 'm') md5 = true;
    else if (option.letter === 'c') method = value;
    else if (option.letter === 'R') {
      if (!value.startsWith('/')) return failure(`${PROGRAM}: invalid chroot path '${value}'`);
      if (!host.directoryExists(value)) return failure(`${PROGRAM}: cannot access chroot directory ${value}: No such file or directory`);
      root = value.replace(/\/+$/, '');
    } else {
      if (!INTEGER.test(value)) return refused(`${PROGRAM}: invalid numeric argument '${value}'`);
      rounds = Number(value);
    }
  }
  if (rounds !== null && method === null) return refused(`${PROGRAM}: -s flag is only allowed with the -c flag`);
  if ((encrypted && (md5 || method !== null)) || (md5 && method !== null)) return refused(`${PROGRAM}: the -c, -e, and -m flags are exclusive`);
  if (method !== null && !(method in METHODS)) return refused(`${PROGRAM}: unsupported crypt method: ${method}`);
  return { method: md5 ? 'md5' : method === null ? null : METHODS[method], throughPam: !encrypted && !md5 && method === null, rounds, root };
}

function shaRounds(rounds: number | null): number | null {
  if (rounds === null || rounds === 0) return null;
  return Math.min(MAX_SHA_ROUNDS, Math.max(MIN_SHA_ROUNDS, rounds || DEFAULT_SHA_ROUNDS));
}

interface AccountStore {
  userExists(name: string): boolean;
  change(changes: ReadonlyMap<string, string>): void;
}

function accountsUnder(host: ChpasswdHost, root: string): AccountStore | null {
  if (root === '') return { userExists: (name) => host.userExists(name), change: (changes) => changes.forEach((hash, name) => host.storeHash(name, hash)) };
  const passwd = host.readFile(`${root}/etc/passwd`);
  if (passwd === null) return null;
  const names = new Set(passwd.split('\n').map((line) => line.split(':')[0]));
  const shadowPath = `${root}/etc/shadow`;
  return {
    userExists: (name) => name !== '' && names.has(name),
    change: (changes) => {
      const lines = (host.readFile(shadowPath) ?? '').split('\n').filter((line) => line !== '');
      const kept = lines.map((line) => {
        const fields = line.split(':');
        const hash = changes.get(fields[0]);
        return hash === undefined ? line : [fields[0], hash, String(host.today), ...fields.slice(3)].join(':');
      });
      const known = new Set(lines.map((line) => line.split(':')[0]));
      const added = [...changes].filter(([name]) => !known.has(name)).map(([name, hash]) => `${name}:${hash}:${host.today}:0:99999:7:::`);
      host.writeFile(shadowPath, [...kept, ...added].map((line) => `${line}\n`).join(''));
    },
  };
}

export function runChpasswd(host: ChpasswdHost, args: readonly string[], input: string): ChpasswdResult {
  const request = requestOf(host, args);
  if ('exitCode' in request) return request;
  const accounts = accountsUnder(host, request.root);
  const throughPam = request.throughPam && request.root === '';
  if (!throughPam && !host.callerIsRoot) {
    return failure(`${PROGRAM}: Permission denied.`, `${PROGRAM}: cannot lock /etc/passwd; try again later.`);
  }
  if (accounts === null) return failure(`${PROGRAM}: cannot open /etc/passwd`);
  const method = request.throughPam ? 'yescrypt' : request.method;
  const problems: string[] = [];
  const changes = new Map<string, string>();
  const lines = input.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  lines.forEach((text, index) => {
    const line = index + 1;
    const colon = text.indexOf(':');
    if (colon < 0) {
      problems.push(`${PROGRAM}: line ${line}: missing new password`);
      return;
    }
    const name = text.slice(0, colon);
    const password = text.slice(colon + 1);
    if (throughPam) {
      const error = host.changeThroughPam(name, password);
      if (error !== null) problems.push(`${PROGRAM}: (user ${name}) pam_chauthtok() failed, error:\n${error}`, `${PROGRAM}: (line ${line}, user ${name}) password not changed`);
    } else if (!accounts.userExists(name)) {
      problems.push(`${PROGRAM}: line ${line}: user '${name}' does not exist`);
    } else {
      changes.set(name, method === null ? password : hashPassword(password, { method, rounds: shaRounds(request.rounds) }));
    }
  });
  if (problems.length > 0) return failure(...problems, ...(throughPam ? [] : [`${PROGRAM}: error detected, changes ignored`]));
  accounts.change(changes);
  return { output: '', stderr: '', exitCode: 0 };
}
