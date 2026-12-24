import { commandNotFoundMessage } from '@/powershell/commandNotFound';
import { PSRuntimeError } from '@/powershell/runtime/PSRuntimeError';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';

export function nativeArgv(positional: readonly PSValue[], named: Record<string, PSValue>): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(named)) {
    if (value === true) { out.push(`-${key}`); continue; }
    if (value === false || value === null || value === undefined) continue;
    out.push(`-${key}`);
    out.push(psValueToString(value));
  }
  for (const p of positional) out.push(psValueToString(p));
  return out;
}

export interface NativeResult {
  readonly output: string;
  readonly exitCode: number;
  readonly notRecognized?: boolean;
}

const NEEDS_QUOTES = /[\s"&|<>^()%]/;

export function quoteNativeArgument(argument: string): string {
  if (argument === '') return '""';
  return NEEDS_QUOTES.test(argument) ? `"${argument.replace(/"/g, '\\"')}"` : argument;
}

const LEGACY_QUOTING = /^(?:cmd|cscript|wscript)(?:\.exe)?$|\.(?:bat|cmd|js|vbs|wsf)$/i;

function legacyQuotedArgument(argument: string): string {
  return argument === '' || (/\s/.test(argument) && !argument.startsWith('"')) ? `"${argument}"` : argument;
}

export abstract class PendingHostStep extends PSRuntimeError {}

export class PipelineStopped extends Error {
  constructor() {
    super('The pipeline has been stopped.');
    this.name = 'PipelineStopped';
  }
}

export async function answeredOrStopped<T>(answer: Promise<T | null>): Promise<T> {
  const given = await answer;
  if (given === null) throw new PipelineStopped();
  return given;
}

export type StartedWork<T> = { readonly value: T } | { readonly pending: Promise<T> };

export interface ReplayAwait {
  awaited<T>(key: string, work: () => Promise<T>): { readonly value: T } | null;
  journaled<T>(start: () => StartedWork<T>): { readonly value: T } | null;
}

export class AwaitedWork extends PendingHostStep {
  constructor(readonly key: string, readonly work: () => Promise<unknown>) {
    super('Waiting for an asynchronous reply', 'System.Management.Automation.RuntimeException');
    this.name = 'AwaitedWork';
  }
}

export class NativeCommandNeedsAsync extends PendingHostStep {
  readonly command: string;
  readonly argv: readonly string[];
  readonly stdin: string | null;
  readonly commandLine: string;

  constructor(command: string, argv: readonly string[], stdin: string | null = null) {
    super(commandNotFoundMessage(command), 'System.Management.Automation.CommandNotFoundException');
    this.name = 'NativeCommandNeedsAsync';
    this.command = command;
    this.argv = argv;
    this.stdin = stdin;
    this.commandLine = [command, ...argv.map(LEGACY_QUOTING.test(command) ? legacyQuotedArgument : quoteNativeArgument)].join(' ').trim();
  }
}

export function nativeOutputValue(output: string): PSValue {
  if (output === '') return null;
  const lines = output.replace(/\r?\n$/, '').split(/\r?\n/);
  return lines.length === 1 ? lines[0] : lines;
}

const CMD_NOT_RECOGNIZED = /^'([^']*)' is not recognized as an internal or external command/;

export function nativeNotRecognized(command: string, answer: string): boolean {
  const named = CMD_NOT_RECOGNIZED.exec(answer);
  return named !== null && named[1].toLowerCase() === command.toLowerCase();
}

export function translateNativeAnswer(command: string, answer: string): string {
  return nativeNotRecognized(command, answer) ? commandNotFoundMessage(command) : answer;
}

export function isNativeProgramName(name: string): boolean {
  return !/[\\/]/.test(name) && !/^[A-Za-z]:/.test(name);
}
