import { strerror, type Errno } from '@/network/core/Errno';
import { getoptDiagnostic, shortOptions, type LongOption } from '../../commands/Getopt';
import type { CoreutilsRun } from '../../coreutils/CoreutilsKit';
import type { LinuxProcess } from '../LinuxProcess';

const UTIL_LINUX = 'util-linux 2.37.2';
const EXIT_FAILURE = 1;
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;

export interface ProcessToolHost {
  readonly uid: number;
  readonly cpuCount: number;
  readonly totalPages: number;
  own(): LinuxProcess;
  find(pid: number): LinuxProcess | undefined;
  list(): readonly LinuxProcess[];
  uidOf(name: string): number | null;
  renice(pid: number, nice: number): void;
}

export interface ToolOutcome extends CoreutilsRun {
  readonly exec?: readonly string[];
}

export interface ParsedToolOptions {
  readonly options: ReadonlyArray<{ readonly letter: string; readonly argument: string; readonly given: boolean }>;
  readonly operands: readonly string[];
}

class ToolExit {
  constructor(readonly status: number) {}
}

export class ProcessTool {
  private stdout = '';
  private stderr = '';
  private interleaved = '';

  private constructor(readonly name: string, private readonly numberFailureStatus: number) {}

  static run(name: string, body: (tool: ProcessTool) => readonly string[] | void, numberFailureStatus = EXIT_FAILURE): ToolOutcome {
    const tool = new ProcessTool(name, numberFailureStatus);
    try {
      const exec = body(tool);
      return { ...tool.streams(), exitCode: 0, ...(exec ? { exec } : {}) };
    } catch (stop) {
      if (!(stop instanceof ToolExit)) throw stop;
      return { ...tool.streams(), exitCode: stop.status };
    }
  }

  private streams(): Pick<CoreutilsRun, 'stdout' | 'stderr' | 'interleaved'> {
    return { stdout: this.stdout, stderr: this.stderr, interleaved: this.interleaved };
  }

  private complain(text: string): void {
    this.stderr += text;
    this.interleaved += text;
  }

  print(text: string): void {
    this.stdout += text;
    this.interleaved += text;
  }

  warnx(message: string): void { this.complain(`${this.name}: ${message}\n`); }

  warn(message: string, errno: Errno): void { this.warnx(`${message}: ${strerror(errno)}`); }

  exit(status: number): never { throw new ToolExit(status); }

  errx(message: string, status = EXIT_FAILURE): never {
    this.warnx(message);
    return this.exit(status);
  }

  err(message: string, errno: Errno, status = EXIT_FAILURE): never {
    this.warn(message, errno);
    return this.exit(status);
  }

  tryHelp(status = EXIT_FAILURE): never {
    this.complain(`Try '${this.name} --help' for more information.\n`);
    return this.exit(status);
  }

  columns<C extends { readonly name: string }>(list: string, known: readonly C[], already?: readonly C[]): readonly C[] {
    const adds = already !== undefined && list.startsWith('+');
    const chosen: C[] = adds ? [...already] : [];
    let rest = adds ? list.slice(1) : list;
    if (rest === '') return adds ? chosen : this.exit(EXIT_FAILURE);
    while (rest !== '') {
      const comma = rest.indexOf(',');
      const end = comma < 0 || comma === rest.length - 1 ? rest.length : comma;
      if (end === 0) return this.exit(EXIT_FAILURE);
      const column = known.find(({ name }) => name === rest.slice(0, end).toUpperCase());
      if (column === undefined) return this.errx(`unknown column: ${rest}`);
      if (chosen.length >= known.length * 2) return this.exit(EXIT_FAILURE);
      chosen.push(column);
      rest = rest.slice(end + 1);
    }
    return chosen;
  }

  refuseTogether(group: readonly LongOption[], given: ReadonlySet<string>): void {
    if (group.every(({ letter }) => given.has(letter))) this.errx(`mutually exclusive arguments:${group.map(({ name }) => ` --${name}`).join('')}`);
  }

  version(): never {
    this.print(`${this.name} from ${UTIL_LINUX}\n`);
    return this.exit(0);
  }

  help(text: string): never {
    this.print(text);
    return this.exit(0);
  }

  options(args: readonly string[], optstring: string, long: readonly LongOption[], usage: string, usageStatus = EXIT_FAILURE): ParsedToolOptions {
    const options: Array<{ letter: string; argument: string; given: boolean }> = [];
    const operands: string[] = [];
    for (const item of shortOptions(args, optstring, long)) {
      if (item.kind === 'operand') operands.push(item.value);
      else if (item.kind !== 'option') {
        this.complain(`${getoptDiagnostic(this.name, item)}\n`);
        this.tryHelp(usageStatus);
      } else if (item.letter === 'h') this.help(usage);
      else if (item.letter === 'V') this.version();
      else options.push({ letter: item.letter, argument: item.argument ?? '', given: item.argument !== undefined });
    }
    return { options, operands };
  }

  int32(text: string | undefined, complaint: string): number {
    const shown = `${complaint}: '${text ?? ''}'`;
    if (text === undefined || !/^\s*[-+]?\d+$/.test(text)) return this.errx(shown, this.numberFailureStatus);
    const value = Number(text);
    return value < INT32_MIN || value > INT32_MAX ? this.err(shown, 'ERANGE', this.numberFailureStatus) : value;
  }

  unsigned(text: string, complaint: string): number {
    return /^\s*\+?\d+$/.test(text) ? Number(text) : this.errx(`${complaint}: '${text}'`, this.numberFailureStatus);
  }

  seconds(text: string, complaint: string): number {
    const value = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(text) ? Number(text) : NaN;
    return Number.isNaN(value) ? this.errx(`${complaint}: '${text}'`, this.numberFailureStatus) : value;
  }
}

export const HELP_AND_VERSION: readonly LongOption[] = [
  { name: 'help', letter: 'h', takesArgument: false },
  { name: 'version', letter: 'V', takesArgument: false },
];

export function helpTail(column: number, page: string): string {
  const row = (names: string, text: string): string => `${names.padEnd(column)}${text}\n`;
  return `${row(' -h, --help', 'display this help')}${row(' -V, --version', 'display version')}\nFor more details see ${page}.\n`;
}

export const flagOption = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: false });
export const valuedOption = (name: string, letter: string): LongOption => ({ name, letter, takesArgument: true });
