import { LRM_ERRORS, ORACLE_ERRORS, oracleError } from '../OracleConfig';

export interface KeywordGrammar {
  readonly keywords: ReadonlySet<string>;
  readonly positional: readonly string[];
  readonly checked: (keyword: string, value: string) => string;
}

export class ParameterError extends Error {
  constructor(readonly lines: readonly string[]) { super(lines.join('\n')); }
}

export function commandLineKeywords(args: readonly string[], grammar: KeywordGrammar, readFile: (path: string) => string | null): ReadonlyMap<string, string> {
  const typed = keywordValues(args, grammar);
  const parameterFile = typed.get('PARFILE');
  if (parameterFile === undefined) return typed;
  const text = readFile(parameterFile);
  const processing = oracleError(LRM_ERRORS.LRM_00113, parameterFile);
  if (text === null) throw new ParameterError([oracleError(ORACLE_ERRORS.LRM_00109, parameterFile), processing]);
  try {
    return new Map([...keywordValues(parameterFileWords(text), grammar), ...typed]);
  } catch (error) {
    throw error instanceof ParameterError ? new ParameterError([...error.lines, processing]) : error;
  }
}

function parameterFileWords(text: string): string[] {
  return text.split('\n').map(line => line.replace(/(^|\s)#.*$/, '').trim()).filter(line => line !== '').map(line => line.replace(/\s*=\s*/, '='));
}

function keywordValues(args: readonly string[], grammar: KeywordGrammar): Map<string, string> {
  const values = new Map<string, string>();
  let previous: string | null = null;
  args.forEach((arg, position) => {
    const assignment = /^(\w+)\s*=([\s\S]*)$/.exec(arg);
    if (assignment === null) {
      if (previous !== null) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00112, previous)]);
      const keyword = grammar.positional[position];
      if (keyword === undefined) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00108, arg)]);
      values.set(keyword, grammar.checked(keyword, arg));
      return;
    }
    const keyword = assignment[1].toUpperCase();
    if (!grammar.keywords.has(keyword)) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00101, assignment[1])]);
    if (assignment[2] === '') throw new ParameterError([LRM_ERRORS.LRM_00118]);
    previous = assignment[1].toLowerCase();
    values.set(keyword, grammar.checked(keyword, assignment[2]));
  });
  return values;
}
