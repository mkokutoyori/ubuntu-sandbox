import { ParameterError, commandLineKeywords } from '../client/KeywordParameters';
import { LRM_ERRORS, oracleError } from '../OracleConfig';
import { SQLLDR_USAGE } from './sqlldrUsage';

export { ParameterError };

export const POSITIONAL_KEYWORDS = [
  'USERID', 'CONTROL', 'LOG', 'BAD', 'DATA', 'DISCARD', 'DISCARDMAX', 'SKIP', 'LOAD', 'ERRORS', 'ROWS', 'BINDSIZE', 'SILENT', 'DIRECT',
] as const;
const INTEGER_KEYWORDS: ReadonlySet<string> = new Set([
  'DISCARDMAX', 'SKIP', 'LOAD', 'ERRORS', 'ROWS', 'BINDSIZE', 'READSIZE', 'COLUMNARRAYROWS', 'STREAMSIZE', 'RESUMABLE_TIMEOUT', 'DATE_CACHE', 'PARTITION_MEMORY',
  'DNFS_READBUFFERS',
]);
const BOOLEAN_KEYWORDS: ReadonlySet<string> = new Set([
  'DIRECT', 'PARALLEL', 'SKIP_UNUSABLE_INDEXES', 'SKIP_INDEX_MAINTENANCE', 'COMMIT_DISCONTINUED', 'MULTITHREADING', 'RESUMABLE', 'NO_INDEX_ERRORS', 'DNFS_ENABLE', 'HELP',
  'EMPTY_LOBS_ARE_NULL', 'DIRECT_PATH_LOCK_WAIT',
]);
const KEYWORDS: ReadonlySet<string> = new Set(SQLLDR_USAGE.flatMap(line => /^\s*(\w+) -- /.exec(line)?.[1].toUpperCase() ?? []));
const AFFIRMATIVE = /^(?:TRUE|T|YES|Y)$/i;
const NEGATIVE = /^(?:FALSE|F|NO|N)$/i;
export const SILENCES = ['HEADER', 'FEEDBACK', 'ERRORS', 'DISCARDS', 'PARTITIONS'] as const;
export type Silence = typeof SILENCES[number];

const DEFAULTS: Readonly<Record<string, number>> = { SKIP: 0, ERRORS: 50, BINDSIZE: 1048576, READSIZE: 1048576, STREAMSIZE: 256000, COLUMNARRAYROWS: 5000, DATE_CACHE: 1000 };

export class LoaderParameters {
  private constructor(private readonly values: ReadonlyMap<string, string>) {}

  static parse(args: readonly string[], readFile: (path: string) => string | null): LoaderParameters {
    return new LoaderParameters(commandLineKeywords(args, { keywords: KEYWORDS, positional: POSITIONAL_KEYWORDS, checked }, readFile));
  }

  with(entries: Iterable<readonly [string, string]>): LoaderParameters {
    return new LoaderParameters(new Map([...this.values, ...entries]));
  }

  completedBy(options: ReadonlyMap<string, string>): LoaderParameters {
    return new LoaderParameters(new Map([...options, ...this.values]));
  }

  text(keyword: string): string | null {
    return this.values.get(keyword) ?? null;
  }

  number(keyword: string): number | null {
    const value = this.values.get(keyword);
    return value === undefined ? DEFAULTS[keyword] ?? null : Number(value);
  }

  flag(keyword: string): boolean {
    return AFFIRMATIVE.test(this.values.get(keyword) ?? '');
  }

  silences(topic: Silence): boolean {
    const chosen = silenceWords(this.values.get('SILENT') ?? '');
    return chosen.includes('ALL') || chosen.includes(topic);
  }
}

function silenceWords(value: string): string[] {
  return value.toUpperCase().replace(/[()]/g, '').split(/[,\s]+/).filter(word => word !== '');
}

function checked(keyword: string, value: string): string {
  const name = keyword.toLowerCase();
  if (INTEGER_KEYWORDS.has(keyword) && !/^\d+$/.test(value)) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00104, value, name)]);
  if (BOOLEAN_KEYWORDS.has(keyword) && !AFFIRMATIVE.test(value) && !NEGATIVE.test(value)) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00105, value, name)]);
  if (keyword === 'SILENT') {
    const unknown = silenceWords(value).find(word => word !== 'ALL' && !(SILENCES as readonly string[]).includes(word));
    if (unknown !== undefined) throw new ParameterError([oracleError(LRM_ERRORS.LRM_00121, unknown.toLowerCase(), name)]);
  }
  return value;
}
