import { rmanErrorCode } from './RmanMessages';

const COLUMN = /column (\d+)/;

export function echoedCommand(line: string, output: readonly string[]): string {
  const text = line.trim();
  const connect = /^(CONNECT\s+(?:TARGET|CATALOG|AUXILIARY))\s+\S/i.exec(text);
  if (connect !== null) return `${connect[1]} *`;
  const parsing = output.some(entry => rmanErrorCode(entry) === 558);
  const column = parsing ? COLUMN.exec(output.find(entry => rmanErrorCode(entry) === 1007) ?? '') : null;
  if (column === null) return text;
  const start = Number(column[1]) - 1;
  const token = /^(?:;|'[^']*'?|"[^"]*"?|[^\s;]+)/.exec(text.slice(start));
  const end = start + (token?.[0].length ?? 0);
  return text.slice(0, end) + (/^(?:\s+|;)/.exec(text.slice(end))?.[0] ?? '');
}

export function echoGap(previousFailed: boolean, first: boolean, echoingAfterPrevious: boolean): number {
  return first || previousFailed || !echoingAfterPrevious ? 1 : 2;
}
