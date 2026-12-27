import type { ExecCommand } from './ExecCommand';
import type { ExecPhase, ServiceSettings } from './ServiceSettings';
import type { ProcessEnd } from '../process/SteppedProcess';
import { isSpawnFailure, journalledExitStatus } from './ExitStatus';
import type { NotifyAccess } from './NotifyAccess';
import { endsDaemonCleanly } from './RestartPolicy';

const SERVICE_RESULTS = [
  'success', 'exit-code', 'signal', 'core-dump', 'timeout', 'protocol', 'resources', 'exec-condition', 'start-limit-hit', 'oom-kill',
] as const;

export type ServiceResult = (typeof SERVICE_RESULTS)[number];

export function isServiceResult(text: string): text is ServiceResult {
  return (SERVICE_RESULTS as readonly string[]).includes(text);
}

export type RunState =
  | 'condition' | 'start-pre' | 'start' | 'start-post' | 'running' | 'exited' | 'reload'
  | 'stop' | 'stop-sigterm' | 'stop-sigkill' | 'stop-post' | 'dead' | 'failed';

export interface UnitProcess {
  readonly pid: number;
  begin(): void;
}

export interface ServiceRunHost {
  spawn(command: ExecCommand, key: string, main: boolean, exitVariables: Readonly<Record<string, string>>, ended: (end: ProcessEnd) => void): UnitProcess | string;
  signalGroup(signal: 'SIGTERM' | 'SIGKILL'): number;
  survivor(): number | null;
  whenGone(pid: number, gone: (end: ProcessEnd) => void): void;
  after(seconds: number, run: () => void): () => void;
  log(message: string, priority: 'info' | 'notice' | 'warning'): void;
  mainStarted(pid: number): void;
  mainEnded(end: ProcessEnd): void;
  entered(state: RunState): void;
  startSettled(done: boolean, result: ServiceResult): void;
  died(result: ServiceResult): void;
}

export interface ServiceRunOptions {
  readonly type: string;
  readonly remainAfterExit: boolean;
  readonly settings: ServiceSettings;
  readonly notifyAccess?: NotifyAccess;
}

const CONTROL_KEYS: Partial<Record<RunState, readonly [ExecPhase, string]>> = {
  condition: ['condition', 'ExecCondition'],
  'start-pre': ['startPre', 'ExecStartPre'],
  start: ['start', 'ExecStart'],
  'start-post': ['startPost', 'ExecStartPost'],
  reload: ['reload', 'ExecReload'],
  stop: ['stop', 'ExecStop'],
  'stop-post': ['stopPost', 'ExecStopPost'],
};

const DUMPING_SIGNALS = new Set(['QUIT', 'ILL', 'ABRT', 'FPE', 'SEGV', 'BUS', 'SYS', 'TRAP', 'XCPU', 'XFSZ']);
const PHASE_NOTIFICATIONS: ReadonlySet<string> = new Set(['READY=1', 'RELOADING=1', 'STOPPING=1']);
const SKIPPING_STATUS_LIMIT = 255;

export function describeEnd({ exitCode, killedBy }: ProcessEnd): string {
  if (killedBy === undefined) return `code=exited, status=${journalledExitStatus(exitCode)}`;
  return `code=${DUMPING_SIGNALS.has(killedBy) ? 'dumped' : 'killed'}, status=${exitCode - 128}/${killedBy}`;
}

export class ServiceRun {
  private state: RunState = 'dead';
  private result: ServiceResult = 'success';
  private main: UnitProcess | null = null;
  private control: UnitProcess | null = null;
  private lastMainEnd: ProcessEnd | null = null;
  private startPending = true;
  private disarm: () => void = () => undefined;

  constructor(private readonly options: ServiceRunOptions, private readonly host: ServiceRunHost) {}

  get isOver(): boolean {
    return this.state === 'dead' || this.state === 'failed';
  }

  outOfMemory(): void {
    if (this.result === 'success') this.result = 'oom-kill';
  }

  get startIsSettled(): boolean {
    return !this.startPending;
  }

  get subState(): RunState {
    return this.state;
  }

  get controlPid(): number | null {
    return this.control?.pid ?? null;
  }

  start(): void {
    this.runControl('condition', () => this.runControl('start-pre', () => this.enterStart()));
  }

  stop(): void {
    if (this.isOver) return;
    if (this.state === 'running' || this.state === 'exited' || this.state === 'reload') this.enterStop('success');
    else if (this.state === 'start' || this.state === 'start-post' || this.state === 'condition' || this.state === 'start-pre') this.enterSignal('stop-sigterm', 'success');
  }

  reload(): void {
    this.runControl('reload', () => this.enterRunning('success'));
  }

  private commandsOf(state: RunState): readonly ExecCommand[] {
    const key = CONTROL_KEYS[state];
    return key === undefined ? [] : this.options.settings.commands[key[0]];
  }

  private enter(state: RunState): void {
    this.state = state;
    this.host.entered(state);
  }

  private arm(seconds: number, expired: () => void): void {
    this.disarm();
    this.disarm = Number.isFinite(seconds) ? this.host.after(seconds, expired) : () => undefined;
  }

  private startTimedOut = (): void => {
    this.host.log(`${this.state} operation timed out. Terminating.`, 'warning');
    this.enterSignal('stop-sigterm', 'timeout');
  };

  private runControl(state: RunState, next: () => void): void {
    const commands = this.commandsOf(state);
    if (commands.length === 0) {
      next();
      return;
    }
    this.enter(state);
    const isStop = state === 'stop' || state === 'stop-post';
    const { startTimeoutSeconds, stopTimeoutSeconds } = this.options.settings;
    this.arm(isStop ? stopTimeoutSeconds : startTimeoutSeconds, state === 'stop-post' ? () => this.enterDead('timeout')
      : state === 'stop' ? () => this.stopTimedOut() : this.startTimedOut);
    const runAt = (index: number): void => {
      const command = commands[index];
      const spawned = this.host.spawn(command, CONTROL_KEYS[state]?.[1] ?? '', false, isStop ? this.exitVariables() : {}, (end) => {
        this.control = null;
        if (this.state !== state) {
          this.groupMayBeGone();
          return;
        }
        const outcome = this.controlOutcome(state, command, end);
        if (outcome === 'success' && index + 1 < commands.length) {
          runAt(index + 1);
          return;
        }
        this.disarm();
        if (state === 'reload') {
          next();
          return;
        }
        if (this.result === 'success') this.result = outcome;
        if (state === 'stop' || state === 'stop-post' || outcome === 'success') next();
        else this.enterSignal('stop-sigterm', outcome);
      });
      if (typeof spawned === 'string') {
        this.host.log(`Failed to run '${state === 'condition' ? 'exec-condition' : state}' task: ${spawned}`, 'warning');
        this.disarm();
        if (state === 'condition' || state === 'start-pre' || state === 'stop-post') this.enterDead('resources');
        else if (state === 'start-post') this.enterStop('resources');
        else if (state === 'reload') next();
        else this.enterSignal('stop-sigterm', 'resources');
        return;
      }
      this.control = spawned;
      spawned.begin();
    };
    runAt(0);
  }

  private stopTimedOut(): void {
    this.host.log('Stopping timed out. Terminating.', 'warning');
    this.enterSignal('stop-sigterm', 'timeout');
  }

  private controlOutcome(state: RunState, command: ExecCommand, end: ProcessEnd): ServiceResult {
    const outcome = command.ignoreFailure ? 'success' : this.resultOf(end, false);
    if (state === 'condition' && outcome === 'exit-code' && end.exitCode < SKIPPING_STATUS_LIMIT) return 'exec-condition';
    if (outcome !== 'success') this.host.log(`${state === 'condition' ? 'Condition check process' : 'Control process'} exited, ${describeEnd(end)}`, end.killedBy === undefined ? 'notice' : 'warning');
    return outcome;
  }

  private resultOf(end: ProcessEnd, daemon: boolean): ServiceResult {
    const { codes, signals } = this.options.settings.successStatus;
    if (end.killedBy === undefined) return end.exitCode === 0 || codes.has(end.exitCode) ? 'success' : 'exit-code';
    return (daemon && endsDaemonCleanly(end.killedBy)) || signals.has(end.killedBy) ? 'success' : DUMPING_SIGNALS.has(end.killedBy) ? 'core-dump' : 'signal';
  }

  private enterStart(): void {
    if (this.options.type === 'forking') {
      this.runControl('start', () => this.adoptDaemon());
      return;
    }
    const commands = this.commandsOf('start');
    if (this.options.type === 'oneshot') {
      this.enter('start');
      this.arm(this.options.settings.startTimeoutSeconds, this.startTimedOut);
      if (commands.length === 0) this.enterStartPost();
      else this.runOneshot(commands, 0);
      return;
    }
    const command = commands[0];
    const main = this.launchMain(command);
    if (main === null) return;
    if (this.options.type === 'exec') {
      this.enterExecuted(main);
      return;
    }
    if (this.options.type === 'notify') {
      this.enter('start');
      this.arm(this.options.settings.startTimeoutSeconds, this.startTimedOut);
      main.begin();
      return;
    }
    if (this.commandsOf('start-post').length === 0) {
      this.enterRunning('success');
      main.begin();
      return;
    }
    this.state = 'start-post';
    main.begin();
    if (this.state === 'start-post') this.enterStartPost();
  }

  private enterExecuted(main: UnitProcess): void {
    this.enter('start');
    main.begin();
    if (this.state !== 'start') return;
    const end = this.lastMainEnd;
    if (this.main === null && end !== null && end.killedBy === undefined && isSpawnFailure(end.exitCode)) this.enterSignal('stop-sigterm', this.result);
    else this.enterStartPost();
  }

  private startFailed(reason: string): null {
    this.host.log(`Failed to run 'start' task: ${reason}`, 'warning');
    this.enterSignal('stop-sigterm', 'resources');
    return null;
  }

  private launchMain(command: ExecCommand): UnitProcess | null {
    const main = this.host.spawn(command, 'ExecStart', true, {}, (end) => {
      if (this.main === null || this.main === main) this.mainEnded(command, end);
    });
    if (typeof main === 'string') return this.startFailed(main);
    this.main = main;
    this.host.mainStarted(main.pid);
    return main;
  }

  private runOneshot(commands: readonly ExecCommand[], index: number): void {
    const command = commands[index];
    const main = this.host.spawn(command, 'ExecStart', true, {}, (end) => {
      this.noteMainEnd(command, end);
      if (this.state !== 'start') {
        this.groupMayBeGone();
        return;
      }
      if (this.result === 'success' && index + 1 < commands.length) this.runOneshot(commands, index + 1);
      else if (this.result === 'success') this.enterStartPost();
      else this.enterSignal('stop-sigterm', this.result);
    });
    if (typeof main === 'string') {
      this.startFailed(main);
      return;
    }
    this.main = main;
    this.host.mainStarted(main.pid);
    main.begin();
  }

  private noteMainEnd(command: ExecCommand | null, end: ProcessEnd): void {
    this.main = null;
    this.lastMainEnd = end;
    this.host.mainEnded(end);
    const outcome = command?.ignoreFailure === true ? 'success' : this.resultOf(end, this.options.type !== 'oneshot');
    if (outcome !== 'success') this.host.log(`Main process exited, ${describeEnd(end)}`, end.killedBy === undefined ? 'notice' : 'warning');
    if (this.result === 'success') this.result = outcome;
  }

  private mainEnded(command: ExecCommand | null, end: ProcessEnd): void {
    this.noteMainEnd(command, end);
    if (this.state === 'running') this.enterRunning(this.result);
    else if (this.state === 'start' && this.options.type === 'notify') this.endedBeforeBeingReady();
    else if ((this.state === 'start-post' || this.state === 'reload') && this.control === null) this.enterStop(this.result);
    else this.groupMayBeGone();
  }

  private endedBeforeBeingReady(): void {
    if (this.result !== 'success') this.enterSignal('stop-sigterm', this.result);
    else if (!this.options.remainAfterExit || this.options.notifyAccess === 'main') this.enterSignal('stop-sigterm', 'protocol');
  }

  notify(tags: readonly string[]): void {
    const phase = tags.filter((tag) => PHASE_NOTIFICATIONS.has(tag)).at(-1);
    if (phase === 'READY=1' && this.options.type === 'notify' && this.state === 'start') this.enterStartPost();
    else if (phase === 'READY=1' && this.state === 'reload' && this.control === null) this.enterRunning('success');
    else if (phase === 'RELOADING=1' && this.state === 'running') {
      this.enter('reload');
      this.arm(this.options.settings.startTimeoutSeconds, () => {
        this.host.log('Reload operation timed out. Killing reload process.', 'warning');
        this.enterRunning('success');
      });
    } else if (phase === 'STOPPING=1' && this.state === 'running') this.stoppingByItself();
  }

  get acceptsMainPid(): boolean {
    return ['start', 'start-post', 'running', 'reload'].includes(this.state);
  }

  private stoppingByItself(): void {
    this.enter('stop-sigterm');
    this.arm(this.options.settings.stopTimeoutSeconds, () => {
      this.host.log("State 'stop-sigterm' timed out. Killing.", 'warning');
      this.enterSignal('stop-sigkill', 'timeout');
    });
  }

  followMain(pid: number): void {
    if (this.main?.pid === pid) return;
    const main = { pid, begin: () => undefined };
    this.main = main;
    this.host.mainStarted(pid);
    this.host.whenGone(pid, (end) => { if (this.main === main) this.mainEnded(null, end); });
  }

  private groupMayBeGone(): void {
    if ((this.state === 'stop-sigterm' || this.state === 'stop-sigkill') && this.main === null && this.control === null) this.enterStopPost();
  }

  private enterStartPost(): void {
    this.disarm();
    this.runControl('start-post', () => this.enterRunning('success'));
  }

  private adoptDaemon(): void {
    const pid = this.host.survivor();
    if (pid !== null) {
      this.main = { pid, begin: () => undefined };
      this.host.mainStarted(pid);
      this.host.whenGone(pid, (end) => this.mainEnded(null, end));
    }
    this.enterStartPost();
  }

  private settleStart(done: boolean): void {
    if (!this.startPending) return;
    this.startPending = false;
    this.host.startSettled(done, this.result);
  }

  private enterRunning(outcome: ServiceResult): void {
    this.disarm();
    if (this.result === 'success') this.result = outcome;
    if (this.result !== 'success') {
      this.enterSignal('stop-sigterm', this.result);
    } else if (this.main !== null) {
      this.enter('running');
      this.settleStart(true);
    } else if (this.options.remainAfterExit) {
      this.enter('exited');
      this.settleStart(true);
    } else {
      this.enterStop('success');
    }
  }

  private enterStop(outcome: ServiceResult): void {
    if (this.result === 'success') this.result = outcome;
    this.runControl('stop', () => this.enterSignal('stop-sigterm', 'success'));
  }

  private enterSignal(state: 'stop-sigterm' | 'stop-sigkill', outcome: ServiceResult): void {
    if (this.result === 'success') this.result = outcome;
    this.state = state;
    const signalled = this.host.signalGroup(state === 'stop-sigterm' ? 'SIGTERM' : 'SIGKILL');
    if (this.state !== state) return;
    if (signalled === 0 || (this.main === null && this.control === null)) {
      this.enterStopPost();
      return;
    }
    this.host.entered(state);
    this.arm(this.options.settings.stopTimeoutSeconds, () => {
      if (state === 'stop-sigterm') {
        this.host.log("State 'stop-sigterm' timed out. Killing.", 'warning');
        this.enterSignal('stop-sigkill', 'timeout');
      } else this.enterStopPost();
    });
  }

  private enterStopPost(): void {
    this.disarm();
    this.runControl('stop-post', () => {
      this.host.signalGroup('SIGKILL');
      this.enterDead('success');
    });
  }

  private enterDead(outcome: ServiceResult): void {
    this.disarm();
    if (this.result === 'success') this.result = outcome;
    const failed = this.result !== 'success' && this.result !== 'exec-condition';
    if (this.result === 'success') this.host.log('Deactivated successfully.', 'info');
    else if (this.result === 'exec-condition') this.host.log(`Skipped due to '${this.result}'.`, 'info');
    else this.host.log(`Failed with result '${this.result}'.`, 'warning');
    this.enter(failed ? 'failed' : 'dead');
    this.settleStart(!failed);
    this.host.died(this.result);
  }

  private exitVariables(): Record<string, string> {
    const end = this.lastMainEnd;
    return {
      SERVICE_RESULT: this.result,
      ...(end === null ? {} : {
        EXIT_CODE: end.killedBy === undefined ? 'exited' : DUMPING_SIGNALS.has(end.killedBy) ? 'dumped' : 'killed',
        EXIT_STATUS: end.killedBy ?? String(end.exitCode),
      }),
    };
  }
}
