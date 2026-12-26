import { whenReady, type Eventual } from '@/events/Eventual';
import { strerror } from '@/network/core/Errno';
import type { LongOption } from '../Getopt';
import type { LinuxCommand } from '../LinuxCommand';
import { MANAGE_UNITS } from '../../polkit/PolkitPolicies';
import type { LinuxService } from '../../service/LinuxService';
import { polkitRefusal } from '../../systemd/BusError';
import { nextElapseOf, parseCalendar } from '../../systemd/CalendarSpec';
import { EXIT_EXCEPTION } from '../../systemd/ExitStatus';
import type { SystemdPalette } from '../../systemd/SystemdColors';
import { formatTimespan, systemdClock, USEC_PER_MSEC } from '../../systemd/SystemdTime';
import {
  commandSetting, environmentSetting, privateSetting, transientSetting, transientUnitText, unitSetting,
  type TransientAssignment, type TransientSetting, type TransientType,
} from '../../systemd/TransientUnit';
import { unitNameIsValid, unitNameMangle } from '../../systemd/UnitName';
import { userBusFailure } from '../../systemd/UserBus';
import { answersItself, readOptions, systemdToolCommand, ToolFailure, type SystemdToolDescription, type SystemdToolRun } from './SystemdTool';

const PROGRAM = 'systemd-run';
const NICE_LOWEST = -20;
const NICE_BEYOND = 20;

const flag = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: false });
const valued = (name: string, letter = ''): LongOption => ({ name, letter, takesArgument: true });

const LONG_OPTIONS: readonly LongOption[] = [
  flag('help', 'h'), flag('version'), flag('user'), flag('system'), flag('scope'), valued('unit', 'u'), valued('description'), valued('slice'), flag('slice-inherit'),
  flag('remain-after-exit', 'r'), flag('send-sighup'), valued('host', 'H'), valued('machine', 'M'), valued('service-type'), flag('wait'), valued('uid'), valued('gid'),
  valued('nice'), valued('setenv', 'E'), valued('property', 'p'), flag('tty', 't'), flag('pty', 't'), flag('pipe', 'P'), flag('quiet', 'q'), valued('on-active'),
  valued('on-boot'), valued('on-startup'), valued('on-unit-active'), valued('on-unit-inactive'), valued('on-calendar'), flag('on-timezone-change'), flag('on-clock-change'),
  valued('timer-property'), valued('path-property'), valued('socket-property'), flag('no-block'), flag('no-ask-password'), flag('collect', 'G'), valued('working-directory'),
  flag('same-dir', 'd'), flag('shell', 'S'),
];

const TIMER_SETTINGS: Readonly<Record<string, string>> = {
  'on-active': 'OnActiveSec', 'on-boot': 'OnBootSec', 'on-startup': 'OnStartupSec', 'on-unit-active': 'OnUnitActiveSec', 'on-unit-inactive': 'OnUnitInactiveSec',
  'on-calendar': 'OnCalendar', 'on-timezone-change': 'OnTimezoneChange', 'on-clock-change': 'OnClockChange',
};
const ELAPSING_PROPERTY = /^(OnActiveSec|OnBootSec|OnStartupSec|OnUnitActiveSec|OnUnitInactiveSec|OnCalendar)=/;

const helpText = ({ highlight, normal }: SystemdPalette): string => `${PROGRAM} [OPTIONS...] COMMAND [ARGUMENTS...]

${highlight}Run the specified command in a transient scope or service.${normal}

  -h --help                       Show this help
     --version                    Show package version
     --no-ask-password            Do not prompt for password
     --user                       Run as user unit
  -H --host=[USER@]HOST           Operate on remote host
  -M --machine=CONTAINER          Operate on local container
     --scope                      Run this as scope rather than service
  -u --unit=UNIT                  Run under the specified unit name
  -p --property=NAME=VALUE        Set service or scope unit property
     --description=TEXT           Description for unit
     --slice=SLICE                Run in the specified slice
     --slice-inherit              Inherit the slice
     --no-block                   Do not wait until operation finished
  -r --remain-after-exit          Leave service around until explicitly stopped
     --wait                       Wait until service stopped again
     --send-sighup                Send SIGHUP when terminating
     --service-type=TYPE          Service type
     --uid=USER                   Run as system user
     --gid=GROUP                  Run as system group
     --nice=NICE                  Nice level
     --working-directory=PATH     Set working directory
  -d --same-dir                   Inherit working directory from caller
  -E --setenv=NAME=VALUE          Set environment
  -t --pty                        Run service on pseudo TTY as STDIN/STDOUT/
                                  STDERR
  -P --pipe                       Pass STDIN/STDOUT/STDERR directly to service
  -q --quiet                      Suppress information messages during runtime
  -G --collect                    Unload unit after it ran, even when failed
  -S --shell                      Invoke a $SHELL interactively

Path options:
     --path-property=NAME=VALUE   Set path unit property

Socket options:
     --socket-property=NAME=VALUE Set socket unit property

Timer options:
     --on-active=SECONDS          Run after SECONDS delay
     --on-boot=SECONDS            Run SECONDS after machine was booted up
     --on-startup=SECONDS         Run SECONDS after systemd activation
     --on-unit-active=SECONDS     Run SECONDS after the last activation
     --on-unit-inactive=SECONDS   Run SECONDS after the last deactivation
     --on-calendar=SPEC           Realtime timer
     --on-timezone-change         Run when the timezone changes
     --on-clock-change            Run when the realtime clock jumps
     --timer-property=NAME=VALUE  Set timer unit property

See the systemd-run(1) man page for details.
`;

type Stdio = 'none' | 'pty' | 'direct' | 'auto';

interface RunRequest {
  readonly flags: ReadonlySet<string>;
  readonly values: ReadonlyMap<string, string>;
  readonly environment: readonly string[];
  readonly properties: readonly string[];
  readonly timerProperties: readonly string[];
  readonly pathProperties: readonly string[];
  readonly socketProperties: readonly string[];
  readonly hasTimer: boolean;
  readonly nice: number | null;
  readonly stdio: Stdio;
  readonly workingDirectory: string | null;
  readonly command: readonly string[];
}

function niceLevel(text: string): number {
  const level = /^[+-]?\d+$/.test(text) ? Number(text) : null;
  if (level === null || level < NICE_LOWEST || level >= NICE_BEYOND) throw new ToolFailure(`Failed to parse nice value: ${text}`);
  return level;
}

const orNullAtRoot = (path: string): string | null => (path === '/' ? null : path);

function readRequest(run: SystemdToolRun, args: readonly string[]): RunRequest | null {
  const { executor } = run.ctx;
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const lists = { environment: [] as string[], properties: [] as string[], timerProperties: [] as string[], pathProperties: [] as string[], socketProperties: [] as string[] };
  let hasTimer = false;
  let nice: number | null = null;
  let stdio: Stdio = 'none';
  let workingDirectory: string | null = null;
  let command: readonly string[] = [];
  const invocation = readOptions(PROGRAM, args, '+hrH:M:E:p:tPqGdSu:', LONG_OPTIONS, ({ letter, long, argument = '' }) => {
    const name = long ?? LONG_OPTIONS.find((option) => option.letter === letter)?.name ?? '';
    const timerSetting = TIMER_SETTINGS[name];
    if (timerSetting !== undefined) {
      if (name === 'on-calendar') checkCalendar(run, argument);
      lists.timerProperties.push(`${timerSetting}=${name.endsWith('-change') ? 'yes' : argument}`);
      hasTimer = true;
    } else if (name === 'setenv') lists.environment.push(argument);
    else if (name === 'property') lists.properties.push(argument);
    else if (name === 'path-property') lists.pathProperties.push(argument);
    else if (name === 'socket-property') lists.socketProperties.push(argument);
    else if (name === 'timer-property') {
      lists.timerProperties.push(argument);
      hasTimer ||= ELAPSING_PROPERTY.test(argument);
    } else if (name === 'nice') nice = niceLevel(argument);
    else if (name === 'pty' || name === 'tty') stdio = stdio === 'direct' || stdio === 'auto' ? 'auto' : 'pty';
    else if (name === 'pipe') stdio = stdio === 'pty' || stdio === 'auto' ? 'auto' : 'direct';
    else if (name === 'working-directory') workingDirectory = argument === '' ? null : orNullAtRoot(executor.vfs.normalizePath(argument, executor.getCwd()));
    else if (name === 'same-dir') workingDirectory = orNullAtRoot(executor.getCwd());
    else if (name === 'system') flags.delete('user');
    else if (LONG_OPTIONS.some((option) => option.name === name && option.takesArgument)) values.set(name, argument);
    else flags.add(name);
  }, (_, index) => {
    command = args.slice(index);
    return false;
  });
  if (answersItself(run, systemdRun, invocation)) return null;
  const triggers = Number(lists.pathProperties.length > 0) + Number(lists.socketProperties.length > 0) + Number(hasTimer);
  if (triggers > 1) throw new ToolFailure('Only single trigger (path, socket, timer) unit can be created.');
  if (flags.has('shell')) {
    if (command.length > 0) throw new ToolFailure('If --shell is used, no command line is expected.');
    if (!flags.has('scope')) {
      if (stdio === 'none') stdio = 'auto';
      workingDirectory ??= executor.getCwd();
      if (!values.has('service-type')) values.set('service-type', 'exec');
      flags.add('wait');
    }
    flags.add('collect');
    command = [executor.commandEnvironment().SHELL || '/bin/sh'];
  }
  if ((stdio as Stdio) === 'auto') stdio = run.ctx.outputPiped !== true && run.input === undefined && executor.terminalName() !== null ? 'pty' : 'direct';
  if (command.length === 0 && (!values.has('unit') || triggers === 0)) throw new ToolFailure('Command line to execute required.');
  const request: RunRequest = { flags, values, ...lists, hasTimer, nice, stdio, workingDirectory, command };
  checkCombination(request, triggers > 0);
  return request;
}

function checkCalendar({ ctx: { executor }, complain }: SystemdToolRun, expression: string): void {
  if (parseCalendar(expression, systemdClock(executor.localZone())) === null) throw new ToolFailure('Failed to parse calendar event specification: Invalid argument');
  if (nextElapseOf(expression, executor.simulatedDate(), executor.localZone()) === null) complain('Specified calendar expression is in the past, proceeding anyway.');
}

function checkCombination({ flags, values, stdio, timerProperties, hasTimer }: RunRequest, triggered: boolean): void {
  const remote = values.has('host');
  const scope = flags.has('scope');
  const refusals: ReadonlyArray<readonly [boolean, string]> = [
    [flags.has('user') && remote, 'Execution in user context is not supported on remote systems.'],
    [scope && remote, 'Scope execution is not supported on remote systems.'],
    [scope && (flags.has('remain-after-exit') || values.has('service-type')), '--remain-after-exit and --service-type= are not supported in --scope mode.'],
    [stdio !== 'none' && (triggered || scope), '--pty/--pipe is not compatible in timer or --scope mode.'],
    [stdio !== 'none' && remote, '--pty/--pipe is only supported when connecting to the local system or containers.'],
    [stdio !== 'none' && flags.has('no-block'), '--pty/--pipe is not compatible with --no-block.'],
    [scope && triggered, 'Path, socket or timer options are not supported in --scope mode.'],
    [timerProperties.length > 0 && !hasTimer, '--timer-property= has no effect without any other timer options.'],
    [flags.has('wait') && flags.has('no-block'), '--wait may not be combined with --no-block.'],
    [flags.has('wait') && triggered, '--wait may not be combined with path, socket or timer operations.'],
    [flags.has('wait') && scope, '--wait may not be combined with --scope.'],
  ];
  const refusal = refusals.find(([refused]) => refused);
  if (refusal !== undefined) throw new ToolFailure(refusal[1]);
}

class TransientRun {
  private readonly information: (text: string) => void;
  private readonly description: string;
  private readonly command: readonly string[];

  constructor(private readonly run: SystemdToolRun, private readonly request: RunRequest) {
    this.information = request.flags.has('quiet') ? () => undefined : (text) => run.complain(text);
    this.command = this.locatedCommand();
    const joined = this.command.join(' ');
    this.description = request.values.get('description') ?? (joined === '' ? request.values.get('unit') ?? '' : joined);
  }

  private get executor() {
    return this.run.ctx.executor;
  }

  private locatedCommand(): readonly string[] {
    const { command, properties, values } = this.request;
    if (command.length === 0 || values.has('host') || values.has('machine') || properties.some((each) => /^Root(Directory|Image)=/.test(each))) return command;
    const located = this.executor.executableNamed(command[0]);
    if (typeof located === 'string') throw new ToolFailure(`Failed to find executable ${command[0]}: ${strerror(located)}`);
    return [located.path, ...command.slice(1)];
  }

  start(): Eventual<number> {
    const { flags, values, pathProperties, socketProperties, hasTimer } = this.request;
    if (values.has('host') || values.has('machine')) throw new ToolFailure('Failed to connect to bus: Host is down');
    if (flags.has('user')) throw new ToolFailure(userBusFailure(this.executor.commandEnvironment()));
    if (flags.has('scope')) return this.startScope();
    if (pathProperties.length > 0) return this.startTrigger('path', pathProperties);
    if (socketProperties.length > 0) return this.startTrigger('socket', socketProperties);
    return hasTimer ? this.startTrigger('timer', this.request.timerProperties) : this.startService();
  }

  private identifier(type: string): string {
    const { flags, stdio } = this.request;
    const overThePrivateSocket = this.executor.userMgr.currentUid === 0 && !flags.has('wait') && stdio === 'none';
    return `run-${overThePrivateSocket ? `r${this.executor.randomUuid().replace(/-/g, '')}` : `u${this.executor.systemBus.connectClient()}`}.${type}`;
  }

  private mangled(name: string, suffix: string, failure: string): string {
    const { name: valid, notices } = unitNameMangle(name, { glob: false, warn: !this.request.flags.has('quiet'), suffix });
    notices.forEach((notice) => this.run.complain(notice));
    if (valid === null) throw new ToolFailure(`${failure}: Invalid argument`);
    return valid;
  }

  private written(assignment: TransientAssignment, kind: string): TransientSetting {
    if ('refusal' in assignment) throw new ToolFailure(assignment.refusal);
    if ('fault' in assignment) throw new ToolFailure(`Failed to start transient ${kind} unit: ${assignment.fault}`);
    return assignment;
  }

  private unitSettings(type: TransientType, properties: readonly string[], kind: string): TransientSetting[] {
    return [
      unitSetting('Description', this.description),
      ...(this.request.flags.has('collect') ? [unitSetting('CollectMode', 'inactive-or-failed')] : []),
      ...properties.map((property) => this.written(transientSetting(type, property), kind)),
      ...(this.request.flags.has('send-sighup') && type !== 'timer' && type !== 'path' && type !== 'socket' ? [privateSetting('SendSIGHUP', 'yes')] : []),
    ];
  }

  private slice(): string | null {
    const { flags, values } = this.request;
    const inherited = flags.has('slice-inherit') ? /([^/]+)\.slice(?:\/[^/]*)?$/.exec(this.executor.cgroupPathFor(this.executor.currentBashPid()))?.[1] ?? null : null;
    const asked = values.get('slice') ?? '';
    const name = [inherited, asked].filter((part) => part !== null && part !== '').join('-');
    return name === '' ? null : this.mangled(name, '.slice', `Failed to mangle name '${asked}'`);
  }

  private serviceText(kind: string): string {
    const { flags, values, nice, workingDirectory, stdio, environment, properties } = this.request;
    const slice = this.slice();
    const term = this.executor.commandEnvironment().TERM;
    const given = (name: string, setting: string): TransientSetting[] => (values.has(name) ? [this.written(transientSetting('service', `${setting}=${values.get(name)}`), kind)] : []);
    return transientUnitText('service', [
      ...this.unitSettings('service', properties, kind),
      ...(slice === null ? [] : [privateSetting('Slice', slice)]),
      ...(flags.has('remain-after-exit') ? [privateSetting('RemainAfterExit', 'yes')] : []),
      ...given('service-type', 'Type'), ...given('uid', 'User'), ...given('gid', 'Group'),
      ...(nice === null ? [] : [privateSetting('Nice', String(nice))]),
      ...(workingDirectory === null ? [] : [privateSetting('WorkingDirectory', workingDirectory)]),
      ...(stdio === 'pty' ? ['StandardInput', 'StandardOutput', 'StandardError'].map((name) => privateSetting(name, 'tty')) : []),
      ...(stdio !== 'none' && term !== undefined ? [this.written(environmentSetting([`TERM=${term}`]), kind)] : []),
      ...(environment.length === 0 ? [] : [this.written(environmentSetting(environment), kind)]),
      ...(this.command.length === 0 ? [] : [commandSetting('ExecStart', this.command)]),
    ]);
  }

  private authorized(kind: string): boolean {
    const refusal = polkitRefusal(this.executor.askPolkit(MANAGE_UNITS, !this.request.flags.has('no-ask-password')));
    if (refusal !== null) throw new ToolFailure(`Failed to start transient ${kind} unit: ${refusal.message}`);
    return !this.executor.rehearsesPolkit;
  }

  private create(id: string, text: string, kind: string): void {
    const refusal = this.executor.serviceMgr.createTransientUnit(id, text);
    if (refusal !== null) throw new ToolFailure(`Failed to start transient ${kind} unit: ${refusal}`);
  }

  private started(id: string, kind: string): Eventual<void> {
    return whenReady(this.executor.startUnitJob(id, this.run.patient), ({ ok, error, verbatim }) => {
      if (!ok && !this.request.flags.has('no-block')) throw new ToolFailure(verbatim === true ? error ?? '' : `Failed to start transient ${kind} unit: ${error ?? ''}`);
    });
  }

  private startService(): Eventual<number> {
    const { values, flags, stdio } = this.request;
    const unit = values.get('unit');
    const id = unit === undefined ? this.identifier('service') : this.mangled(unit, '.service', 'Failed to mangle unit name');
    const text = this.serviceText('service');
    if (!this.authorized('service')) return 0;
    const { serviceMgr } = this.executor;
    this.create(id, text, 'service');
    const service = serviceMgr.status(id)!;
    const waits = flags.has('wait') || stdio !== 'none';
    let held = false;
    const release = <T>(value: T): T => {
      if (!held) serviceMgr.releaseTransientUnit(id);
      return value;
    };
    const announce = (): void => this.information(`Running as unit: ${id}`);
    const run = (): Eventual<number> => {
      if (!waits) return whenReady(this.started(id, 'service'), () => { announce(); return 0; });
      let last = '\n';
      if (stdio !== 'none') {
        announce();
        if (stdio === 'pty') this.information('Press ^] three times within 1s to disconnect TTY.');
      }
      let exitCode = 0;
      const typed = stdio === 'pty' && this.executor.typesAtTerminal(this.command, this.run.input);
      const disconnect = stdio === 'none' ? () => undefined : this.executor.connectUnitClient(id, {
        input: this.run.input,
        ...(typed ? { typedAt: { exitCode: () => exitCode } } : {}),
        write: (chunks) => {
          for (const { fd, text: written } of chunks) {
            if (written === '') continue;
            last = written.slice(-1);
            if (fd === 2 && stdio === 'direct') this.run.complain(written.replace(/\n$/, ''));
            else this.run.print(written);
          }
        },
      });
      const start = stdio === 'none' ? whenReady(this.started(id, 'service'), announce) : whenReady(this.executor.startUnitJob(id, this.run.patient), () => undefined);
      if (typed) return whenReady(start, () => {
        if (service.state !== 'active') return this.typedShellOver(service, disconnect);
        held = true;
        this.run.print(this.executor.enterUnitShell(id, (code) => {
          exitCode = code;
        }, () => {
          this.typedShellOver(service, disconnect);
          serviceMgr.releaseTransientUnit(id);
        }));
        return 0;
      });
      return whenReady(start, () => whenReady(this.executor.unitIsOver(id, this.run.patient), () => {
        disconnect();
        if (stdio === 'pty' && last !== '\n') this.run.print('\n');
        if (flags.has('wait')) this.summaryOf(service).forEach(this.information);
        return exitStatusOf(service);
      }));
    };
    try {
      const status = this.run.patient ? this.executor.whileAwaitingUnits(run) : run();
      return status instanceof Promise ? status.finally(() => release(undefined)) : release(status);
    } catch (error) {
      release(undefined);
      throw error;
    }
  }

  private typedShellOver(service: LinuxService, disconnect: () => void): number {
    disconnect();
    const { flags } = this.request;
    if (flags.has('wait') && !flags.has('quiet')) for (const line of this.summaryOf(service)) this.executor.tellTerminal(line);
    return exitStatusOf(service);
  }

  private summaryOf(service: LinuxService): string[] {
    const { lastExit, timestamps, consumedCpuMs } = service;
    const lines: string[] = [];
    lines.push(`Finished with result: ${service.failedReason ?? 'success'}`);
    if (lastExit?.signal !== undefined) lines.push(`Main processes terminated with: code=killed/status=${lastExit.signal.replace(/^SIG/, '')}`);
    else if (lastExit?.code !== undefined) lines.push(`Main processes terminated with: code=exited/status=${lastExit.code}`);
    const { inactiveEnterUsec, inactiveExitUsec } = timestamps;
    if (inactiveEnterUsec !== undefined && inactiveExitUsec !== undefined && inactiveEnterUsec > inactiveExitUsec) {
      lines.push(`Service runtime: ${formatTimespan(inactiveEnterUsec - inactiveExitUsec, USEC_PER_MSEC)}`);
    }
    if (consumedCpuMs !== undefined) lines.push(`CPU time consumed: ${formatTimespan(consumedCpuMs * USEC_PER_MSEC, USEC_PER_MSEC)}`);
    return lines;
  }

  private triggerNames(type: string): { readonly trigger: string; readonly service: string } {
    const unit = this.request.values.get('unit');
    if (unit === undefined) {
      const service = this.identifier('service');
      return { service, trigger: service.replace(/service$/, type) };
    }
    if (unitNameIsValid(unit) && unit.endsWith('.service')) return { service: unit, trigger: unit.replace(/service$/, type) };
    if (unitNameIsValid(unit) && unit.endsWith('.timer')) return { service: unit.replace(/timer$/, 'service'), trigger: unit };
    return { service: this.mangled(unit, '.service', 'Failed to mangle unit name'), trigger: this.mangled(unit, `.${type}`, 'Failed to mangle unit name') };
  }

  private startTrigger(type: 'path' | 'socket' | 'timer', properties: readonly string[]): Eventual<number> {
    const { trigger, service } = this.triggerNames(type);
    const settings = [
      ...this.unitSettings(type, properties, type),
      ...(type === 'timer' ? [privateSetting('RemainAfterElapse', 'no')] : []),
    ];
    const serviceText = this.command.length === 0 ? null : this.serviceText(type);
    if (!this.authorized(type)) return 0;
    const { serviceMgr } = this.executor;
    this.create(trigger, transientUnitText(type, settings), type);
    if (serviceText !== null) this.create(service, serviceText, type);
    const release = (): void => {
      serviceMgr.releaseTransientUnit(trigger);
      if (serviceText !== null) serviceMgr.releaseTransientUnit(service);
    };
    try {
      return whenReady(this.started(trigger, type), () => {
        release();
        this.information(`Running ${type} as unit: ${trigger}`);
        if (serviceText !== null) this.information(`Will run service as unit: ${service}`);
        return 0;
      });
    } catch (error) {
      release();
      throw error;
    }
  }

  private startScope(): Eventual<number> {
    const { values, nice, environment, properties } = this.request;
    const { executor } = this;
    const unit = values.get('unit');
    const id = unit === undefined ? this.identifier('scope') : this.mangled(unit, '.scope', 'Failed to mangle scope name');
    const slice = this.slice();
    const text = transientUnitText('scope', [...this.unitSettings('scope', properties, 'scope'), ...(slice === null ? [] : [privateSetting('Slice', slice)])]);
    if (!this.authorized('scope')) return 0;
    const leave = executor.enterScope(id, text);
    if (typeof leave === 'string') throw new ToolFailure(`Failed to start transient scope unit: ${leave}`);
    const account = this.scopeAccount();
    if ('error' in account) {
      leave();
      throw new ToolFailure(account.error);
    }
    this.information(`Running scope as unit: ${id}`);
    const assigned = Object.fromEntries(environment.map((each) => [each.slice(0, each.indexOf('=')), each.slice(each.indexOf('=') + 1)]));
    const answer = executor.runInScope({
      command: this.command, account, nice: nice ?? 0, controlGroup: executor.serviceMgr.controlGroupOf(id),
      environment: { ...executor.commandEnvironment(), INVOCATION_ID: executor.randomUuid().replace(/-/g, ''), ...account.variables, ...assigned },
    }, this.run.input, this.run.ctx.outputPiped === true);
    return whenReady(answer, (result) => {
      leave();
      const chunks = result.chunks ?? [{ fd: 1 as const, text: result.output }, { fd: 2 as const, text: result.stderr ?? '' }];
      for (const { fd, text: written } of chunks) if (written !== '') (fd === 1 ? this.run.print : this.run.complain)(fd === 1 ? written : written.replace(/\n$/, ''));
      return result.exitCode;
    });
  }

  private scopeAccount(): { readonly name: string; readonly uid: number; readonly gid: number; readonly variables: Readonly<Record<string, string>> } | { readonly error: string } {
    const { userMgr } = this.executor;
    const asked = { user: this.request.values.get('uid'), group: this.request.values.get('gid') };
    const group = asked.group === undefined ? undefined : userMgr.getGroup(asked.group) ?? (/^\d+$/.test(asked.group) ? { gid: Number(asked.group) } : null);
    if (group === null) return { error: `Failed to resolve group ${asked.group}: No such process` };
    const user = asked.user === undefined ? undefined : userMgr.getUser(asked.user) ?? (/^\d+$/.test(asked.user) ? userMgr.getUserByUid(Number(asked.user)) : undefined) ?? null;
    if (user === null) return { error: `Failed to resolve user ${asked.user}: No such process` };
    const privileged = userMgr.currentUid === 0;
    if (group !== undefined && !privileged) return { error: `Failed to change GID to ${group.gid}: ${strerror('EPERM')}` };
    if (user === undefined) return { name: userMgr.currentUser, uid: userMgr.currentUid, gid: group?.gid ?? userMgr.currentGid, variables: {} };
    if (!privileged) return { error: `Failed to change GID to ${user.gid}: ${strerror('EPERM')}` };
    return { name: user.username, uid: user.uid, gid: group?.gid ?? user.gid, variables: { HOME: user.home, SHELL: user.shell, USER: user.username, LOGNAME: user.username } };
  }
}

function exitStatusOf({ failedReason, lastExit }: LinuxService): number {
  if (failedReason === undefined || failedReason === 'success') return 0;
  if (failedReason === 'exit-code' && (lastExit?.code ?? 0) > 0) return lastExit!.code!;
  return failedReason === 'signal' ? EXIT_EXCEPTION : 1;
}

function execute(run: SystemdToolRun, args: readonly string[]): Eventual<number> {
  const request = readRequest(run, args);
  return request === null ? 0 : new TransientRun(run, request).start();
}

const systemdRun: SystemdToolDescription = {
  name: PROGRAM, usage: `${PROGRAM} [OPTIONS...] COMMAND [ARGUMENTS...]`, helpText, execute, readsStdin: true, rehearsesForPolkit: () => true,
  summary: 'Run programs in transient scope units, service units, or path-, socket-, or timer-triggered service units',
};

export const systemdRunCommand: LinuxCommand = systemdToolCommand(systemdRun);
