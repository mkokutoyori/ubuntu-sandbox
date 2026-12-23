import type { Eventual } from '@/events/Eventual';
import type { LinuxService } from '../service/LinuxService';
import { runSleep } from '../coreutils/Sleep';
import { argvWithEnvironment, type ExecCommand } from './ExecCommand';
import { fullUnitName } from './DependencyGraph';
import { wordsOf } from './ConfigFiles';
import { EXIT_CHDIR, EXIT_EXEC, EXIT_NAMESPACE, EXIT_USER } from './ExitStatus';
import { confinementOf, directoryEnvironmentOf, missingPathOf, type UnitConfinement } from './UnitConfinement';

export interface UnitProcess {
  readonly argv: readonly string[];
  readonly environment: Record<string, string>;
  readonly user: string;
  readonly directory: string;
  readonly umask: number | null;
  readonly pid: number;
  readonly confinement: UnitConfinement | null;
  readonly holdsNobody?: boolean;
  readonly group: string | null;
  readonly supplementaryGroups: readonly string[];
}

export interface ProgramOutcome {
  readonly output: string;
  readonly exitCode: number;
  readonly elapsedMs?: number;
}

export type ProgramNature = 'missing' | 'forbidden' | 'script' | 'command' | 'daemon';

export interface UnitProgramHost {
  natureOf(path: string, user: string): ProgramNature;
  isDirectory(path: string): boolean;
  exists(path: string): boolean;
  within<T>(confinement: UnitConfinement | null, task: () => T): T;
  forget(unit: string): void;
  readFile(path: string): string | null;
  account(user: string): { readonly uid: number; readonly gid: number; readonly home: string; readonly shell: string } | null;
  run(process: UnitProcess, patient: boolean): Eventual<ProgramOutcome>;
  loops(path: string, argv: readonly string[]): boolean;
  after(delayMs: number, task: () => void): void;
  journal(unit: string, identifier: string, line: string, pid: number, priority?: number): void;
}

export interface SpawnFailure {
  readonly exitCode: number;
  readonly lines: readonly string[];
}

const SYSTEMD_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';
const NEVER_ENDING: Readonly<Record<string, (args: readonly string[]) => boolean>> = {
  tail: (args) => args.some((word) => /^-[A-Za-z]*[fF]|^--follow/.test(word)),
  nc: (args) => args.some((word) => /^-[A-Za-z]*l/.test(word)),
  tcpdump: (args) => !args.some((word) => /^-[A-Za-z]*c/.test(word)),
  watch: () => true, top: () => true, python3: () => true, socat: () => true,
};

const assignment = (text: string): [string, string] | null => {
  const equals = text.indexOf('=');
  return equals > 0 ? [text.slice(0, equals), text.slice(equals + 1)] : null;
};

function environmentFileEntries(text: string): [string, string][] {
  return text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^[#;]/.test(line))
    .map((line) => assignment(line)).filter((entry): entry is [string, string] => entry !== null)
    .map(([name, value]) => [name.trim(), wordsOf(value, true, true).join(' ')]);
}

export function unitEnvironment(u: LinuxService, host: UnitProgramHost, extra: Readonly<Record<string, string>>): Record<string, string> {
  const environment: Record<string, string> = { LANG: 'C.UTF-8', PATH: SYSTEMD_PATH };
  if ((u.settings.User ?? []).length > 0) {
    const account = host.account(u.user);
    Object.assign(environment, { USER: u.user, LOGNAME: u.user, HOME: account?.home ?? '/', SHELL: account?.shell ?? '/bin/sh' });
  }
  for (const value of u.settings.Environment ?? []) {
    for (const word of wordsOf(value, true, true)) {
      const entry = assignment(word);
      if (entry !== null) environment[entry[0]] = entry[1];
    }
  }
  for (const value of u.settings.EnvironmentFile ?? []) {
    for (const [name, text] of environmentFileEntries(host.readFile(value.replace(/^-/, '')) ?? '')) environment[name] = text;
  }
  return Object.assign(environment, directoryEnvironmentOf(u), extra);
}

const lastOf = (values: readonly string[] | undefined): string | undefined => values?.[values.length - 1];

function directoryOf(u: LinuxService, host: UnitProgramHost): string {
  const wanted = lastOf(u.settings.WorkingDirectory)?.replace(/^-/, '') ?? '/';
  return wanted === '~' ? host.account(u.user)?.home ?? '/' : wanted;
}

export function confinementFor(u: LinuxService, command: ExecCommand): UnitConfinement | null {
  return command.fullyPrivileged ? null : confinementOf(u, fullUnitName(u.name));
}

export function processOf(u: LinuxService, command: ExecCommand, host: UnitProgramHost, extra: Readonly<Record<string, string>>, pid: number): UnitProcess {
  const environment = unitEnvironment(u, host, extra);
  const umask = lastOf(u.settings.UMask);
  return {
    argv: argvWithEnvironment(command, environment), environment,
    user: command.fullyPrivileged || command.keepsUser ? 'root' : u.user,
    group: command.fullyPrivileged || command.keepsUser ? null : lastOf(u.settings.Group) ?? null,
    supplementaryGroups: command.fullyPrivileged || command.keepsUser ? [] : (u.settings.SupplementaryGroups ?? []).flatMap((value) => value.split(/\s+/)).filter((word) => word !== ''),
    directory: directoryOf(u, host), umask: umask === undefined ? null : parseInt(umask, 8), pid,
    confinement: confinementFor(u, command),
  };
}

export function spawnFailureOf(u: LinuxService, command: ExecCommand, host: UnitProgramHost): SpawnFailure | null {
  const failed = (exitCode: number, step: string, reason: string, ...before: string[]): SpawnFailure => (
    { exitCode, lines: [...before, `Failed at step ${step} spawning ${command.path}: ${reason}`] });
  if (host.account(u.user) === null && !u.dynamicUser) {
    return failed(EXIT_USER, 'USER', 'No such process', 'Failed to determine user credentials: No such process');
  }
  const confinement = confinementFor(u, command);
  const missing = confinement === null ? null : missingPathOf(confinement, (path) => host.exists(path));
  if (missing !== null) {
    return failed(EXIT_NAMESPACE, 'NAMESPACE', 'No such file or directory', `Failed to set up mount namespacing: ${missing}: No such file or directory`);
  }
  const directory = directoryOf(u, host);
  const found = host.within(confinement, () => ({ nature: host.natureOf(command.path, u.user), directory: host.isDirectory(directory) }));
  if (found.nature === 'missing') return failed(EXIT_EXEC, 'EXEC', 'No such file or directory', `Failed to locate executable ${command.path}: No such file or directory`);
  if (found.nature === 'forbidden') return failed(EXIT_EXEC, 'EXEC', 'Permission denied', `Failed to locate executable ${command.path}: Permission denied`);
  if (!found.directory && !(lastOf(u.settings.WorkingDirectory) ?? '').startsWith('-')) {
    return failed(EXIT_CHDIR, 'CHDIR', 'No such file or directory', 'Changing to the requested working directory failed: No such file or directory');
  }
  return null;
}

export function sleepSecondsOf(argv: readonly string[]): number | null {
  if (!/(^|\/)sleep$/.test(argv[0])) return null;
  const slept = runSleep(argv.slice(1));
  return slept.exitCode === 0 ? slept.seconds : null;
}

export function neverEnds(argv: readonly string[]): boolean {
  const name = argv[0].slice(argv[0].lastIndexOf('/') + 1);
  return NEVER_ENDING[name]?.(argv.slice(1)) ?? sleepSecondsOf(argv) === Infinity;
}

export function identifierOf(u: LinuxService, command: ExecCommand): string {
  return lastOf(u.settings.SyslogIdentifier) || command.path.slice(command.path.lastIndexOf('/') + 1);
}
