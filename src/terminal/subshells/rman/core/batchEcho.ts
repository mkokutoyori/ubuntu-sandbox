import { rmanErrorCode } from './RmanMessages';

const COLUMN = /column (\d+)/;

const READS_ONE_TOKEN_AHEAD = /^(?:(?:restore|recover|validate|switch|backup)\s+database|(?:print|replace)\s+script|report\s+need\s+backup|configure\s+device\s+type|show\s+default\s+device\s+type|crosscheck\s+(?:backupset|backuppiece|copy)|delete\s+(?:backuppiece|controlfilecopy))\s+$/i;
const TOKEN = /^(?:;|'[^']*'?|"[^"]*"?|[^\s;]+)/;

export function echoedCommand(line: string, output: readonly string[]): string {
  const text = line.trim();
  const connect = /^(CONNECT\s+(?:TARGET|CATALOG|AUXILIARY))\s+\S/i.exec(text);
  if (connect !== null) return `${connect[1]} *`;
  if (/^ALLOCATE\b/i.test(text)) return text.replace(/\b(CONNECT)\s+(?:'[^']*'|"[^"]*")/i, '$1 *');
  const parsing = output.some(entry => rmanErrorCode(entry) === 558);
  const column = parsing ? COLUMN.exec(output.find(entry => rmanErrorCode(entry) === 1007) ?? '') : null;
  if (column === null) return text;
  const start = Number(column[1]) - 1;
  const found = /found "([^"]+ [^"]+)"/.exec(output.find(entry => rmanErrorCode(entry) === 1009) ?? '')?.[1];
  const phrase = found === undefined ? null : new RegExp(`^${found.split(' ').join('\\s+')}`, 'i').exec(text.slice(start));
  const token = phrase ?? TOKEN.exec(text.slice(start));
  const afterToken = start + (token?.[0].length ?? 0);
  const following = READS_ONE_TOKEN_AHEAD.test(text.slice(0, start)) ? /^\s+/.exec(text.slice(afterToken)) : null;
  const ahead = following === null ? null : TOKEN.exec(text.slice(afterToken + following[0].length));
  const end = ahead === null ? afterToken : afterToken + (following?.[0].length ?? 0) + ahead[0].length;
  return text.slice(0, end) + (/^(?:\s+|;)/.exec(text.slice(end))?.[0] ?? '');
}

export function echoedStatement(line: string, start: number, end: number, output: readonly string[]): string {
  const failed = output.some(entry => rmanErrorCode(entry) === 558);
  const text = line.slice(start, end);
  return failed ? `${/^\s*/.exec(text)?.[0] ?? ''}${echoedCommand(line.slice(0, end), output).slice(start - (line.length - line.trimStart().length)).trimStart()}` : text;
}

export function echoGap(previousFailed: boolean, first: boolean, echoingAfterPrevious: boolean): number {
  return first || previousFailed || !echoingAfterPrevious ? 1 : 2;
}
