import { RMAN_ERRORS, RMAN_ERROR_STACK_HEADER, rmanMessage } from './core/RmanMessages';

const USAGE: readonly string[] = [
  'Argument     Value          Description',
  '-----------------------------------------------------------------------------',
  'target       quoted-string  connect-string for target database',
  'catalog      quoted-string  connect-string for recovery catalog',
  'auxiliary    quoted-string  connect-string for auxiliary database',
  'nocatalog    none           if specified, then no recovery catalog',
  'cmdfile      quoted-string  name of input command file',
  'log          quoted-string  name of output message log file',
  'trace        quoted-string  name of output debugging message log file',
  'append       none           if specified, log is opened in append mode',
  'debug        optional-args  activate debugging',
  'msgno        none           show RMAN-nnnn prefix for all messages',
  'send         quoted-string  send a command to the media manager',
  'pipe         string         building block for pipe names',
  'script       string         name of catalog script to execute',
  'using        list of args   arguments for rman variables',
  'timeout      integer        number of seconds to wait for pipe input',
  'checksyntax  none           check the command file for syntax errors',
  '-----------------------------------------------------------------------------',
  "Both single and double quotes (' or \") are accepted for a quoted-string.",
  'Quotes are not required unless the string contains embedded white-space.'
];

const KEYWORDS_OFFERED = 'append, auxiliary, catalog, checksyntax, cmdfile, delete, log, maintenance, msgno, nocatalog, noecho, pipe, script, send, target, timeout, using, @, ;';
const QUOTED_OR_IDENTIFIER = 'double-quoted-string, identifier, single-quoted-string';
const VALUE_AFTER: Readonly<Record<string, string>> = {
  target: `${QUOTED_OR_IDENTIFIER}, `,
  catalog: `${QUOTED_OR_IDENTIFIER}, `,
  auxiliary: `${QUOTED_OR_IDENTIFIER}, `,
  cmdfile: `${QUOTED_OR_IDENTIFIER}, `,
  log: `${QUOTED_OR_IDENTIFIER}, `,
  trace: `${QUOTED_OR_IDENTIFIER}, `,
  pipe: `${QUOTED_OR_IDENTIFIER}, `,
  script: `${QUOTED_OR_IDENTIFIER}, `,
  send: 'double-quoted-string, single-quoted-string, ',
  timeout: 'integer, ',
  using: 'double-quoted-string, identifier, integer, single-quoted-string',
};
const FLAGS: ReadonlySet<string> = new Set(['nocatalog', 'append', 'msgno', 'checksyntax', 'debug', 'noecho']);

export function rmanUsageFailure(...stack: readonly string[]): string {
  return ['', ...USAGE, '', ...RMAN_ERROR_STACK_HEADER, ...stack].join('\n');
}

export function rmanMissingCmdfileFailure(name: string): string {
  return rmanUsageFailure(rmanMessage(RMAN_ERRORS.RMAN_00556, name));
}

function syntaxStack(found: string, list: string, line: number, column: number, bad?: string): string[] {
  return [
    RMAN_ERRORS.RMAN_00552,
    rmanMessage(RMAN_ERRORS.RMAN_01009_FOUND_KEYWORD, found, list),
    ...(bad === undefined ? [] : [rmanMessage(RMAN_ERRORS.RMAN_01008_BAD_IDENTIFIER, bad)]),
    rmanMessage(RMAN_ERRORS.RMAN_01007_COMMAND_LINE, line, column),
  ];
}

export function rmanCommandLineFailure(args: readonly string[]): string | null {
  let hasCatalog = false;
  let hasScript = false;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument.includes('\n')) continue;
    const assignment = /^([A-Za-z_]+)=(.*)$/.exec(argument);
    const key = (assignment?.[1] ?? argument).toLowerCase();
    if (argument.startsWith('@') && argument.length > 1) continue;
    if (key === 'catalog') hasCatalog = true;
    if (key === 'script') hasScript = true;
    const endOfInput = VALUE_AFTER[key];
    if (endOfInput === undefined) {
      if (FLAGS.has(key) && assignment === null) continue;
      if (assignment !== null && key === 'debug') continue;
      return rmanUsageFailure(...syntaxStack('identifier', KEYWORDS_OFFERED, 2, 1, argument));
    }
    if (key === 'using') return index + 1 >= args.length ? rmanUsageFailure(...syntaxStack('end-of-file', endOfInput, 0, 0)) : null;
    if (assignment === null) {
      if (index + 1 >= args.length) return rmanUsageFailure(...syntaxStack('end-of-file', endOfInput, 0, 0));
      index += 1;
      continue;
    }
    if (assignment[2] === '') {
      if (index + 1 >= args.length) return rmanUsageFailure(...syntaxStack('end-of-file', endOfInput.replace(/, $/, ''), 0, 0));
      index += 1;
      continue;
    }
    if (key === 'timeout' && !/^\d+$/.test(assignment[2])) {
      return rmanUsageFailure(...syntaxStack('identifier', 'integer', 0, assignment[1].length + 3, assignment[2]));
    }
  }
  return hasScript && !hasCatalog ? rmanUsageFailure(RMAN_ERRORS.RMAN_00701) : null;
}

export function rmanChecksSyntaxOnly(args: readonly string[]): boolean {
  return args.some(argument => argument.toLowerCase() === 'checksyntax');
}

export function rmanUsesNoCatalog(args: readonly string[]): boolean {
  return args.some(argument => argument.toLowerCase() === 'nocatalog');
}

export function rmanNumbersMessages(args: readonly string[]): boolean {
  return args.some(argument => argument.toLowerCase() === 'msgno');
}
