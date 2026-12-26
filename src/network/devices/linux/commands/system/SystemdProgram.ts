import { getoptDiagnostic, shortOptions, type LongOption } from '../Getopt';
import { systemdVersionText } from '../../systemd/SystemdVersion';

export interface ProgramResult {
  readonly output: string;
  readonly stderr?: string;
  readonly exitCode: number;
}

export interface ProgramRequest {
  readonly given: ReadonlyMap<string, readonly string[]>;
  readonly files: readonly string[];
}

export const programRefusal = (stderr: string): ProgramResult => ({ output: '', stderr, exitCode: 1 });

export function configurationDirectories(name: string): string[] {
  return ['/etc', '/run', '/usr/local/lib', '/usr/lib'].map((root) => `${root}/${name}`);
}

export function parseProgram(program: string, help: string, args: readonly string[], options: readonly LongOption[]): ProgramRequest | ProgramResult {
  const given = new Map<string, string[]>();
  const files: string[] = [];
  const long: readonly LongOption[] = [{ name: 'help', letter: 'h', takesArgument: false }, { name: 'version', letter: '', takesArgument: false }, ...options];
  for (const item of shortOptions(args, 'h', long)) {
    if (item.kind === 'operand') { files.push(item.value); continue; }
    if (item.kind !== 'option') return programRefusal(getoptDiagnostic(program, item));
    const name = item.long ?? 'help';
    if (name === 'help') return { output: help, exitCode: 0 };
    if (name === 'version') return { output: systemdVersionText().replace(/\n$/, ''), exitCode: 0 };
    given.set(name, [...(given.get(name) ?? []), item.argument ?? '']);
  }
  return { given, files };
}

export function reportedResult(output: string, reported: readonly string[], failed: boolean): ProgramResult {
  return { output, exitCode: failed ? 1 : 0, ...(reported.length === 0 ? {} : { stderr: reported.join('\n') }) };
}

export function catConfigurationFiles(files: { readFile(path: string): string | null }, paths: readonly string[]): ProgramResult {
  return { output: paths.map((path) => `# ${path}\n${files.readFile(path) ?? ''}`).join('\n').replace(/\n$/, ''), exitCode: 0 };
}

interface Searchable {
  exists(path: string): boolean;
  normalizePath(path: string, cwd: string): string;
}

export function searchedFile(files: Searchable, typed: string, cwd: string, directories: readonly string[]): string | null {
  const candidates = typed.startsWith('/') ? [typed] : [files.normalizePath(typed, cwd), ...directories.map((directory) => `${directory}/${typed}`)];
  return candidates.find((candidate) => files.exists(candidate)) ?? null;
}

export function assignedLines(text: string): { readonly number: number; readonly line: string }[] {
  return text.split('\n').map((line, at) => ({ number: at + 1, line: line.trim() })).filter(({ line }) => line !== '' && !/^[#;]/.test(line));
}
