import { firstWordOf, wordsOf } from './ConfigFiles';

export interface ExecCommand {
  readonly path: string;
  readonly argv: readonly string[];
  readonly ignoreFailure: boolean;
  readonly expandsEnvironment: boolean;
  readonly keepsPrivileges: boolean;
  readonly escapesSandbox: boolean;
}

export interface ExecLineProblem {
  readonly message: string;
  readonly ignored: boolean;
}

export interface ExecLine {
  readonly commands: readonly ExecCommand[];
  readonly problem: ExecLineProblem | null;
}

interface ExecPrefix {
  readonly rest: string;
  readonly ignoreFailure: boolean;
  readonly separateArgv0: boolean;
  readonly expandsEnvironment: boolean;
  readonly keepsPrivileges: boolean;
  readonly escapesSandbox: boolean;
}

const STRICT = { unquote: true, cunescape: true, strict: true };
const FILENAME_MAX = 255;

function readPrefix(word: string): ExecPrefix {
  let ignoreFailure = false;
  let separateArgv0 = false;
  let expandsEnvironment = true;
  let credentials: '' | '+' | '!' | '!!' = '';
  let at = 0;
  for (; at < word.length; at++) {
    const mark = word[at];
    if (mark === '-' && !ignoreFailure) ignoreFailure = true;
    else if (mark === '@' && !separateArgv0) separateArgv0 = true;
    else if (mark === ':' && expandsEnvironment) expandsEnvironment = false;
    else if (mark === '+' && credentials === '') credentials = '+';
    else if (mark === '!' && credentials === '') credentials = '!';
    else if (mark === '!' && credentials === '!') credentials = '!!';
    else break;
  }
  return { rest: word.slice(at), ignoreFailure, separateArgv0, expandsEnvironment, keepsPrivileges: credentials === '+' || credentials === '!', escapesSandbox: credentials === '+' };
}

const isSafe = (text: string): boolean => [...text].every((character) => character >= ' ' && character !== '\x7f');

function namesAnExecutable(path: string): boolean {
  if (path.startsWith('/')) return path.length < 4096;
  return path !== '.' && path !== '..' && !path.includes('/') && path.length <= FILENAME_MAX;
}

function pathProblem(path: string): string | null {
  if (path === '') return 'Empty path in command line%s: ';
  if (!isSafe(path)) return 'Executable name contains special characters%s: ';
  if (path.endsWith('/')) return 'Executable path specifies a directory%s: ';
  return namesAnExecutable(path) ? null : 'Neither a valid executable name nor an absolute path%s: ';
}

const simplified = (path: string): string => path.replace(/\/{2,}/g, '/').replace(/(\/\.)+(?=\/|$)/g, '') || '/';

const isLoneSemicolon = (text: string, at: number): boolean => text[at] === ';' && (at + 1 === text.length || /\s/.test(text[at + 1]));

function skipBlanks(text: string, at: number): number {
  let next = at;
  while (next < text.length && /\s/.test(text[next])) next++;
  return next;
}

export function parseExecLine(line: string, expandSpecifiers: (text: string) => string | null): ExecLine {
  const commands: ExecCommand[] = [];
  let at = 0;
  let rest = line;
  for (;;) {
    const first = firstWordOf(line, at, STRICT);
    if (first === 'end') return { commands, problem: null };
    if (first === 'invalid') return { commands, problem: { message: `Invalid syntax, ignoring: ${line}`, ignored: true } };
    at = first.next;
    if (first.word === ';') continue;
    const prefix = readPrefix(first.word);
    const refuse = (message: string): ExecLine => ({
      commands, problem: { message: message.replace('%s', prefix.ignoreFailure ? ', ignoring' : ''), ignored: prefix.ignoreFailure },
    });
    const path = expandSpecifiers(prefix.rest);
    if (path === null) return refuse(`Failed to resolve unit specifiers in '${prefix.rest}'%s: Invalid slot`);
    const problem = pathProblem(path);
    if (problem !== null) return refuse(path === '' ? `${problem}'${rest}'` : problem + path);

    const argv = prefix.separateArgv0 ? [] : [path];
    let another = false;
    while (at < line.length) {
      if (isLoneSemicolon(line, at)) {
        at = skipBlanks(line, at + 1);
        another = true;
        break;
      }
      if (line[at] === '\\' && isLoneSemicolon(line, at + 1)) {
        at = skipBlanks(line, at + 2);
        argv.push(';');
        continue;
      }
      const word = firstWordOf(line, at, STRICT);
      if (word === 'end') break;
      if (word === 'invalid') return refuse(`Invalid syntax%s: ${rest}`);
      at = word.next;
      const resolved = expandSpecifiers(word.word);
      if (resolved === null) return refuse(`Failed to resolve unit specifiers in ${word.word}%s: Invalid slot`);
      argv.push(resolved);
    }
    if (argv.length === 0 || argv[0] === '') return refuse(`Empty executable name or zeroeth argument%s: ${rest}`);
    commands.push({
      path: simplified(path), argv, ignoreFailure: prefix.ignoreFailure, expandsEnvironment: prefix.expandsEnvironment, keepsPrivileges: prefix.keepsPrivileges,
      escapesSandbox: prefix.escapesSandbox,
    });
    if (!another) return { commands, problem: null };
    rest = line.slice(at);
  }
}

function replaceBraced(text: string, environment: Readonly<Record<string, string>>): string {
  let replaced = '';
  let at = 0;
  while (at < text.length) {
    if (text[at] !== '$' || at + 1 === text.length) {
      replaced += text[at++];
      continue;
    }
    if (text[at + 1] === '$') {
      replaced += '$';
      at += 2;
      continue;
    }
    const braced = /^\$\{([^:}]*)\}/.exec(text.slice(at));
    if (braced === null) {
      replaced += text[at++];
      if (at < text.length) replaced += text[at++];
      continue;
    }
    replaced += environment[braced[1]] ?? '';
    at += braced[0].length;
  }
  return replaced;
}

export function expandedArguments(command: ExecCommand, environment: Readonly<Record<string, string>>): string[] {
  if (!command.expandsEnvironment) return [...command.argv];
  return command.argv.flatMap((word) => {
    if (word.startsWith('$') && word[1] !== '{' && word[1] !== '$') return wordsOf(environment[word.slice(1)] ?? '', true);
    return [replaceBraced(word, environment)];
  });
}
