import type { BackgroundChunk, ExternalCommandResult, ExternalRequest } from '@/bash/interpreter/BashInterpreter';
import { SIGNAL_NUMBERS, type LinuxProcessManager, type Signal } from '../LinuxProcessManager';
import type { UnitConfinement } from './UnitConfinement';
import { SteppedProcess, type NetworkAnswer, type ProcessEnd, type ProcessHost, type SteppedProgram } from '../process/SteppedProcess';

export interface ProcessAccount {
  readonly name: string;
  readonly uid: number;
  readonly gid: number;
  readonly supplementaryGids?: readonly number[];
}

export interface ProcessLaunch {
  readonly unit: string;
  readonly path: string;
  readonly argv: readonly string[];
  readonly account: ProcessAccount;
  readonly directory: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly confinement: UnitConfinement | null;
  readonly umask: number;
  readonly input?: string;
  readonly typedAt?: { exitCode(): number };
  readonly written: (chunks: readonly BackgroundChunk[], pid: number) => void;
  readonly refused: (reason: string, pid: number) => void;
  readonly ended: (end: ProcessEnd) => void;
}

export interface ProcessImage {
  readonly command: string;
  readonly exe: string;
  readonly comm: string;
}

export type LoadedProgram = SteppedProgram | { readonly failure: number; readonly reason: string };

export interface ProcessContext {
  readonly pid: number;
  readonly account: ProcessAccount;
  readonly confinement: UnitConfinement | null;
  cwd: string;
  umask: number;
  readonly environment: Readonly<Record<string, string>>;
  readonly input?: string;
}

export interface UnitProcessMachine {
  readonly processes: LinuxProcessManager;
  inside<T>(context: ProcessContext, run: () => T): { value: T; seconds: number };
  now(): number;
  after(delayMs: number, run: () => void): () => void;
  image(launch: ProcessLaunch): ProcessImage;
  load(launch: ProcessLaunch, pid: number): LoadedProgram;
  dispatch(request: ExternalRequest, context: ProcessContext): ExternalCommandResult | Promise<NetworkAnswer>;
  post(pid: number, signal: string): boolean;
  forget(pid: number): void;
  lateOutput(pid: number): readonly BackgroundChunk[];
}

interface RunningProcess {
  readonly stepped: SteppedProcess;
  readonly interprets: boolean;
}

const signalOf = (name: string): Signal => `SIG${name}` as Signal;

export class UnitProcesses {
  private readonly running = new Map<number, RunningProcess>();

  constructor(private readonly machine: UnitProcessMachine) {}

  spawn(launch: ProcessLaunch): { readonly pid: number; begin(refusedWith: number | null): void } {
    const { processes } = this.machine;
    const info = processes.spawn({
      ...this.machine.image(launch), user: launch.account.name, uid: launch.account.uid, gid: launch.account.gid,
      serviceName: launch.unit, cwd: launch.directory, environ: { ...launch.environment },
    });
    this.groupOf(launch.unit).add(info.pid);
    return { pid: info.pid, begin: (refusedWith) => this.begin(launch, info.pid, refusedWith) };
  }

  private readonly groups = new Map<string, Set<number>>();

  private groupOf(unit: string): Set<number> {
    const group = this.groups.get(unit) ?? new Set<number>();
    this.groups.set(unit, group);
    return group;
  }

  members(unit: string): readonly number[] {
    const { processes } = this.machine;
    const group = this.groupOf(unit);
    for (const info of processes.list()) if (group.has(info.ppid)) group.add(info.pid);
    for (const pid of group) if (processes.get(pid) === undefined) group.delete(pid);
    return [...group];
  }

  whenGone(pid: number, gone: (end: ProcessEnd) => void): void {
    this.machine.processes.whenGone(pid, (exitCode, signal) => gone(
      signal === undefined ? { exitCode } : { exitCode: 128 + SIGNAL_NUMBERS[signal], killedBy: signal.replace(/^SIG/, '') }));
  }

  interrupt(pid: number): void { this.running.get(pid)?.stepped.interrupt(); }

  accepts(pid: number, signal: Signal): boolean {
    const process = this.running.get(pid);
    if (process === undefined || !process.interprets || signal === 'SIGKILL') return false;
    const name = signal.replace(/^SIG/, '');
    if (!this.machine.post(pid, name)) return true;
    if (!process.stepped.handles(name)) process.stepped.interrupt();
    return true;
  }

  signalGroup(unit: string, signal: 'SIGTERM' | 'SIGKILL'): number {
    const members = this.members(unit);
    for (const pid of members) {
      this.machine.processes.kill(pid, signal);
      this.machine.processes.resume(pid);
    }
    return members.length;
  }

  private begin(launch: ProcessLaunch, pid: number, refusedWith: number | null): void {
    const { machine } = this;
    if (machine.processes.get(pid) === undefined) return;
    if (refusedWith !== null) {
      machine.processes.exit(pid, refusedWith);
      launch.ended({ exitCode: refusedWith });
      return;
    }
    const context: ProcessContext = { pid, account: launch.account, confinement: launch.confinement, cwd: launch.directory, umask: launch.umask, environment: launch.environment, input: launch.input };
    const loaded = machine.inside(context, () => machine.load(launch, pid)).value;
    if ('failure' in loaded) {
      launch.refused(loaded.reason, pid);
      machine.processes.exit(pid, loaded.failure);
      launch.ended({ exitCode: loaded.failure });
      return;
    }
    const stepped = new SteppedProcess(loaded, this.hostOf(launch, context, loaded.interpreter !== null));
    this.running.set(pid, { stepped, interprets: loaded.interpreter !== null });
    const forget = machine.processes.whenKilled(pid, (signal) => {
      if (!this.running.delete(pid)) return;
      stepped.abandon();
      machine.forget(pid);
      launch.ended({ exitCode: 128 + SIGNAL_NUMBERS[signal], killedBy: signal.replace(/^SIG/, '') });
    });
    this.release.set(pid, forget);
    stepped.start();
  }

  private readonly release = new Map<number, () => void>();

  private hostOf(launch: ProcessLaunch, context: ProcessContext, interprets: boolean): ProcessHost {
    const { machine } = this;
    const { pid } = context;
    return {
      inside: (run) => {
        const ran = machine.inside(context, run);
        const late = machine.lateOutput(pid);
        if (late.length > 0) launch.written(late, pid);
        return ran;
      },
      now: () => machine.now(),
      dispatch: (request) => this.dispatch(launch.unit, request, context),
      pause: (seconds, request, resume) => this.pause(pid, interprets ? request : null, launch, seconds, resume),
      written: (chunks) => launch.written(chunks, pid),
      ended: (end) => {
        this.members(launch.unit);
        const cpuMs = machine.processes.get(pid)?.cpuTime;
        this.release.get(pid)?.();
        this.release.delete(pid);
        this.running.delete(pid);
        machine.forget(pid);
        if (end.killedBy === undefined) machine.processes.exit(pid, end.exitCode);
        else machine.processes.kill(pid, signalOf(end.killedBy));
        launch.ended({ ...end, cpuMs });
      },
    };
  }

  private readonly onTheNetwork = new Map<string, Set<Promise<void>>>();

  networkAnswer(unit: string): Promise<void> | null {
    const awaited = this.onTheNetwork.get(unit);
    return awaited === undefined || awaited.size === 0 ? null : Promise.race(awaited);
  }

  private dispatch(unit: string, request: ExternalRequest, context: ProcessContext): ExternalCommandResult | Promise<NetworkAnswer> {
    const answer = this.machine.dispatch(request, context);
    if (!(answer instanceof Promise)) return answer;
    const awaited = this.onTheNetwork.get(unit) ?? new Set<Promise<void>>();
    this.onTheNetwork.set(unit, awaited);
    const settled = (): void => { awaited.delete(turn); };
    const turn: Promise<void> = answer.then(settled, settled);
    awaited.add(turn);
    return answer;
  }

  private pause(
    pid: number, request: ExternalRequest | null, launch: ProcessLaunch, seconds: number, resume: (killedChild?: number) => void,
  ): () => void {
    const { machine } = this;
    this.members(launch.unit);
    const child = request === null || request.background === true ? null : machine.processes.spawn({
      command: request.argv.join(' '), user: launch.account.name, uid: launch.account.uid, gid: launch.account.gid, ppid: pid,
    });
    const leave = (): void => {
      stopListening?.();
      cancelTimer();
      if (child !== null && machine.processes.get(child.pid) !== undefined) machine.processes.exit(child.pid, 0);
    };
    const stopListening = child === null ? null : machine.processes.whenKilled(child.pid, (signal) => {
      leave();
      resume(128 + SIGNAL_NUMBERS[signal]);
    });
    const cancelTimer = Number.isFinite(seconds) ? machine.after(seconds * 1000, () => {
      leave();
      resume();
    }) : () => undefined;
    return leave;
  }
}

