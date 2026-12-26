import type { AccessMediator } from '../VirtualFileSystem';
import { AppArmorKernel, type ExecOutcome, type MediatedTask, type SecurityLabel } from './AppArmorKernel';
import type { LabelChange } from './AaExec';
import { kernelComm } from '../LinuxProcessManager';
import type { FileAccess } from './SecurityProfile';

export interface ConfinementHost {
  processLabel(): SecurityLabel;
  task(): MediatedTask;
  forkedPid(): number;
  audit(fields: Record<string, string | number>): void;
  realPath(path: string): string | null;
  lookup(path: string): { readonly uid: number; readonly directory: boolean } | null;
}

export interface EnteredProgram {
  readonly refusal: ProgramRefusal | null;
  readonly interpreted: boolean;
  leave(): void;
}

export interface ProgramRefusal {
  readonly text: string;
  readonly exitCode: number;
}

const LOADER_CACHE = '/etc/ld.so.cache';
export const C_LIBRARY = '/usr/lib/x86_64-linux-gnu/libc.so.6';
const MISSING_LIBRARY_STATUS = 127;
const SEGMENTATION_FAULT = 139;

const PRINTABLE = /^[!#-~]*$/;

function untrustedString(text: string): string {
  if (PRINTABLE.test(text) || text.startsWith('same as') || text.includes(' ') && !text.startsWith('/')) return `"${text}"`;
  return [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).toUpperCase().padStart(2, '0')).join('');
}

interface Running {
  readonly label: SecurityLabel;
  readonly program: string;
  readonly pid: number | null;
  readonly told: Set<string>;
}

export class ProgramConfinement implements AccessMediator {
  readonly kernel: AppArmorKernel;
  private running: Running | null = null;
  private everConfined = false;
  private readonly toldByShells = new Map<number, Set<string>>();

  constructor(private readonly host: ConfinementHost) {
    this.kernel = new AppArmorKernel({ audit: (fields) => this.record(fields), task: () => this.task() });
  }

  private suspended = false;
  private nextLabel: string | null = null;

  unmediated(run: () => void): void {
    const outer = this.suspended;
    this.suspended = true;
    try {
      run();
    } finally {
      this.suspended = outer;
    }
  }

  runs(program: string): boolean { return this.running?.program === program; }

  bound<A extends readonly unknown[], T>(run: (...args: A) => T): (...args: A) => T {
    const { running } = this;
    return (...args) => {
      const outer = this.running;
      this.running = running;
      try {
        return run(...args);
      } finally {
        this.running = outer;
      }
    };
  }

  asProgram<T>(program: string, run: () => T): T {
    const outer = this.running;
    this.running = { label: this.label(), program, pid: outer?.pid ?? null, told: new Set() };
    try {
      return run();
    } finally {
      this.running = outer;
    }
  }

  changesLabelTo(profile: string): LabelChange {
    if (this.kernel.find(profile) === null) return 'ENOENT';
    const current = this.kernel.find(this.label() ?? '');
    return current === null || current.mayChangeProfile(profile) ? 'changed' : 'EACCES';
  }

  nextProgramTakes(profile: string): void { this.nextLabel = profile; }

  active(): AccessMediator | null { return !this.suspended &&  this.everConfined && this.confines() ? this : null; }

  labelOfSpawned(parent: SecurityLabel, program: string): SecurityLabel {
    if (!program.startsWith('/')) return parent;
    const { label } = this.kernel.afterExec(parent, this.host.realPath(program) ?? program);
    if (label !== null) this.everConfined = true;
    return label;
  }

  describeProcess(label: SecurityLabel, pid: number): string {
    return this.kernel.describe(this.running !== null && this.host.task().pid === pid ? this.running.label : label);
  }

  private task(): MediatedTask {
    const shell = this.host.task();
    return this.running === null ? shell : { ...shell, pid: this.running.pid ?? shell.pid, comm: this.running.program };
  }

  label(): SecurityLabel { return this.running === null ? this.host.processLabel() : this.running.label; }

  private quiet = false;

  quietly(run: () => void): void {
    this.quiet = true;
    try {
      run();
    } finally {
      this.quiet = false;
    }
  }

  private record(untrusted: Record<string, string | number>): void {
    const fields = Object.fromEntries(Object.entries(untrusted).map(([name, value]) => [name, typeof value === 'string' && name !== 'signal' ? untrustedString(value) : value]));
    if (untrusted.apparmor === 'STATUS') {
      if (!this.quiet) this.host.audit(fields);
      return;
    }
    const told = this.running?.told ?? this.toldBy(this.host.task().pid);
    const key = JSON.stringify([fields.operation, fields.name, fields.requested_mask, fields.capname, fields.comm, fields.pid, fields.target, fields.apparmor]);
    if (told.has(key)) return;
    told.add(key);
    this.host.audit(fields);
  }

  private toldBy(pid: number): Set<string> {
    const known = this.toldByShells.get(pid);
    if (known !== undefined) return known;
    const made = new Set<string>();
    this.toldByShells.set(pid, made);
    return made;
  }

  enter(program: string, path: string, isScript: () => boolean): EnteredProgram {
    const outer = this.running;
    const real = this.host.realPath(path) ?? path;
    const owner = this.host.lookup(real)?.uid ?? 0;
    const from = this.label();
    const leave = (): void => { this.running = outer; };
    const pid = this.everConfined ? this.host.forkedPid() : null;
    if (pid !== null) this.running = { label: from, program: this.task().comm, pid, told: new Set() };
    const chosen = this.nextLabel;
    this.nextLabel = null;
    const outcome: ExecOutcome = chosen === null ? this.kernel.exec(from, real, owner) : { decision: 'allowed', label: chosen };
    if (outcome.decision === 'denied') return { refusal: { text: `${path}: Permission denied`, exitCode: 126 }, interpreted: false, leave };
    const confined = this.kernel.isConfined(outcome.label);
    this.running = { label: outcome.label, program: kernelComm(program.slice(program.lastIndexOf('/') + 1)), pid: pid ?? (confined ? this.host.forkedPid() : null), told: new Set() };
    if (!confined) return { refusal: null, interpreted: false, leave };
    this.everConfined = true;
    const interpreted = isScript();
    const refusal = this.startUp(program, real, owner, interpreted, this.kernel.isConfined(from) && from !== outcome.label);
    return { refusal, interpreted, leave };
  }

  private startUp(program: string, real: string, owner: number, interpreted: boolean, revalidates: boolean): ProgramRefusal | null {
    if (revalidates && !interpreted && !this.may('file_mmap', real, ['r', 'm'], owner)) return { text: 'Segmentation fault', exitCode: SEGMENTATION_FAULT };
    this.may('open', LOADER_CACHE, ['r'], 0);
    const failing = `${program}: error while loading shared libraries: libc.so.6:`;
    if (!this.may('open', C_LIBRARY, ['r'], 0)) {
      return { text: `${failing} cannot open shared object file: No such file or directory`, exitCode: MISSING_LIBRARY_STATUS };
    }
    if (!this.may('file_mmap', C_LIBRARY, ['m'], 0)) return { text: `${failing} failed to map segment from shared object`, exitCode: MISSING_LIBRARY_STATUS };
    if (interpreted && !this.may('open', real, ['r'], owner)) return { text: `${real}: Permission denied`, exitCode: 126 };
    return null;
  }

  asShell<T>(process: { securityLabel: SecurityLabel }, run: () => T): T {
    const outer = this.running;
    process.securityLabel = this.label();
    this.running = null;
    const restore = (): void => { this.running = outer; };
    try {
      const result = run();
      if (result instanceof Promise) return result.finally(restore) as T;
      restore();
      return result;
    } catch (error) {
      restore();
      throw error;
    }
  }

  private confines(): boolean { return this.kernel.isConfined(this.label()); }

  private may(operation: string, path: string, wanted: readonly FileAccess[], owner: number): boolean {
    return this.kernel.file(this.label(), operation, path, wanted, owner) === 'allowed';
  }

  private named(path: string): string {
    const real = this.host.realPath(path);
    if (real !== null) return real;
    const slash = path.lastIndexOf('/');
    const parent = this.host.realPath(slash <= 0 ? '/' : path.slice(0, slash));
    return parent === null ? path : `${parent === '/' ? '' : parent}/${path.slice(slash + 1)}`;
  }

  private entryNamed(path: string): string {
    const slash = path.lastIndexOf('/');
    const parent = this.host.realPath(slash <= 0 ? '/' : path.slice(0, slash));
    return parent === null ? path : `${parent === '/' ? '' : parent}/${path.slice(slash + 1)}`;
  }

  private request(operation: string, path: string, wanted: readonly FileAccess[]): boolean {
    const found = this.host.lookup(path);
    return this.may(operation, found?.directory === true && !path.endsWith('/') ? `${path}/` : path, wanted, found?.uid ?? this.host.task().fsuid);
  }

  opens(path: string, access: 'r' | 'w' | 'a'): boolean {
    if (!this.confines()) return true;
    const wanted: Readonly<Record<typeof access, readonly FileAccess[]>> = { r: ['r'], w: ['w', 'c'], a: ['a', 'c'] };
    return this.request('open', this.named(path), wanted[access]);
  }

  changes(path: string, operation: 'chmod' | 'chown' | 'truncate'): boolean { return !this.confines() || this.request(operation, this.named(path), ['w']); }

  creates(path: string, operation: 'mknod' | 'mkdir' | 'symlink'): boolean {
    if (!this.confines()) return true;
    const name = this.entryNamed(path);
    return this.may(operation, operation === 'mkdir' ? `${name}/` : name, ['c'], this.host.task().fsuid);
  }

  removes(path: string, directory: boolean): boolean {
    if (!this.confines()) return true;
    const name = this.entryNamed(path);
    return this.may(directory ? 'rmdir' : 'unlink', directory ? `${name}/` : name, ['d'], this.host.lookup(path)?.uid ?? 0);
  }

  renames(from: string, to: string, directory: boolean): boolean {
    if (!this.confines()) return true;
    const suffix = directory ? '/' : '';
    const owner = this.host.lookup(from)?.uid ?? 0;
    return this.may('rename_src', this.entryNamed(from) + suffix, ['w', 'r', 'd'], owner) && this.may('rename_dest', this.entryNamed(to) + suffix, ['w', 'c'], owner);
  }

  links(from: string, to: string): boolean {
    if (!this.confines()) return true;
    return this.may('link', this.entryNamed(to), ['l'], this.host.lookup(from)?.uid ?? 0);
  }

  capable(number: number, name: string): boolean { return !this.confines() || this.kernel.capable(this.label(), number, name) === 'allowed'; }

  opensSocket(family: string, type: string, protocol: number): boolean {
    return !this.confines() || this.kernel.socket(this.label(), 'create', family, type, protocol) === 'allowed';
  }
}
