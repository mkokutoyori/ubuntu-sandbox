import { opensPlsqlBlock } from '@/database/oracle/commands/SQLPlusSession';

export interface SqlPlusInput {
  processLine(line: string): { output: string[] };
}

function leavesBlockUnrun(text: string): boolean {
  return opensPlsqlBlock(text) && !/\n\s*\/\s*$/.test(text);
}

function thenSlash(shell: SqlPlusInput, text: string, output: string[]): string[] {
  return leavesBlockUnrun(text) ? [...output, ...shell.processLine('/').output] : output;
}

export function typeStatement(shell: SqlPlusInput, text: string): string[] {
  return thenSlash(shell, text, shell.processLine(text).output);
}

export function typeLines(shell: SqlPlusInput, text: string): string[] {
  return thenSlash(shell, text, text.trim().split('\n').flatMap(line => shell.processLine(line).output));
}

export function typed(shell: SqlPlusInput, text: string): string {
  return typeStatement(shell, text).join('\n');
}
