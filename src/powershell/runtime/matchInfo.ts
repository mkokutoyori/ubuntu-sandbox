import { registerPSDisplayFormatter } from './PSExpansion';
import type { PSValue } from './PSEnvironment';

export const INPUT_STREAM = 'InputStream';

const MATCH_INFO = 'Microsoft.PowerShell.Commands.MatchInfo';
const TYPE_KEY = '__type';
const DIRECTORY_KEY = '__searchedFrom';
const MATCH_PREFIX = '> ';
const CONTEXT_PREFIX = '  ';

type MatchInfoRecord = Record<string, PSValue>;

interface MatchContext {
  readonly PreContext: readonly string[];
  readonly PostContext: readonly string[];
}

export function matchInfoRecord(fields: MatchInfoRecord, searchedFrom: string): MatchInfoRecord {
  const record = { ...fields };
  Object.defineProperty(record, TYPE_KEY, { value: MATCH_INFO, enumerable: false });
  Object.defineProperty(record, DIRECTORY_KEY, { value: searchedFrom, enumerable: false });
  return record;
}

export function isMatchInfo(value: unknown): value is MatchInfoRecord {
  return value !== null && typeof value === 'object' && (value as MatchInfoRecord)[TYPE_KEY] === MATCH_INFO;
}

export function searchedFromOf(match: MatchInfoRecord): string {
  return String(match[DIRECTORY_KEY] ?? '');
}

function relativePath(path: string, directory: string): string {
  if (directory === '' || !path.toLowerCase().startsWith(directory.toLowerCase()) || path.length === directory.length) return path;
  if (/[\\/]$/.test(directory)) return path.slice(directory.length);
  return /[\\/]/.test(path[directory.length]) ? path.slice(directory.length + 1) : path;
}

export function matchInfoText(match: MatchInfoRecord, directory = ''): string {
  const path = String(match.Path);
  const number = Number(match.LineNumber);
  const context = match.Context as unknown as MatchContext | null | undefined;
  const line = (text: string, at: number, prefix: string): string =>
    path === INPUT_STREAM ? `${prefix}${text}` : `${prefix}${relativePath(path, directory)}:${at}:${text}`;
  if (context === null || context === undefined) return line(String(match.Line), number, '');
  return [
    ...context.PreContext.map((text, index) => line(text, number - context.PreContext.length + index, CONTEXT_PREFIX)),
    line(String(match.Line), number, MATCH_PREFIX),
    ...context.PostContext.map((text, index) => line(text, number + 1 + index, CONTEXT_PREFIX)),
  ].join('\n');
}

registerPSDisplayFormatter(MATCH_INFO, (record) => matchInfoText(record));
