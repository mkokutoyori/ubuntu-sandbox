import type { AndOrList, CommandList, Pipeline, Redirection, SimpleCommand } from '@/bash/parser/ASTNode';
import { isPlainPipeline } from '@/bash/parser/ASTNode';
import { internalGetopt, type GetoptOutcome, type ParsedOption } from '@/bash/runtime/InternalGetopt';

export interface InPlaceTail {
  readonly command: SimpleCommand;
  readonly unconditional: boolean;
}

export const TRAPS_KEEPING_EXEC_IN_PLACE: ReadonlySet<string> = new Set(['DEBUG', 'RETURN']);

function soleSimpleCommand(pipeline: Pipeline): SimpleCommand | null {
  const [command, ...others] = pipeline.commands;
  if (others.length > 0 || !isPlainPipeline(pipeline) || command?.type !== 'SimpleCommand') return null;
  return command;
}

function lastPipeline(list: AndOrList): Pipeline {
  return list.rest.length === 0 ? list.first : list.rest[list.rest.length - 1].pipeline;
}

export function lastUnitTail(body: CommandList, unitsEndAtNewline: boolean): InPlaceTail | null {
  const lists = body.commands;
  const last = lists[lists.length - 1];
  if (last === undefined || last.background === true) return null;
  const previous = lists[lists.length - 2];
  const joinedToPrevious = previous !== undefined && !(unitsEndAtNewline && previous.newlineAfter === true);
  if (joinedToPrevious && (previous.background === true || last.rest.length > 0)) return null;
  const command = soleSimpleCommand(lastPipeline(last));
  return command === null ? null : { command, unconditional: false };
}

export function loneInputFile(body: CommandList): Redirection | null {
  const command = soleCommandTail(body)?.command;
  if (command === undefined || command.words.length > 0 || command.assignments.length > 0 || command.redirections.length !== 1) return null;
  const [redirection] = command.redirections;
  return redirection.op === '<' && (redirection.fd ?? 0) === 0 && redirection.descriptorVariable === undefined ? redirection : null;
}

export function soleCommandTail(body: CommandList): InPlaceTail | null {
  const only = body.commands.length === 1 ? body.commands[0] : undefined;
  if (only === undefined || only.rest.length > 0 || only.background === true) return null;
  const command = soleSimpleCommand(only.first);
  return command === null ? null : { command, unconditional: true };
}

export function subshellTail(body: CommandList): InPlaceTail | null {
  return soleCommandTail(body) ?? lastUnitTail(body, false);
}

export const EXEC_OPTIONS = 'cla:';

export function argumentZeroOfExec(options: readonly ParsedOption[], name: string): string | null {
  const given = options.filter(({ letter }) => letter === 'a').pop()?.argument ?? null;
  return options.some(({ letter }) => letter === 'l') ? `-${given ?? name}` : given;
}

export function imageOfExec(words: readonly string[]): { readonly file: string; readonly argv: readonly string[] } | null {
  const parsed = internalGetopt(words, EXEC_OPTIONS);
  if (parsed.kind !== 'options' || parsed.operands.length === 0) return null;
  const [file, ...rest] = parsed.operands;
  return { file, argv: [argumentZeroOfExec(parsed.options, file) ?? file, ...rest] };
}

export function withoutOperands(outcome: GetoptOutcome): boolean {
  return outcome.kind === 'options' && outcome.operands.length === 0;
}

export function fullPathname(file: string, workingDirectory: string): string {
  if (file.startsWith('/')) return file;
  const relative = file.startsWith('./') ? file.slice(2) : file;
  return workingDirectory.endsWith('/') ? `${workingDirectory}${relative}` : `${workingDirectory}/${relative}`;
}
