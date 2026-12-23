import { wordsOf } from './ConfigFiles';

export interface ExecCommand {
  readonly path: string;
  readonly argv: readonly string[];
  readonly ignoreFailure: boolean;
  readonly expandsEnvironment: boolean;
  readonly fullyPrivileged: boolean;
  readonly keepsUser: boolean;
}

export type SpecifierExpansion = (text: string) => string;

const SEPARATOR = ';';
const ESCAPED_SEPARATOR = '\\;';

function groupsOf(words: readonly string[]): string[][] {
  const groups: string[][] = [[]];
  for (const word of words) {
    if (word === SEPARATOR) groups.push([]);
    else groups[groups.length - 1].push(word === ESCAPED_SEPARATOR ? SEPARATOR : word);
  }
  return groups.filter((group) => group.length > 0);
}

function commandOf(words: readonly string[], expand: SpecifierExpansion): ExecCommand | null {
  let first = words[0];
  let ignoreFailure = false;
  let separateArgv0 = false;
  let expandsEnvironment = true;
  let privilege = '';
  for (;;) {
    const mark = first[0];
    if (mark === '-' && !ignoreFailure) ignoreFailure = true;
    else if (mark === '@' && !separateArgv0) separateArgv0 = true;
    else if (mark === ':' && expandsEnvironment) expandsEnvironment = false;
    else if (mark === '+' && privilege === '') privilege = '+';
    else if (mark === '!' && (privilege === '' || privilege === '!')) privilege += '!';
    else break;
    first = first.slice(1);
  }
  const path = expand(first);
  if (path === '' || path.endsWith('/')) return null;
  const rest = words.slice(1).map(expand);
  const argv = separateArgv0 ? rest : [path, ...rest];
  if (argv.length === 0) return null;
  return {
    path: path.replace(/\/{2,}/g, '/').replace(/\/\.(?=\/)/g, ''), argv, ignoreFailure, expandsEnvironment,
    fullyPrivileged: privilege === '+', keepsUser: privilege === '!',
  };
}

export function execCommandsOf(value: string, expand: SpecifierExpansion): ExecCommand[] {
  return groupsOf(wordsOf(value, true, true)).map((words) => commandOf(words, expand)).filter((command): command is ExecCommand => command !== null);
}

const BRACED_VARIABLE = /\$\$|\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export function argvWithEnvironment(command: ExecCommand, environment: Readonly<Record<string, string>>): string[] {
  if (!command.expandsEnvironment) return [...command.argv];
  return command.argv.flatMap((word) => {
    if (word[0] === '$' && word[1] !== '{' && word[1] !== '$') return wordsOf(environment[word.slice(1)] ?? '', true);
    return [word.replace(BRACED_VARIABLE, (whole, name: string | undefined) => (whole === '$$' ? '$' : environment[name!] ?? ''))];
  });
}
