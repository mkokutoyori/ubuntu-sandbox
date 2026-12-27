import type { ProcessEnd } from '../process/SteppedProcess';
import type { OperationResult } from '../LinuxServiceManager';
import type { FinishedCommand, LinuxService } from '../service/LinuxService';
import type { ServiceState } from '../../os/OSService';
import { DEFAULT_RESTART_SEC, restartsAfter, startLimitReached, startLimitResult } from './RestartPolicy';
import { parseBoolean } from './ConfigFiles';
import { ServiceRun, type RunState, type ServiceResult } from './ServiceRun';
import type { ServiceSettings } from './ServiceSettings';
import type { UnitIdentity, UnitPrograms } from './UnitPrograms';
import { NOTIFY_SOCKET, notifyAccessOf, refusalOfNotification, type NotifySender } from './NotifyAccess';
import { confinementOf, directoryEnvironmentOf, ownedDirectoriesOf } from './UnitConfinement';
import { sandboxOf } from './UnitSandbox';
import { fullUnitName } from './DependencyGraph';
import { whenReady, type Eventual } from '@/events/Eventual';

export interface ServiceLedger {
  now(): number;
  enter(unit: LinuxService, state: ServiceState): void;
  settled(unit: LinuxService, done: boolean, result: ServiceResult): void;
  over(unit: LinuxService, result: ServiceResult, stopped: boolean): void;
  journal(unit: LinuxService, message: string, priority: 'info' | 'notice' | 'warning'): void;
  startAgain(unit: LinuxService): void;
  gone(unit: LinuxService): void;
}

export interface UnitTimers {
  wakeIn(delayMs: number, wake: () => void): () => void;
  after(seconds: number, run: () => void): () => void;
  passUntil(settled: () => boolean, patient: boolean): void;
}

interface LiveService {
  readonly run: ServiceRun;
  readonly settings: ServiceSettings;
  readonly identity: UnitIdentity;
  stopRequested: boolean;
}

const STATE_OF: Record<RunState, ServiceState> = {
  condition: 'activating', 'start-pre': 'activating', start: 'activating', 'start-post': 'activating',
  running: 'active', exited: 'active', reload: 'active',
  stop: 'deactivating', 'stop-sigterm': 'deactivating', 'stop-sigkill': 'deactivating', 'stop-post': 'deactivating',
  dead: 'inactive', failed: 'failed',
};

const PRINTED_KEYS: readonly string[] = ['ExecCondition', 'ExecStartPre', 'ExecStart', 'ExecStartPost', 'ExecReload', 'ExecStop', 'ExecStopPost'];

const exitOf = (end: ProcessEnd): { code?: number; signal?: string } => (
  end.killedBy === undefined ? { code: end.exitCode } : { signal: `SIG${end.killedBy}` });

function identityOf(unit: LinuxService): UnitIdentity {
  const id = fullUnitName(unit.name);
  const sandbox = sandboxOf(unit);
  return {
    id, user: unit.user, group: unit.group, ownsAccount: unit.ownsAccount === true, umask: sandbox.umask,
    supplementaryGroups: sandbox.words('SupplementaryGroups'),
    confinement: confinementOf(unit, id), directories: ownedDirectoriesOf(unit), directoryVariables: directoryEnvironmentOf(unit),
  };
}

export class ServiceRuns {
  private readonly live = new Map<string, LiveService>();
  private readonly restarts = new Map<string, { cancel(): void; count: number }>();

  constructor(
    private readonly programs: UnitPrograms,
    private readonly timers: UnitTimers,
    private readonly ledger: ServiceLedger,
  ) {}

  has(name: string): boolean {
    return this.live.has(name) || this.awaitsRestart(name);
  }

  startCommandLine(unit: LinuxService): string | null {
    const settings = unit.settings;
    const main = settings?.commands.start?.[0];
    return settings === undefined || main === undefined ? null : this.programs.argumentsOf(identityOf(unit), settings, main).join(' ');
  }

  awaitsRestart(name: string): boolean {
    return this.waiting.has(name);
  }

  private readonly waiting = new Set<string>();

  createDirectories(unit: LinuxService): void {
    this.programs.createDirectories(identityOf(unit));
  }

  start(unit: LinuxService, patient = false): Eventual<OperationResult & { result?: ServiceResult }> {
    unit.nRestarts = this.restarts.get(unit.name)?.count ?? 0;
    unit.startRateLimited = startLimitReached(unit, this.ledger.now());
    if (unit.startRateLimited) {
      this.ledger.journal(unit, 'Start request repeated too quickly.', 'warning');
      const result = startLimitResult(unit);
      this.ledger.journal(unit, `Failed with result '${result}'.`, 'warning');
      this.ledger.enter(unit, 'failed');
      this.ledger.settled(unit, false, result);
      return { ok: false, result };
    }
    const settings = unit.settings;
    if (settings === undefined) return { ok: false };
    unit.failedReason = undefined;
    unit.statusText = undefined;
    unit.finishedCommands = [];
    unit.lastExit = undefined;
    unit.mainStartUsec = undefined;
    unit.mainExitUsec = undefined;
    unit.consumedCpuMs = undefined;
    let result: ServiceResult = 'success';
    let startFailed = false;
    const identity = identityOf(unit);
    const access = notifyAccessOf(unit.type, settings.directives);
    const notifies: Record<string, string> = access === 'none' ? {} : { NOTIFY_SOCKET };
    this.programs.createDirectories(identity);
    const service: LiveService = {
      settings, identity, stopRequested: false,
      run: new ServiceRun({ type: unit.type, remainAfterExit: unit.remainAfterExit, settings, notifyAccess: access }, {
        spawn: (command, key, main, variables, ended) => {
          const startUsec = this.nowUsec();
          const process = this.programs.spawn(
            identity, settings, command, main ? null : unit.mainPid ?? null, { ...(main || access === 'exec' || access === 'all' ? notifies : {}), ...variables }, (end) => {
              if (typeof process !== 'string') this.commandFinished(unit, { key, argv: command.argv.join(' '), pid: process.pid, startUsec, exitUsec: this.nowUsec(), ...exitOf(end) });
              if (!main) unit.controlPid = undefined;
              ended(end);
            });
          if (!main && typeof process !== 'string') unit.controlPid = process.pid;
          return process;
        },
        signalGroup: (signal) => this.programs.signalGroup(unit.name, signal),
        survivor: () => this.programs.survivor(unit.name),
        whenGone: (pid, gone) => this.programs.whenGone(pid, gone),
        after: (seconds, run) => this.timers.after(seconds, run),
        log: (message, priority) => this.ledger.journal(unit, message, priority),
        mainStarted: (pid) => {
          unit.mainPid = pid;
          unit.mainStartUsec = this.nowUsec();
        },
        mainEnded: (end) => this.mainEnded(unit, end),
        entered: (state) => {
          unit.runState = state;
          this.ledger.enter(unit, STATE_OF[state]);
        },
        startSettled: (done, outcome) => {
          result = outcome;
          startFailed = !done;
          this.ledger.settled(unit, done, outcome);
        },
        died: (outcome) => this.died(unit, service, outcome),
      }),
    };
    this.live.set(unit.name, service);
    service.run.start();
    return whenReady(this.awaiting(unit.name, () => service.run.startIsSettled, patient), () => (startFailed ? { ok: false, result } : { ok: true }));
  }

  private awaiting(name: string, settled: () => boolean, patient: boolean): Eventual<void> {
    this.timers.passUntil(settled, patient);
    const answer = patient && !settled() ? this.programs.networkAnswer(name) : null;
    return answer === null ? undefined : answer.then(() => this.awaiting(name, settled, patient));
  }

  stop(unit: LinuxService, patient = false): Eventual<void> {
    const restart = this.restarts.get(unit.name);
    if (this.waiting.delete(unit.name)) restart?.cancel();
    this.restarts.delete(unit.name);
    const service = this.live.get(unit.name);
    if (service === undefined) return undefined;
    service.stopRequested = true;
    service.run.stop();
    return this.awaiting(unit.name, () => service.run.isOver, patient);
  }

  untilOver(name: string, patient: boolean): Eventual<void> {
    return this.awaiting(name, () => !this.has(name), patient);
  }

  reload(unit: LinuxService, patient = false): Eventual<void> {
    const service = this.live.get(unit.name);
    if (service === undefined) return undefined;
    service.run.reload();
    return this.awaiting(unit.name, () => service.run.subState !== 'reload', patient);
  }

  notified(unit: LinuxService, { pid, uid }: NotifySender, tags: readonly string[]): void {
    const service = this.live.get(unit.name);
    if (service === undefined) return;
    const { run, settings } = service;
    const refusal = refusalOfNotification(notifyAccessOf(unit.type, settings.directives), pid, unit.mainPid ?? null, run.controlPid);
    if (refusal !== null) {
      this.ledger.journal(unit, refusal, 'warning');
      return;
    }
    this.followAnnouncedMain(unit, run, tags.find((tag) => tag.startsWith('MAINPID='))?.slice('MAINPID='.length), uid);
    run.notify(tags);
    const status = tags.find((tag) => tag.startsWith('STATUS='))?.slice('STATUS='.length);
    if (status !== undefined) unit.statusText = status;
  }

  private followAnnouncedMain(unit: LinuxService, run: ServiceRun, announced: string | undefined, uid: number): void {
    if (announced === undefined || !run.acceptsMainPid) return;
    const pid = /^[1-9]\d*$/.test(announced) ? Number(announced) : null;
    if (pid === null) this.ledger.journal(unit, `Failed to parse MAINPID= field in notification message, ignoring: ${announced}`, 'warning');
    else if (uid === 0 || this.members(unit.name).includes(pid)) run.followMain(pid);
  }

  resetFailed(name: string): void {
    const restart = this.restarts.get(name);
    if (restart !== undefined) restart.count = 0;
  }

  forget(name: string): void {
    if (this.waiting.delete(name)) this.restarts.get(name)?.cancel();
    this.restarts.delete(name);
    if (this.live.delete(name)) this.programs.signalGroup(name, 'SIGKILL');
  }

  outOfMemory(name: string): void {
    this.live.get(name)?.run.outOfMemory();
  }

  members(name: string): readonly number[] {
    return this.programs.members(name);
  }

  private nowUsec(): number {
    return Math.floor(this.ledger.now() * 1000);
  }

  private commandFinished(unit: LinuxService, finished: FinishedCommand): void {
    unit.finishedCommands = [...(unit.finishedCommands ?? []), finished].sort((a, b) => PRINTED_KEYS.indexOf(a.key) - PRINTED_KEYS.indexOf(b.key));
  }

  private mainEnded(unit: LinuxService, end: ProcessEnd): void {
    unit.lastExit = { pid: unit.mainPid, ...exitOf(end) };
    unit.mainExitUsec = this.nowUsec();
    unit.consumedCpuMs = (unit.consumedCpuMs ?? 0) + (end.cpuMs ?? 0);
    unit.mainPid = undefined;
  }

  private died(unit: LinuxService, service: LiveService, result: ServiceResult): void {
    this.live.delete(unit.name);
    if (service.settings.pidFile !== null) this.programs.removeFile(service.settings.pidFile);
    const restarts = !service.stopRequested && restartsAfter(unit, result);
    const preserve = service.settings.directives.RuntimeDirectoryPreserve?.at(-1) ?? 'no';
    this.programs.releaseDirectories(service.identity, preserve === 'restart' ? restarts : parseBoolean(preserve) === true);
    this.ledger.over(unit, result, service.stopRequested);
    if (restarts) this.scheduleRestart(unit);
    else {
      this.restarts.delete(unit.name);
      this.ledger.gone(unit);
    }
  }

  private scheduleRestart(unit: LinuxService): void {
    const count = (this.restarts.get(unit.name)?.count ?? 0) + 1;
    unit.autoRestartPending = true;
    this.ledger.enter(unit, 'activating');
    this.waiting.add(unit.name);
    const cancel = this.timers.after(unit.restartSec ?? DEFAULT_RESTART_SEC, () => {
      this.waiting.delete(unit.name);
      unit.autoRestartPending = false;
      this.ledger.journal(unit, `Scheduled restart job, restart counter is at ${count}.`, 'info');
      this.ledger.startAgain(unit);
    });
    this.restarts.set(unit.name, { cancel, count });
  }
}
