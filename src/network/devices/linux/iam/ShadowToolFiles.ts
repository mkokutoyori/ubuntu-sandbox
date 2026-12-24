import { IAM_PATHS } from './fs/IamPaths';

export type AccountFileOpen = readonly [path: string, exitCode: number];

export interface AccountFacts {
  userExists(name: string): boolean;
  currentUser(): string;
}

const PASSWD_FILES: readonly AccountFileOpen[] = [[IAM_PATHS.passwd, 1], [IAM_PATHS.shadow, 1]];

const VALUED_OPTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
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
