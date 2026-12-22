import type { BackgroundChunk } from '@/bash/interpreter/BashInterpreter';
import type { ProcessEnd } from '../process/SteppedProcess';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { ExecCommand } from './ExecCommand';
import { expandedArguments } from './ExecCommand';
import { EXIT_CHDIR, EXIT_EXEC, EXIT_GROUP, EXIT_USER, exitStatusLabel } from './ExitStatus';
import { parseEnvironmentFile } from './EnvironmentFile';
import type { ServiceSettings, ServiceStream } from './ServiceSettings';
import type { UnitProcess } from './ServiceRun';
import type { ProcessAccount, UnitProcesses } from './UnitProcesses';

export interface UnitIdentity {
  readonly id: string;
  readonly user: string;
  readonly group: string;
  readonly ownsAccount: boolean;
}

export interface UnitProgramsHost {
  readonly vfs: VirtualFileSystem;
  readonly processes: UnitProcesses;
  account(name: string): { readonly name: string; readonly uid: number; readonly gid: number; readonly home: string; readonly shell: string } | null;
  groupId(name: string): number | null;
  executable(path: string, account: ProcessAccount): { readonly path: string } | { readonly error: string };
  journal(unit: string, identifier: string, line: string, pid: number, priority: number): void;
  report(unit: string, message: string): void;
  complain(unit: string, path: string, pid: number, message: string): void;
}

const MANAGER_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/snap/bin';
const INFO = 6;
const LEVEL_PREFIX = /^<([0-7])>/;
const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

class JournalStream {
  private pending = '';

  constructor(private readonly line: (text: string, priority: number) => void) {}

  write(text: string): void {
    const lines = (this.pending + text).split('\n');
    this.pending = lines.pop() ?? '';
    for (const line of lines) this.send(line);
  }

  end(): void {
    if (this.pending !== '') this.send(this.pending);
    this.pending = '';
  }

  private send(raw: string): void {
    const line = raw.trim();
    const prefix = LEVEL_PREFIX.exec(line);
    const text = prefix === null ? line : line.slice(prefix[0].length);
    if (text !== '') this.line(text, prefix === null ? INFO : Number(prefix[1]));
  }
}

export class UnitPrograms {
  constructor(private readonly host: UnitProgramsHost) {}

  spawn(
    unit: UnitIdentity, settings: ServiceSettings, command: ExecCommand, mainPid: number | null,
    extra: Readonly<Record<string, string>>, ended: (end: ProcessEnd) => void,
  ): UnitProcess | string {
    const { host } = this;
    const identity = host.account(unit.user);
    const group = unit.group === '' ? identity?.gid ?? null : host.groupId(unit.group);
    const acting = command.keepsPrivileges ? { name: 'root', uid: 0, gid: 0 } : { name: identity?.name ?? 'root', uid: identity?.uid ?? 0, gid: group ?? identity?.gid ?? 0 };
    const files = this.environmentFiles(settings);
    if (files === null) {
      host.report(unit.id, 'Failed to load environment files: No such file or directory');
      return 'No such file or directory';
    }
    const environment: Record<string, string> = {
      LANG: 'C.UTF-8', PATH: MANAGER_PATH,
      ...(mainPid === null ? {} : { MAINPID: String(mainPid) }),
      ...extra,
      ...(unit.ownsAccount && identity !== null ? this.accountVariables(identity) : {}),
      ...settings.environment,
      ...files,
    };
    const located = host.executable(command.path, acting);
    const path = 'path' in located ? located.path : command.path;
    const directory = settings.workingDirectory;
    const wanted = directory === null ? '/' : directory.path === '~' ? identity?.home ?? '/' : directory.path;
    const directoryIsThere = host.vfs.getType(host.vfs.normalizePath(wanted, '/')) === 'directory';
    const expanded = expandedArguments(command, environment);
    const argv = command.argv[0] === command.path ? [path, ...expanded.slice(1)] : expanded;
    const identifier = settings.syslogIdentifier ?? basename(path);
    const outputs = this.outputs(unit.id, settings, identifier, acting);
    const process = host.processes.spawn({
      unit: unit.id.replace(/\.service$/, ''), path, argv, account: acting, directory: directoryIsThere ? wanted : '/', environment,
      written: (chunks, pid) => outputs.write(chunks, pid),
      refused: (reason, pid) => this.complainAboutStep(unit.id, pid, EXIT_EXEC, path, reason),
      ended: (end) => {
        outputs.end();
        ended(end);
      },
    });
    return {
      pid: process.pid,
      begin: () => {
        const refusal = this.refusal(unit, settings, command, identity !== null, group !== null, directoryIsThere, located);
        if (refusal === null) {
          process.begin(null);
          return;
        }
        if (refusal.step === EXIT_EXEC) host.complain(unit.id, command.path, process.pid, `Failed to locate executable ${command.path}: ${refusal.reason}`);
        this.complainAboutStep(unit.id, process.pid, refusal.step, command.path, refusal.reason);
        process.begin(refusal.step);
      },
    };
  }

  signalGroup(unit: string, signal: 'SIGTERM' | 'SIGKILL'): number {
    return this.host.processes.signalGroup(unit, signal);
  }

  members(unit: string): readonly number[] {
    return this.host.processes.members(unit);
  }

  survivor(unit: string): number | null {
    return this.host.processes.members(unit)[0] ?? null;
  }

  whenGone(pid: number, gone: (end: ProcessEnd) => void): void {
    this.host.processes.whenGone(pid, gone);
  }

  removeFile(path: string): void {
    this.host.vfs.deleteFile(path);
  }

  private complainAboutStep(unit: string, pid: number, step: number, path: string, reason: string): void {
    this.host.complain(unit, path, pid, `Failed at step ${exitStatusLabel(step)} spawning ${path}: ${reason}`);
  }

  private accountVariables(account: { readonly name: string; readonly home: string; readonly shell: string }): Record<string, string> {
    const { name, home, shell } = account;
    return {
      ...(home === '/' ? {} : { HOME: home }), LOGNAME: name, USER: name,
      ...(/\/(nologin|false|true)$/.test(shell) || shell === '' ? {} : { SHELL: shell }),
    };
  }

  private environmentFiles(settings: ServiceSettings): Record<string, string> | null {
    const values: Record<string, string> = {};
    for (const { path, optional } of settings.environmentFiles) {
      const content = this.host.vfs.readFile(path);
      if (content !== null) Object.assign(values, parseEnvironmentFile(content));
      else if (!optional) return null;
    }
    return values;
  }

  private refusal(
    unit: UnitIdentity, settings: ServiceSettings, command: ExecCommand, knowsUser: boolean, knowsGroup: boolean, directoryIsThere: boolean,
    located: { readonly path: string } | { readonly error: string },
  ): { readonly step: number; readonly reason: string } | null {
    if (!knowsUser) return { step: EXIT_USER, reason: 'No such process' };
    if (!knowsGroup && unit.group !== '') return { step: EXIT_GROUP, reason: 'No such process' };
    if (!directoryIsThere && settings.workingDirectory?.optional !== true) return { step: EXIT_CHDIR, reason: 'No such file or directory' };
    return 'error' in located ? { step: EXIT_EXEC, reason: located.error } : null;
  }

  private outputs(unit: string, settings: ServiceSettings, identifier: string, account: ProcessAccount): { write(chunks: readonly BackgroundChunk[], pid: number): void; end(): void } {
    const { host } = this;
    let writer = 0;
    const streams = new Map<ServiceStream, { write(text: string): void; end(): void }>();
    const opened = (stream: ServiceStream): { write(text: string): void; end(): void } => {
      const known = streams.get(stream);
      if (known !== undefined) return known;
      const sink = stream.kind === 'file' ? this.fileSink(stream, account)
        : stream.kind === 'null' ? { write: () => undefined, end: () => undefined }
          : new JournalStream((line, priority) => host.journal(unit, identifier, line, writer, priority));
      streams.set(stream, sink);
      return sink;
    };
    const out = settings.standardOutput.kind === 'inherit' ? { kind: 'null' as const } : settings.standardOutput;
    const error = settings.standardError.kind === 'inherit' ? out : settings.standardError;
    return {
      write: (chunks, pid) => {
        writer = pid;
        for (const { fd, text } of chunks) opened(fd === 1 ? out : error).write(text);
      },
      end: () => { for (const sink of streams.values()) sink.end(); },
    };
  }

  private fileSink(stream: Extract<ServiceStream, { kind: 'file' }>, account: ProcessAccount): { write(text: string): void; end(): void } {
    const { vfs } = this.host;
    if (stream.mode === 'truncate') vfs.writeFile(stream.path, '', 0, 0, 0o022);
    let offset = 0;
    return {
      write: (text) => {
        if (stream.mode !== 'file') {
          vfs.writeFile(stream.path, text, account.uid, account.gid, 0o022, true);
          return;
        }
        const current = vfs.readFile(stream.path) ?? '';
        vfs.writeFile(stream.path, current.slice(0, offset) + text + current.slice(offset + text.length), 0, 0, 0o022);
        offset += text.length;
      },
      end: () => undefined,
    };
  }
}
