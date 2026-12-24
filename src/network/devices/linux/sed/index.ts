import { tokenizeSed } from './SedLexer';
import { parseSed } from './SedParser';
import { runSedProgram, sedWriteTargets, SedHost, SedInput, SedResult } from './SedEngine';
import { SedSyntaxError } from './SedAst';
import { parseSedArguments, SED_USAGE } from './SedOptions';
import { readFailureText, type FileRead } from '../coreutils/CoreutilsKit';
import type { TemporaryFile } from '../TemporaryFile';

export type { SedHost } from './SedEngine';

export interface SedInPlaceIO {
  lstat(path: string): 'symlink' | 'other' | null;
  readlink(path: string): string;
  isRegularFile(path: string): boolean;
  createTemporary(stem: string): TemporaryFile;
  freeBytes(path: string): number;
  write(path: string, content: string): void;
  copyAttributes(from: string, to: string): void;
  rename(from: string, to: string): string | null;
  remove(path: string): void;
}

export interface SedFileIO {
  read(path: string): FileRead;
  writeFile(path: string, content: string): string | null;
  appendFile(path: string, content: string): void;
  readonly inPlace: SedInPlaceIO;
}

export interface RunSedOptions {
  argv: string[];
  stdin: string;
  io: SedFileIO;
}

export interface RunSedOutput {
  output: string;
  stderr: string;
  exitCode: number;
  error: string | null;
}

interface ScriptPart {
  readonly text: string;
  readonly start: number;
  readonly source: { readonly kind: 'expression'; readonly index: number } | { readonly kind: 'file'; readonly name: string };
}

const STDIO_BUFFER_BYTES = 4096;
const SYMLINK_FOLLOW_LIMIT = 40;
const EXIT_BAD_INPUT = 2;
const EXIT_PANIC = 4;

function backupName(path: string, suffix: string): string {
  return (suffix.includes('*') ? suffix : `*${suffix}`).replace(/\*/g, path);
}

function temporaryStem(target: string): string {
  const slash = target.lastIndexOf('/');
  return `${slash < 0 ? '.' : target.slice(0, slash)}/sedXXXXXX`;
}

function followSymlink(io: SedInPlaceIO, name: string): { readonly path: string } | { readonly panic: string } {
  let path = name;
  for (let hops = 0; hops <= SYMLINK_FOLLOW_LIMIT; hops++) {
    const kind = io.lstat(path);
    if (kind === null) return { panic: `cannot stat ${path}: No such file or directory` };
    if (kind !== 'symlink') return { path };
    const link = io.readlink(path);
    const slash = path.lastIndexOf('/');
    path = !link.startsWith('/') && slash >= 0 ? `${path.slice(0, slash + 1)}${link}` : link;
  }
  return { panic: `couldn't follow symlink ${name}: Too many levels of symbolic links` };
}

function temporaryWriteFailure(writes: readonly number[], freeBytes: number, temporary: string): string | null {
  const total = writes.reduce((sum, length) => sum + length, 0);
  if (total <= freeBytes) return null;
  const failingBlockEnd = (Math.floor(freeBytes / STDIO_BUFFER_BYTES) + 1) * STDIO_BUFFER_BYTES;
  let written = 0;
  for (const length of writes) {
    if (written < failingBlockEnd && written + length > failingBlockEnd) {
      return `couldn't write ${length} item${length === 1 ? '' : 's'} to ${temporary}: No space left on device`;
    }
    written += length;
  }
  return `couldn't flush ${temporary}: No space left on device`;
}

function describeSyntaxError(error: SedSyntaxError, parts: readonly ScriptPart[]): string {
  if (error.bare || error.position === null) return `sed: ${error.message}`;
  const locate = error.anchor ?? Math.max(0, error.position - 1);
  const part = [...parts].reverse().find((candidate) => candidate.start <= locate) ?? parts[0];
  const local = error.anchor !== null ? 0 : error.position - part.start;
  if (part.source.kind === 'file') {
    const line = part.text.slice(0, Math.max(0, local)).split('\n').length;
    return `sed: file ${part.source.name} line ${line}: ${error.message}`;
  }
  return `sed: -e expression #${part.source.index}, char ${local}: ${error.message}`;
}

export function runSed(options: RunSedOptions): RunSedOutput {
  const { argv, stdin, io } = options;
  const fail = (error: string, exitCode: number): RunSedOutput => ({ output: '', stderr: '', exitCode, error });
  const parsed = parseSedArguments(argv);
  if (parsed.kind === 'text') return fail(parsed.text, parsed.exitCode);
  const { extended, separate, inPlace, backupSuffix, followSymlinks, nullData, sandbox, lineLength } = parsed.line;
  let quiet = parsed.line.quiet;
  const parts: ScriptPart[] = [];
  const files = [...parsed.line.operands];
  let offset = 0;
  let expressions = 0;
  const addPart = (text: string, source: ScriptPart['source']) => {
    parts.push({ text, start: offset, source });
    offset += text.length + 1;
  };
  for (const script of parsed.line.scripts) {
    if (script.kind === 'text') { addPart(script.value, { kind: 'expression', index: ++expressions }); continue; }
    const read = io.read(script.value);
    if (read.kind !== 'ok' && read.kind !== 'directory') return fail(`sed: couldn't open file ${script.value}: ${readFailureText(read)}`, EXIT_PANIC);
    addPart(read.kind === 'ok' ? read.text.replace(/\n$/, '') : '', { kind: 'file', name: script.value });
  }
  if (parts.length === 0) {
    const first = files.shift();
    if (first === undefined) return fail(SED_USAGE, 1);
    addPart(first, { kind: 'expression', index: ++expressions });
  }

  const script = parts.map((part) => part.text).join('\n');
  if (parts[0].text.startsWith('#n')) quiet = true;

  let program;
  try {
    program = parseSed(tokenizeSed(script, { sandbox }), { extended });
  } catch (e) {
    if (e instanceof SedSyntaxError) return fail(describeSyntaxError(e, parts), e.exitCode);
    throw e;
  }

  for (const target of sedWriteTargets(program)) {
    const refused = io.writeFile(target, '');
    if (refused !== null) return fail(`sed: couldn't open file ${target}: ${refused}`, EXIT_PANIC);
  }

  const readText = (path: string): string | null => {
    const read = io.read(path);
    return read.kind === 'ok' ? read.text : null;
  };
  const host: SedHost = {
    readFile: readText,
    appendFile: (p, content) => io.appendFile(p, content),
  };

  const run = (inputs: readonly SedInput[]): SedResult =>
    runSedProgram(program, inputs, { quiet, host, nullData, lineWrap: lineLength ?? undefined });

  const done = (output: string, stderr: string, exitCode: number): RunSedOutput => ({ output, stderr, exitCode, error: null });

  if (files.length === 0) {
    const r = run([{ name: '-', text: stdin }]);
    return done(r.output, r.stderr, r.exitCode);
  }

  if (inPlace) {
    let stderr = '';
    let code = 0;
    let bad = false;
    const panic = (message: string): RunSedOutput => done('', `${stderr}sed: ${message}\n`, EXIT_PANIC);
    for (const operand of files) {
      let target = operand;
      if (followSymlinks) {
        const followed = followSymlink(io.inPlace, operand);
        if ('panic' in followed) return panic(followed.panic);
        target = followed.path;
      }
      const read = io.read(operand);
      if (read.kind !== 'ok' && read.kind !== 'directory') {
        stderr += `sed: can't read ${operand}: ${readFailureText(read)}\n`;
        bad = true;
        continue;
      }
      if (read.kind === 'directory' || !io.inPlace.isRegularFile(operand)) return panic(`couldn't edit ${target}: not a regular file`);
      const temporary = io.inPlace.createTemporary(temporaryStem(target));
      if (temporary.error !== null) return panic(`couldn't open temporary file ${temporary.path}: ${temporary.error}`);
      const r = run([{ name: operand, text: read.text }]);
      stderr += r.stderr;
      const full = temporaryWriteFailure(r.writes, io.inPlace.freeBytes(temporary.path), temporary.path);
      if (full !== null) {
        io.inPlace.remove(temporary.path);
        return panic(full);
      }
      io.inPlace.write(temporary.path, r.output);
      io.inPlace.copyAttributes(operand, temporary.path);
      if (backupSuffix !== '') {
        const refused = io.inPlace.rename(target, backupName(target, backupSuffix));
        if (refused !== null) {
          io.inPlace.remove(temporary.path);
          return panic(`cannot rename ${target}: ${refused}`);
        }
      }
      const refused = io.inPlace.rename(temporary.path, target);
      if (refused !== null) {
        io.inPlace.remove(temporary.path);
        return panic(`cannot rename ${temporary.path}: ${refused}`);
      }
      if (r.exitCode) code = r.exitCode;
    }
    return done('', stderr, bad && code === 0 ? EXIT_BAD_INPUT : code);
  }

  const unreadable: string[] = [];
  const inputs: SedInput[] = [];
  let readError: string | null = null;
  for (const operand of files) {
    const read = io.read(operand);
    if (read.kind === 'ok') { inputs.push({ name: operand, text: read.text }); continue; }
    if (read.kind === 'directory') { readError = `sed: read error on ${operand}: Is a directory\n`; break; }
    unreadable.push(`sed: can't read ${operand}: ${readFailureText(read)}\n`);
  }
  const finish = (output: string, stderr: string, code: number): RunSedOutput => {
    if (readError !== null) return done(output, unreadable.join('') + stderr + readError, EXIT_PANIC);
    return done(output, unreadable.join('') + stderr, unreadable.length > 0 && code === 0 ? EXIT_BAD_INPUT : code);
  };

  if (separate) {
    let output = '';
    let stderr = '';
    let code = 0;
    for (const input of inputs) {
      const r = run([input]);
      output += r.output;
      stderr += r.stderr;
      if (r.exitCode) code = r.exitCode;
    }
    return finish(output, stderr, code);
  }

  const r = run(inputs);
  return finish(r.output, r.stderr, r.exitCode);
}
