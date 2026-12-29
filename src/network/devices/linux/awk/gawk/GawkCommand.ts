import { strerror } from '@/network/core/Errno';
import { shortOptions, type LongOption } from '@/network/devices/linux/commands/Getopt';
import type { Place } from './GawkAst';
import { extensionNamed, type Extension } from './GawkExtensions';
import { EXIT_FATAL, GawkInterpreter, type GawkOptions } from './GawkInterpreter';
import { unescaped, type Complaints, type GawkSource } from './GawkLexer';
import { GawkFailure } from './GawkMemory';
import { GawkParser, type SourceFinder } from './GawkParser';
import { BrokenPipe, OutputSink, type GawkHost } from './GawkStreams';
import { GawkArray } from './GawkArray';
import { RegexCache } from './GawkRegex';
import { TypedRegex, UserInput, type Scalar } from './GawkValues';

export const GAWK_VERSION = 'GNU Awk 5.1.0, API: 3.0 (GNU MPFR 4.1.0, GNU MP 6.2.1)';

const EXIT_SUCCESS = 0;
const EXIT_FAILURE = 1;
const DEFAULT_PATH = '.:/usr/share/awk';
const DEFAULT_VARIABLE_FILE = 'awkvars.out';
const NOWHERE: Place = { source: null, line: 0 };

const SHORT_OPTIONS = '+F:f:v:W:bcCd::D::e:E:ghi:l:L::nNo::Op::MPrSstVYZ:';
const plain = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });
const optional = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false, optionalArgument: true });
const LONG_OPTIONS: readonly LongOption[] = [
  valued('assign', 'v'), plain('bignum', 'M'), plain('characters-as-bytes', 'b'), plain('copyright', 'C'), optional('debug', 'D'), optional('dump-variables', 'd'), valued('exec', 'E'),
  valued('field-separator', 'F'), valued('file', 'f'), plain('gen-pot', 'g'), plain('help', 'h'), valued('include', 'i'), optional('lint', 'L'), plain('lint-old', 't'), valued('load', 'l'),
  plain('non-decimal-data', 'n'), plain('no-optimize', 's'), plain('nostalgia', ''), plain('optimize', 'O'), plain('posix', 'P'), optional('pretty-print', 'o'), optional('profile', 'p'),
  plain('re-interval', 'r'), plain('sandbox', 'S'), valued('source', 'e'), plain('traditional', 'c'), plain('use-lc-numeric', 'N'), plain('version', 'V'),
];
const ABSENCES: ReadonlySet<string> = new Set([strerror('ENOENT'), strerror('ENOTDIR'), strerror('ELOOP')]);
const NOT_SIMULATED: Readonly<Record<string, string>> = { M: '--bignum', D: '--debug', g: '--gen-pot', o: '--pretty-print', p: '--profile' };

const COPYRIGHT = `Copyright (C) 1989, 1991-2020 Free Software Foundation.

This program is free software; you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation; either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see http://www.gnu.org/licenses/.
`;

const usage = (name: string): string => `Usage: ${name} [POSIX or GNU style options] -f progfile [--] file ...
Usage: ${name} [POSIX or GNU style options] [--] 'program' file ...
POSIX options:\t\tGNU long options: (standard)
\t-f progfile\t\t--file=progfile
\t-F fs\t\t\t--field-separator=fs
\t-v var=val\t\t--assign=var=val
Short options:\t\tGNU long options: (extensions)
\t-b\t\t\t--characters-as-bytes
\t-c\t\t\t--traditional
\t-C\t\t\t--copyright
\t-d[file]\t\t--dump-variables[=file]
\t-D[file]\t\t--debug[=file]
\t-e 'program-text'\t--source='program-text'
\t-E file\t\t\t--exec=file
\t-g\t\t\t--gen-pot
\t-h\t\t\t--help
\t-i includefile\t\t--include=includefile
\t-l library\t\t--load=library
\t-L[fatal|invalid|no-ext]\t--lint[=fatal|invalid|no-ext]
\t-M\t\t\t--bignum
\t-N\t\t\t--use-lc-numeric
\t-n\t\t\t--non-decimal-data
\t-o[file]\t\t--pretty-print[=file]
\t-O\t\t\t--optimize
\t-p[file]\t\t--profile[=file]
\t-P\t\t\t--posix
\t-r\t\t\t--re-interval
\t-s\t\t\t--no-optimize
\t-S\t\t\t--sandbox
\t-t\t\t\t--lint-old
\t-V\t\t\t--version

To report bugs, see node \`Bugs' in \`gawk.info'
which is section \`Reporting Problems and Bugs' in the
printed version.  This same information may be found at
https://www.gnu.org/software/gawk/manual/html_node/Bugs.html.
PLEASE do NOT try to report bugs by posting in comp.lang.awk,
or by using a web forum such as Stack Overflow.

gawk is a pattern scanning and processing language.
By default it reads standard input and writes standard output.

Examples:
\t${name} '{ sum += $1 }; END { print sum }' file
\t${name} -F: '{ print $1 }' /etc/passwd
`;

export interface GawkResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly transcript: string;
  readonly exitCode: number;
}

type Wanted = { readonly kind: 'file' | 'include' | 'text' | 'library'; readonly value: string };
type Assignment = { readonly kind: 'variable' | 'separator'; readonly text: string };

interface Request {
  readonly wanted: Wanted[];
  readonly assignments: Assignment[];
  readonly letters: Set<string>;
  operands: number;
  stoppedEarly: boolean;
  variableFile: string | null;
}

class Leave extends Error {
  constructor(readonly exitCode: number) {
    super();
  }
}

const isAttached = (word: string, letter: string, argument: string, long: string | undefined): boolean => (long === undefined ? word.endsWith(`${letter}${argument}`) && word.length > 2 : word.includes('='));

class GawkCommand {
  private readonly sink = new OutputSink();
  private readonly request: Request;
  private machine: GawkInterpreter | null = null;

  constructor(private readonly args: readonly string[], private readonly host: GawkHost) {
    this.request = { wanted: [], assignments: [], letters: new Set(), operands: args.length, stoppedEarly: false, variableFile: null };
  }

  private complain(text: string): void {
    this.sink.write('stderr', `${this.host.name}: ${text}\n`);
  }

  private at({ source, line }: Place): string {
    return line > 0 ? `${source === null ? 'cmd. line' : source}:${line}: ` : '';
  }

  private readonly complaints: Complaints = {
    message: (place, text) => this.complain(`${this.at(place)}${text}`),
    warning: (place, text) => this.complain(`${this.at(place)}${this.machine?.position() ?? ''}warning: ${text}`),
  };

  private fatal(message: string, place: Place = NOWHERE): never {
    this.complain(`${this.at(place)}${this.machine?.position() ?? ''}fatal: ${message.replace(/^fatal: /, '')}`);
    throw new Leave(EXIT_FATAL);
  }

  private showUsage(): never {
    this.sink.write('stderr', usage(this.host.name));
    throw new Leave(EXIT_FAILURE);
  }

  private readOptions(): void {
    const { args, request } = this;
    if (args.length === 0) this.showUsage();
    let next = 0;
    for (const found of shortOptions(args, SHORT_OPTIONS, LONG_OPTIONS)) {
      if (found.kind === 'operand') { request.operands = found.index; return; }
      if (found.kind === 'missing-argument') {
        this.complain(`option requires an argument -- ${found.letter}`);
        this.showUsage();
      }
      if (found.kind !== 'option') {
        if (this.request.letters.has('P')) {
          this.complain(found.kind === 'invalid' ? `invalid option -- '${found.letter}'` : `unrecognized option '${args[next]}'`);
          continue;
        }
        request.operands = next;
        request.stoppedEarly = true;
        return;
      }
      const { letter, argument, long, index } = found;
      next = index + 1 + (argument !== undefined && !isAttached(args[index], letter, argument, long) ? 1 : 0);
      if (letter === 'W') this.wOption(argument ?? '');
      else this.take(letter, argument);
      if (letter === 'E') { request.operands = next; return; }
    }
    request.operands = args.length;
  }

  private wOption(text: string): void {
    for (const found of shortOptions([`--${text}`], SHORT_OPTIONS, LONG_OPTIONS)) {
      if (found.kind === 'option') this.take(found.letter, found.argument);
      else this.complain(`option \`-W ${text}' unrecognized, ignored`);
    }
  }

  private take(letter: string, argument: string | undefined): void {
    const { request } = this;
    const refused = NOT_SIMULATED[letter];
    if (refused !== undefined) this.fatal(`${refused} is not supported by this simulator`);
    request.letters.add(letter);
    switch (letter) {
      case 'F': request.assignments.push({ kind: 'separator', text: argument ?? '' }); break;
      case 'v': request.assignments.push({ kind: 'variable', text: argument ?? '' }); break;
      case 'E': case 'f': request.wanted.push({ kind: 'file', value: argument ?? '' }); break;
      case 'e':
        if (argument === '') this.complaints.warning(NOWHERE, "empty argument to `-e/--source' ignored");
        else request.wanted.push({ kind: 'text', value: argument ?? '' });
        break;
      case 'i': request.wanted.push({ kind: 'include', value: argument ?? '' }); break;
      case 'l': request.wanted.push({ kind: 'library', value: argument ?? '' }); break;
      case 'd': request.variableFile = argument || DEFAULT_VARIABLE_FILE; break;
      case 'C':
        this.sink.write('stdout', COPYRIGHT);
        throw new Leave(EXIT_SUCCESS);
      case 'h':
        this.sink.write('stdout', usage(this.host.name));
        throw new Leave(EXIT_SUCCESS);
      default:
    }
  }

  private locate(name: string): { readonly path: string; readonly text: string } | { readonly problem: string } {
    const directories = name.includes('/') ? [''] : (this.host.environment.AWKPATH || DEFAULT_PATH).split(':').map((directory) => (directory === '' || directory === '.' ? './' : `${directory}/`));
    let problem = strerror('ENOENT');
    for (const suffix of ['', '.awk']) {
      if (suffix !== '' && (this.request.letters.has('c') || this.request.letters.has('P'))) break;
      for (const directory of directories) {
        const path = `${directory === './' ? '' : directory}${name}${suffix}`;
        const found = this.host.read(path);
        if ('text' in found) return { path, text: found.text };
        if (name.includes('/') || !ABSENCES.has(found.problem)) problem = found.problem;
      }
    }
    return { problem };
  }

  private readonly included = new Map<string, 'file' | 'include'>();
  private readonly extensions: Record<string, Extension[string]> = {};

  private readonly finder: SourceFinder = {
    include: (name) => {
      const found = this.locate(name);
      if ('problem' in found) return found.problem;
      const known = this.included.get(found.path);
      if (known === 'file') return this.fatal(`cannot include \`${name}' and use it as a program file`);
      if (known === 'include') return 'already';
      this.included.set(found.path, 'include');
      return { name, text: found.text };
    },
    load: (name) => {
      const extension = extensionNamed(name);
      if (extension === null) return strerror('ENOENT');
      Object.assign(this.extensions, extension);
      return null;
    },
  };

  private sourceOf({ kind, value }: Wanted): GawkSource | null {
    if (kind === 'text') return { name: null, text: value };
    if (kind === 'library') {
      const problem = this.finder.load(value);
      if (problem !== null) this.fatal(`cannot open shared library \`${value}' for reading: ${problem}`);
      return null;
    }
    if (kind === 'file' && (value === '-' || value === '/dev/stdin')) return { name: value === '-' ? '-' : value, text: this.host.standardInput };
    if (kind === 'file') {
      const found = this.locate(value);
      if ('problem' in found) this.fatal(`cannot open source file \`${value}' for reading: ${found.problem}`);
      if (this.included.get(found.path) === 'include') this.fatal(`cannot include \`${value}' and use it as a program file`);
      this.included.set(found.path, 'file');
      return { name: value, text: found.text };
    }
    const found = this.finder.include(value);
    if (found === 'already') return null;
    return typeof found === 'object' ? found : this.fatal(`cannot open source file \`${value}' for reading: ${found}`);
  }

  private options(): GawkOptions {
    const { letters } = this.request;
    const posix = letters.has('P') || this.host.environment.POSIXLY_CORRECT !== undefined;
    if (posix && letters.has('c')) this.complaints.warning(NOWHERE, "`--posix' overrides `--traditional'");
    const traditional = posix || letters.has('c');
    if (traditional && letters.has('n')) this.complaints.warning(NOWHERE, "`--posix'/`--traditional' overrides `--non-decimal-data'");
    return {
      posix, traditional, nonDecimal: letters.has('n') && !traditional, sandbox: letters.has('S'), assignmentsAllowed: !letters.has('E'), thousands: this.host.thousands,
    };
  }

  private preassign(machine: GawkInterpreter, options: GawkOptions): void {
    for (const { kind, text } of this.request.assignments) {
      if (kind === 'separator') {
        const separator = text === 't' && options.traditional && !options.posix ? '\t' : unescaped(text, (message) => machine.warn(message));
        machine.memory.setGlobal('FS', separator);
      } else if (!text.includes('=')) {
        this.sink.write('stderr', `${this.host.name}: \`${text}' argument to \`-v' not in \`var=value' form\n\n`);
        this.showUsage();
      } else machine.assignArgument(text, true);
    }
  }

  private dumpVariables(machine: GawkInterpreter, file: string): void {
    const described = (value: Scalar): string => {
      if (typeof value === 'number') return machine.memory.formatted('%.17g', [value]);
      if (value instanceof TypedRegex) return `@/${value.text}/`;
      if (value instanceof UserInput && value.number !== null) return machine.memory.formatted('%.17g', [value.number]);
      return JSON.stringify(machine.memory.textOf(value)).replace(/\\u001c/g, '\\034');
    };
    const lines = [...machine.memory.globals].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)).map(([name]) => {
      const value = machine.slotOf(name).isUntyped ? null : machine.slotValue(name);
      return `${name}: ${value === null ? 'untyped variable' : value instanceof GawkArray ? `array, ${value.size} elements` : described(value)}\n`;
    });
    if (file === '-') this.sink.write('stdout', lines.join(''));
    else if (this.host.write(file, lines.join(''), false) !== null) this.complaints.warning(NOWHERE, `could not open \`${file}' for writing: Permission denied`);
  }

  private execute(): number {
    this.readOptions();
    const { request, args } = this;
    if (request.letters.has('V')) {
      this.sink.write('stdout', `${GAWK_VERSION}\n${COPYRIGHT}`);
      return EXIT_SUCCESS;
    }
    if (!request.wanted.some(({ kind }) => kind === 'file' || kind === 'text')) {
      if (request.operands >= args.length || request.stoppedEarly) this.showUsage();
      request.wanted.push({ kind: 'text', value: args[request.operands++] });
    }
    const options = this.options();
    const regexes = new RegexCache(options.traditional && !options.posix);
    const parser = new GawkParser(options, this.complaints, this.finder, regexes);
    for (const wanted of request.wanted) {
      const source = this.sourceOf(wanted);
      if (source !== null) parser.parse(source);
    }
    parser.finish();
    const machine = new GawkInterpreter(parser.program, options, this.host, this.sink, this.complaints, regexes, this.extensions);
    machine.setArguments(this.host.name, args.slice(request.operands));
    this.preassign(machine, options);
    if (parser.errors > 0) return EXIT_FAILURE;
    this.machine = machine;
    const status = machine.run();
    if (request.variableFile !== null) this.dumpVariables(machine, request.variableFile);
    return status;
  }

  run(): GawkResult {
    let exitCode = EXIT_FATAL;
    try {
      exitCode = this.execute();
    } catch (error) {
      if (error instanceof Leave) exitCode = error.exitCode;
      else if (error instanceof GawkFailure) this.failed(error);
      else if (!(error instanceof BrokenPipe)) throw error;
      this.machine?.streams.closeEverything();
    }
    return { stdout: this.sink.stdout, stderr: this.sink.stderr, transcript: this.sink.transcript, exitCode };
  }

  private failed(error: GawkFailure): void {
    try {
      this.fatal(error.message, error.place ?? this.machine?.place ?? NOWHERE);
    } catch (left) {
      if (!(left instanceof Leave)) throw left;
    }
  }
}

export function runGawk(args: readonly string[], host: GawkHost): GawkResult {
  return new GawkCommand(args, host).run();
}

export function gawkReadsStandardInput(args: readonly string[]): boolean {
  const texts: string[] = [];
  let operands = args.length;
  for (const found of shortOptions(args, SHORT_OPTIONS, LONG_OPTIONS)) {
    if (found.kind === 'operand') { operands = found.index; break; }
    if (found.kind !== 'option' || found.letter === 'V' || found.letter === 'h' || found.letter === 'C') return false;
    if (found.letter === 'f' || found.letter === 'E') texts.push('{}');
    if (found.letter === 'e') texts.push(found.argument ?? '');
  }
  if (texts.length === 0) texts.push(args[operands++] ?? '');
  if (args.slice(operands).some((operand) => operand === '-' || operand === '/dev/stdin')) return true;
  if (args.slice(operands).some((operand) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(operand))) return false;
  const silent: Complaints = { message: () => undefined, warning: () => undefined };
  const parser = new GawkParser({ posix: false, traditional: false }, silent, { include: () => 'already', load: () => null }, new RegexCache(false));
  try {
    texts.forEach((text) => parser.parse({ name: null, text }));
  } catch (error) {
    if (error instanceof GawkFailure) return false;
    throw error;
  }
  return parser.errors === 0 && (parser.program.rules.some(({ kind }) => kind !== 'BEGIN') || texts.some((text) => /\bgetline\b/.test(text)));
}
