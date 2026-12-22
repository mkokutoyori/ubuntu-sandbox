import { IAM_PATHS } from './fs/IamPaths';

export type AccountFileOpen = readonly [path: string, exitCode: number];

export interface AccountFacts {
  userExists(name: string): boolean;
  groupExists(name: string): boolean;
  fileExists(path: string): boolean;
  currentUser(): string;
}

const PASSWD_FILES: readonly AccountFileOpen[] = [[IAM_PATHS.passwd, 1], [IAM_PATHS.shadow, 1]];
const GROUP_FILES: readonly AccountFileOpen[] = [[IAM_PATHS.group, 10], [IAM_PATHS.gshadow, 10]];

const VALUED_OPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  useradd: new Set(['-b', '-c', '-d', '-e', '-f', '-g', '-G', '-k', '-K', '-p', '-R', '-P', '-s', '-u', '-Z']),
  usermod: new Set(['-c', '-d', '-e', '-f', '-g', '-G', '-l', '-p', '-R', '-P', '-s', '-u', '-v', '-V', '-w', '-W', '-Z']),
  userdel: new Set(['-R', '-P', '-Z']),
  groupadd: new Set(['-g', '-K', '-p', '-R', '-P']),
  groupdel: new Set(['-R', '-P']),
  groupmod: new Set(['-g', '-n', '-p', '-R', '-P']),
  gpasswd: new Set(['-a', '-d', '-A', '-M', '-Q']),
  chage: new Set(['-d', '-E', '-I', '-m', '-M', '-R', '-P', '-W']),
  chsh: new Set(['-s', '-R']),
  chfn: new Set(['-f', '-h', '-o', '-r', '-R', '-w']),
  passwd: new Set(['-i', '-n', '-r', '-R', '-P', '-w', '-x']),
};

interface Parsed { readonly letters: ReadonlySet<string>; readonly operands: readonly string[] }

function parse(program: string, args: readonly string[]): Parsed | null {
  const valued = VALUED_OPTIONS[program] ?? new Set<string>();
  const letters = new Set<string>();
  const operands: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word === '--') { operands.push(...args.slice(index + 1)); break; }
    if (word.startsWith('--') || word === '-h' && program !== 'chfn') return null;
    if (!word.startsWith('-') || word === '-') { operands.push(word); continue; }
    for (let at = 1; at < word.length; at++) {
      const option = `-${word[at]}`;
      letters.add(option);
      if (valued.has(option)) {
        if (at === word.length - 1) index++;
        break;
      }
    }
  }
  return { letters, operands };
}

function any(parsed: Parsed, ...options: string[]): boolean {
  return options.some((option) => parsed.letters.has(option));
}

export function accountFilesOpenedBy(program: string, args: readonly string[], facts: AccountFacts): readonly AccountFileOpen[] | null {
  const parsed = parse(program, args);
  if (parsed === null) return null;
  const target = parsed.operands[parsed.operands.length - 1];
  switch (program) {
    case 'useradd':
      if (target === undefined || facts.userExists(target)) return null;
      return [[IAM_PATHS.passwd, 1], [IAM_PATHS.group, 10], [IAM_PATHS.gshadow, 10], [IAM_PATHS.shadow, 1]];
    case 'usermod': {
      if (target === undefined || parsed.letters.size === 0 || !facts.userExists(target)) return null;
      const opens: AccountFileOpen[] = [...PASSWD_FILES];
      if (any(parsed, '-G', '-l')) opens.push(...GROUP_FILES);
      if (any(parsed, '-v', '-V')) opens.push([IAM_PATHS.subuid, 16]);
      if (any(parsed, '-w', '-W')) opens.push([IAM_PATHS.subgid, 18]);
      return opens;
    }
    case 'userdel': {
      if (target === undefined || !facts.userExists(target)) return null;
      const opens: AccountFileOpen[] = [...PASSWD_FILES, ...GROUP_FILES];
      if (facts.fileExists(IAM_PATHS.subuid)) opens.push([IAM_PATHS.subuid, 16]);
      if (facts.fileExists(IAM_PATHS.subgid)) opens.push([IAM_PATHS.subgid, 18]);
      return opens;
    }
    case 'groupadd':
      return target === undefined || facts.groupExists(target) ? null : GROUP_FILES;
    case 'groupdel':
      return target === undefined || !facts.groupExists(target) ? null : GROUP_FILES;
    case 'groupmod': {
      if (target === undefined || parsed.letters.size === 0 || !facts.groupExists(target)) return null;
      return any(parsed, '-g') ? [...GROUP_FILES, [IAM_PATHS.passwd, 10]] : GROUP_FILES;
    }
    case 'gpasswd': {
      if (target === undefined || !any(parsed, '-a', '-d', '-r', '-R', '-A', '-M') || !facts.groupExists(target)) return null;
      return [[IAM_PATHS.group, 1], [IAM_PATHS.gshadow, 1]];
    }
    case 'chage': {
      if (target === undefined || parsed.letters.size === 0 || any(parsed, '-l') || !facts.userExists(target)) return null;
      return PASSWD_FILES;
    }
    case 'chsh':
    case 'chfn': {
      const user = target ?? facts.currentUser();
      if (parsed.letters.size === 0 || !facts.userExists(user)) return null;
      return [[IAM_PATHS.passwd, 1]];
    }
    case 'passwd': {
      const user = target ?? facts.currentUser();
      if (!any(parsed, '-l', '-u', '-d', '-e', '-n', '-x', '-w', '-i') || !facts.userExists(user)) return null;
      return [[IAM_PATHS.shadow, 3]];
    }
    default:
      return null;
  }
}

const SHADOW_TOOL_FAILURES: ReadonlyArray<readonly [RegExp, number]> = [
  [/^usermod: user '.*' does not exist$/, 6],
  [/^(groupadd|groupmod): group '.*' already exists$/, 9],
  [/^groupadd: can't get unique GID/, 4],
  [/^(groupmod|groupdel): group '.*' does not exist$/, 6],
  [/^groupdel: cannot remove the primary group of user/, 8],
  [/^(usermod|groupadd|groupmod|groupdel): missing (user|group) ?name$/, 2],
];

export function shadowToolResult(message: string): { output: string; stderr?: string; exitCode: number } {
  const failure = SHADOW_TOOL_FAILURES.find(([pattern]) => pattern.test(message));
  return failure === undefined ? { output: message, exitCode: 0 } : { output: '', stderr: message, exitCode: failure[1] };
}
