import { fnmatch } from '../fs/Glob';
import { PROC_SYS, collectLeaves, writeKernelParameter, type ParameterRefusal, type SysctlFiles } from '../commands/net/Sysctl';
import { assignedLines } from '../commands/system/SystemdProgram';

interface Variable {
  readonly value: string | null;
  readonly ignoreFailure: boolean;
}

const REFUSALS: Readonly<Partial<Record<ParameterRefusal, string>>> = { ENOENT: 'No such file or directory', EINVAL: 'Invalid argument', EISDIR: 'Is a directory' };
const PRIVILEGE_REFUSALS: ReadonlySet<ParameterRefusal> = new Set(['EACCES', 'EPERM']);

const isGlob = (text: string): boolean => /[*?[]/.test(text);

export function normalizedVariable(key: string): string {
  const swapped = /[/.]/.exec(key)?.[0] === '.' ? key.replace(/[/.]/g, (separator) => (separator === '.' ? '/' : '.')) : key;
  return swapped.replace(/\/+/g, '/').replace(/^\/(?=.)/, '').replace(/(?<=.)\/$/, '');
}

const isUnder = (path: string, prefix: string): boolean => prefix === '' || path === prefix || path.startsWith(`${prefix}/`);

export class KernelVariables {
  private readonly variables = new Map<string, Variable>();
  private readonly prefixes: readonly string[];
  failed = false;

  constructor(private readonly files: SysctlFiles, private readonly privileged: boolean, prefixes: readonly string[], private readonly report: (line: string) => void) {
    this.prefixes = prefixes.map((prefix) => normalizedVariable(prefix).replace(/^proc\/sys(\/|$)/, ''));
  }

  private isWanted(key: string): boolean {
    return this.prefixes.length === 0 || this.prefixes.some((prefix) => isUnder(key, prefix));
  }

  read(path: string, text: string): void {
    for (const { number, line } of assignedLines(text)) {
      const marked = line.startsWith('-');
      const body = marked ? line.slice(1) : line;
      const equals = body.indexOf('=');
      if (equals < 0 && !marked) {
        this.report(`${path}:${number}: Line is not an assignment, ignoring: ${line}`);
        this.failed = true;
        continue;
      }
      const key = normalizedVariable((equals < 0 ? body : body.slice(0, equals)).trim());
      if (isGlob(key) || this.isWanted(key)) this.assign(key, { value: equals < 0 ? null : body.slice(equals + 1).trim(), ignoreFailure: marked && equals >= 0 });
    }
  }

  private assign(key: string, variable: Variable): void {
    const existing = this.variables.get(key);
    if (existing?.value === variable.value) {
      this.variables.set(key, { value: existing.value, ignoreFailure: existing.ignoreFailure || variable.ignoreFailure });
      return;
    }
    this.variables.delete(key);
    this.variables.set(key, variable);
  }

  apply(): void {
    for (const [key, { value, ignoreFailure }] of this.variables) {
      if (value === null) continue;
      for (const target of isGlob(key) ? this.matching(key) : [key]) this.write(target, value, ignoreFailure);
    }
  }

  private matching(pattern: string): string[] {
    const segments = pattern.split('/');
    return collectLeaves(this.files, PROC_SYS).map((path) => path.slice(PROC_SYS.length + 1)).filter((key) => {
      const parts = key.split('/');
      return parts.length === segments.length && parts.every((part, at) => fnmatch(segments[at], part)) && this.isWanted(key) && !this.variables.has(key);
    });
  }

  private write(key: string, value: string, ignoreFailure: boolean): void {
    const refusal = writeKernelParameter(this.files, `${PROC_SYS}/${key}`, value, this.privileged);
    if (refusal === null || ignoreFailure || PRIVILEGE_REFUSALS.has(refusal)) return;
    const missing = refusal === 'ENOENT';
    this.report(`Couldn't write '${value}' to '${key}'${missing ? ', ignoring' : ''}: ${REFUSALS[refusal]}`);
    if (!missing) this.failed = true;
  }
}
