import { parseReadInvocation } from '@/shell/input/interactiveRead';
import { shellQuote } from '@/network/devices/linux/interaction/ShellWords';
import { simulationNowMs } from '@/network/core/SystemClock';
import { analyzeBashInput } from '@/bash/incompleteInput';
import { stripAnsi } from '@/terminal/core/OutputFormatter';
import type { Equipment } from '@/network';
import { getDefaultScheduler } from '@/events/Scheduler';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { scriptLines, scriptTranscript } from '@/terminal/subshells/rman/core/scriptTranscript';
import { LinuxMachine } from '@/network/devices/LinuxMachine';
import { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { plainPrompt } from '@/bash/runtime/PromptString';
import { bashPromptParts, formatBashPrompt } from '@/network/devices/linux/shell/BashPrompt';
import { WindowsPC } from '@/network/devices/WindowsPC';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';
import type { SubShellResult } from '@/terminal/subshells/ISubShell';
import type { LoggingMonitorSource } from '@/network/devices/inspection/config/LoggingConfig';
import { isInteractionPlanner } from '@/shell/interaction/CommandInteraction';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import type { IShell, PendingInputDirective } from '@/shell/IShell';
import {
  NULL_INPUT_HOST, type InputCapabilities, type InputCompletion, type InputHost, type InputRequest,
  type StreamAttachment, type StreamAttachOptions,
} from '@/shell/input';
import type { HeadlessAnswers } from '@/shell/interaction/HeadlessInteraction';

export type StepKind = 'shell' | 'sql' | 'rman' | 'powershell' | 'fortios' | 'ios' | 'vrp';

const NETWORK_CONSOLES: ReadonlySet<StepKind> = new Set<StepKind>(['fortios', 'ios', 'vrp']);
const LOGGING_CONSOLES: ReadonlySet<StepKind> = new Set<StepKind>(['ios', 'vrp']);

export const isNetworkConsole = (kind: StepKind): boolean => NETWORK_CONSOLES.has(kind);

export const TUTORIAL_VARIABLE_NAME = '[A-Z][A-Z0-9_]*';

export function substituteVariables(text: string, variables: Readonly<Record<string, string>>): string {
  return text.replace(new RegExp(`\\$(${TUTORIAL_VARIABLE_NAME})`, 'g'), (whole, name: string) => variables[name] ?? whole);
}

export interface TutorialStep {
  readonly id: string;
  readonly device: string;
  readonly user?: string;
  readonly typed?: string;
  readonly dialogue?: boolean;
  readonly logon?: string;
  readonly kind: StepKind;
  readonly input: string;
  readonly expects: readonly RegExp[];
  readonly forbids?: readonly RegExp[];
  readonly capture?: Readonly<Record<string, RegExp>>;
  readonly head?: number;
  readonly tail?: number;
  readonly shows?: readonly RegExp[];
  readonly advanceMs?: number;
  readonly untilUtcClock?: string;
  readonly powerSwitch?: { readonly device: string; readonly to: 'off' | 'on' };
  readonly keepBanner?: boolean;
  readonly newHardware?: (devices: Map<string, Equipment>) => Promise<void>;
  readonly window?: string;
  readonly leavesWaiting?: boolean;
}

interface SqlWindow {
  readonly subShell: SqlPlusSubShell;
  waiting?: { readonly command: string; readonly prompt: string; readonly answer: Promise<SubShellResult> };
}

export interface TutorialPart {
  readonly command: string;
  readonly output: string;
  readonly prompt?: string;
}

export interface TutorialRecord {
  readonly step: TutorialStep;
  readonly command: string;
  readonly output: string;
  readonly parts: readonly TutorialPart[];
  readonly missing: readonly string[];
  readonly forbidden: readonly string[];
}

export interface TutorialRun {
  readonly records: readonly TutorialRecord[];
  readonly variables: Readonly<Record<string, string>>;
}

interface SessionCapableDevice {
  openShellSession?(options: { user: string; onDesktop?: boolean }): unknown;
  executeCommandInSession?(command: string, session: unknown, opts?: { typed?: string }): Promise<string>;
  executeCommand(command: string, answers?: HeadlessAnswers): Promise<string>;
  getSystemClockMs?(): number;
  getPrompt?(): string;
}

const WEEKDAYS: readonly string[] = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function millisecondsUntil(clock: string, nowMs: number): number {
  const [time, weekday] = clock.split(' ').reverse();
  const [hours, minutes] = time.split(':').map(Number);
  const target = new Date(nowMs);
  target.setUTCHours(hours, minutes, 0, 0);
  while (target.getTime() <= nowMs || (weekday !== undefined && target.getUTCDay() !== WEEKDAYS.indexOf(weekday))) target.setUTCDate(target.getUTCDate() + 1);
  return target.getTime() - nowMs;
}

async function playInteraction(machine: LinuxMachine, session: LinuxShellSession, command: string, typed: string): Promise<string | null> {
  const plan = machine.interactionPlanInSession(command, session);
  if (plan === null) {
    const read = parseReadInvocation(command);
    if (read === null) return null;
    return `${read.prompt ?? ''}${await machine.executeCommandInSession(`${command} <<< ${shellQuote(typed)}`, session)}`;
  }
  return answered(new InteractionPlanRunner(plan, (line) => machine.executeCommandInSession(line, session)), typed.split('\n'));
}

async function answered(runner: InteractionPlanRunner, answers: string[]): Promise<string> {
  const lines: string[] = [];
  let progress = await runner.start();
  for (;;) {
    lines.push(...progress.lines);
    const challenge = progress.pending;
    if (progress.done || challenge === undefined) break;
    const answer = answers.shift() ?? '';
    lines.push(challenge.kind === 'password' ? challenge.promptText : `${challenge.promptText}${answer}`);
    progress = await runner.provide(answer);
  }
  return lines.join('\n');
}

async function playConsoleDialogue(device: Equipment, command: string, typed: string): Promise<string | null> {
  const shell = (device as unknown as { getShell?(): { getMode?(): string } }).getShell?.();
  const mode = shell?.getMode?.() ?? 'privileged';
  const plan = isInteractionPlanner(shell) ? shell.interactionPlanFor(command, { mode, device }) : null;
  if (plan === null) return null;
  const runner = new InteractionPlanRunner(plan, (line) => (device as unknown as SessionCapableDevice).executeCommand(line));
  return answered(runner, typed.split('\n'));
}

const RMAN_LAUNCH = ['rman', 'target', '/'] as const;
const RMAN_PROMPT = 'RMAN> ';
const SYSDBA_LOGON = '/ as sysdba';

function shellCommands(input: string): string[] {
  const commands: string[] = [];
  let pending: string[] = [];
  for (const line of input.split('\n')) {
    pending.push(line);
    if (!analyzeBashInput(pending.join('\n')).complete) continue;
    commands.push(pending.join('\n'));
    pending = [];
  }
  if (pending.length > 0) commands.push(pending.join('\n'));
  return commands;
}

function commandsOf(step: TutorialStep, device: Equipment | undefined, variables: Readonly<Record<string, string>>): string[] {
  const input = substituteVariables(step.input, variables);
  if (step.kind === 'powershell' || isNetworkConsole(step.kind)) return input.split('\n').filter((line) => line.trim() !== '');
  if (step.kind === 'sql' || step.kind === 'rman') return input.split('\n');
  return device instanceof WindowsPC ? input.split('\n') : shellCommands(input);
}

function promptedParts(launch: string, launchPrompt: string | undefined, transcript: readonly string[], prompt: string): TutorialPart[] {
  const parts: { command: string; prompt?: string; output: string[] }[] = [{ command: launch, prompt: launchPrompt, output: [] }];
  for (const line of transcript) {
    if (line.startsWith(prompt)) parts.push({ command: line.slice(prompt.length), prompt, output: [] });
    else parts[parts.length - 1].output.push(line);
  }
  return parts.map(({ output, ...part }) => ({ ...part, output: output.join('\n') }));
}

interface PlayedLine {
  readonly output: readonly string[];
  readonly exit?: boolean;
  readonly childShell?: IShell;
  readonly pendingInput?: PendingInputDirective;
}

interface PowerShellRunner {
  readonly prompt: () => string;
  readonly run: (line: string, typed?: string, firstLine?: boolean) => Promise<string>;
}

class TypedKeyboard implements InputHost {
  private answers: string[] | null = null;
  private shown: string[] = [];

  type(typed: string | undefined, firstLine: boolean): void {
    if (firstLine || !this.answers?.length) this.answers = typed === undefined ? null : typed.split('\n');
    this.shown = [];
  }

  takeShown(): string[] { return this.shown.splice(0); }

  nextAnswer(): string { return this.answers?.shift() ?? ''; }

  requestInput(request: InputRequest, complete: (outcome: InputCompletion) => void): void {
    const answer = this.nextAnswer();
    this.shown.push(request.kind === 'password' ? request.prompt : `${request.prompt}${answer}`);
    complete({ status: 'submitted', value: answer });
  }

  cancelRequest(): void { this.answers = null; }

  attachStream(options: StreamAttachOptions): StreamAttachment { return NULL_INPUT_HOST.attachStream(options); }

  detachAllStreams(): void { this.answers = null; }

  emit(line: string): void { this.shown.push(line); }

  capabilities(): InputCapabilities {
    return { interactive: this.answers !== null, maskedSupported: true, streaming: false };
  }
}

function powershellOf(runners: Map<string, PowerShellRunner>, name: string, device: Equipment): PowerShellRunner {
  let runner = runners.get(name);
  if (runner === undefined) {
    const profile = device instanceof WindowsPC ? device.getEnvVars().get('USERPROFILE') : undefined;
    const shell = PowerShellSubShell.create(device as never, profile === undefined ? undefined : { initialCwd: profile }).subShell;
    const keyboard = new TypedKeyboard();
    shell.attachConsole();
    shell.setInputHost(keyboard);
    const children: IShell[] = [];
    runner = {
      prompt: () => children[children.length - 1]?.getPrompt() ?? shell.getPrompt(),
      run: async (line, typed, firstLine = true) => {
        const child = children[children.length - 1];
        keyboard.type(typed, firstLine);
        const output: string[] = [];
        let result: PlayedLine = child === undefined ? await shell.processLine(line) : await child.processLine(line);
        output.push(...keyboard.takeShown(), ...result.output);
        while (result.pendingInput !== undefined && child === undefined) {
          const { kind, promptText } = result.pendingInput;
          const answer = keyboard.nextAnswer();
          output.push(kind === 'password' ? promptText : `${promptText}${answer}`);
          result = await shell.handleInput(answer);
          output.push(...result.output);
        }
        if (child !== undefined && result.exit === true) {
          children.pop();
          child.dispose();
        }
        if (result.childShell !== undefined) {
          result.childShell.activate();
          children.push(result.childShell);
        }
        return output.join('\n');
      },
    };
    runners.set(name, runner);
  }
  return runner;
}

function bashPromptOf(machine: LinuxMachine, user: string, cwd: string): string {
  return formatBashPrompt(bashPromptParts({
    user,
    root: machine.uidOfUser(user) === 0,
    hostname: machine.getHostname(),
    cwd,
    home: machine.homeDirectoryOf(user),
  }));
}

function promptBefore(device: Equipment, step: TutorialStep, session: unknown): string | undefined {
  if (step.kind === 'shell' && device instanceof LinuxMachine && session !== undefined) {
    return plainPrompt(device.shellPromptOf(session as LinuxShellSession));
  }
  if (step.kind === 'shell' && device instanceof WindowsPC && session !== undefined) return device.commandPrompt(session as WindowsShellSession);
  return (device as unknown as SessionCapableDevice).getPrompt?.();
}

interface ConsoleTap {
  readonly drain: () => string[];
  readonly close: () => void;
}

function tapConsole(device: unknown): ConsoleTap {
  const lines: string[] = [];
  const source = (device as { getLoggingConfig?: () => LoggingMonitorSource | null }).getLoggingConfig?.();
  const close = source?.subscribeConsole?.((line) => { lines.push(line); }) ?? (() => undefined);
  return { drain: () => lines.splice(0), close };
}

function launchPromptOf(device: Equipment, user: string): string | undefined {
  return device instanceof LinuxMachine ? bashPromptOf(device, user, device.homeDirectoryOf(user)) : undefined;
}

export async function runTutorial(given: ReadonlyMap<string, Equipment>, steps: readonly TutorialStep[], afterStep?: (step: TutorialStep) => void): Promise<TutorialRun> {
  const devices = new Map(given);
  const sessions = new Map<string, unknown>();
  const powershells = new Map<string, PowerShellRunner>();
  const loggedOn = new Map<string, string>();
  const directoriesLeft = new Map<string, string>();
  const variables: Record<string, string> = {};
  const records: TutorialRecord[] = [];
  const sqlWindows = new Map<string, SqlWindow>();
  const loginShells = new WeakMap<LinuxShellSession, number | null>();
  for (const step of steps) {
    await step.newHardware?.(devices);
    const device = devices.get(step.device) as unknown as SessionCapableDevice | undefined;
    if (device === undefined) throw new Error(`tutorial step ${step.id}: no device named ${step.device}`);
    const scheduler = getDefaultScheduler() as { advance?: (ms: number) => void; advanceBy?: (ms: number) => Promise<void>; advanceUntilSettled?: <T>(work: Promise<T>) => Promise<T> };
    const settle = <T>(work: Promise<T>): Promise<T> => (scheduler.advanceUntilSettled === undefined ? work : scheduler.advanceUntilSettled(work));
    const advance = async (ms: number): Promise<void> => {
      if (scheduler.advanceBy !== undefined) await scheduler.advanceBy(ms);
      else scheduler.advance?.(ms);
    };
    if (step.advanceMs !== undefined) await advance(step.advanceMs);
    if (step.untilUtcClock !== undefined) await advance(millisecondsUntil(step.untilUtcClock, device.getSystemClockMs?.() ?? simulationNowMs()));
    if (step.powerSwitch?.to === 'off') devices.get(step.powerSwitch.device)?.powerOff();
    if (step.powerSwitch?.to === 'on') devices.get(step.powerSwitch.device)?.powerOn();
    const user = step.user ?? (step.kind === 'powershell' ? 'Administrator' : 'root');
    const key = `${step.device}/${user}`;
    const typed = step.typed === undefined ? undefined : substituteVariables(step.typed, variables);
    const commands = commandsOf(step, devices.get(step.device), variables);
    const parts: TutorialPart[] = [];
    if (step.kind === 'sql') {
      const logon = substituteVariables(step.logon ?? SYSDBA_LOGON, variables);
      const launchPrompt = launchPromptOf(devices.get(step.device) as Equipment, user);
      const opened = step.window === undefined ? undefined : sqlWindows.get(step.window);
      const launched = opened ?? SqlPlusSubShell.create(devices.get(step.device) as Equipment, logon.split(' '), user);
      const window: SqlWindow = opened ?? { subShell: launched.subShell };
      let closed = false;
      if ('exited' in launched) {
        closed = launched.exited;
        if (step.logon !== undefined) parts.push({ command: `sqlplus ${logon}`, prompt: launchPrompt, output: [...launched.loginOutput, ...launched.startupOutput].join('\n') });
      }
      if (window.waiting !== undefined) {
        const { command, prompt, answer } = window.waiting;
        window.waiting = undefined;
        parts.push({ command, prompt, output: (await settle(answer)).output.join('\n') });
      }
      const typedLines = closed || (opened !== undefined && step.input === '') ? [] : commands;
      for (const [position, line] of typedLines.entries()) {
        const prompt = window.subShell.getPrompt();
        const answer = Promise.resolve(window.subShell.processLineCooperative(line));
        if (step.leavesWaiting === true && position === typedLines.length - 1) {
          window.waiting = { command: line, prompt, answer };
          parts.push({ command: line, prompt, output: '' });
          break;
        }
        const result = await settle(answer);
        parts.push({ command: line, prompt, output: result.output.join('\n') });
        closed = result.exit;
        if (closed) break;
      }
      if (step.window !== undefined && !closed) {
        sqlWindows.set(step.window, window);
      } else {
        if (step.window !== undefined) sqlWindows.delete(step.window);
        window.subShell.dispose();
      }
    } else if (step.kind === 'rman') {
      const { subShell, banner } = ReactiveRmanSubShell.create(devices.get(step.device) as Equipment, [...RMAN_LAUNCH.slice(1)], { user });
      const transcript = [...banner];
      const session = scriptTranscript(subShell, scriptLines(commands.join('\n')), transcript, { asInclude: false, closing: false, typedAtKeyboard: true, readScript: () => null });
      for (let progress = session.next(); progress.done !== true; progress = session.next()) await settle(Promise.resolve());
      subShell.dispose();
      parts.push(...promptedParts(RMAN_LAUNCH.join(' '), launchPromptOf(devices.get(step.device) as Equipment, user), transcript, RMAN_PROMPT));
    } else if (step.kind === 'powershell') {
      if (loggedOn.get(step.device) !== user) {
        const machine = devices.get(step.device);
        const previous = loggedOn.get(step.device);
        if (machine instanceof WindowsPC && previous !== undefined) directoriesLeft.set(`${step.device}/${previous}`, machine.getCwd());
        (device as unknown as { setCurrentUser?(name: string): void }).setCurrentUser?.(user);
        const returned = directoriesLeft.get(key);
        if (machine instanceof WindowsPC && returned !== undefined) machine.setCwd(returned);
        loggedOn.set(step.device, user);
      }
      const runner = powershellOf(powershells, key, devices.get(step.device) as Equipment);
      const keyboard = device as unknown as { setTypedInput?(text: string | undefined): void };
      for (const single of commands) {
        const prompt = runner.prompt();
        keyboard.setTypedInput?.(typed);
        try {
          parts.push({ command: single, prompt, output: await settle(runner.run(single, typed, parts.length === 0)) });
        } finally {
          keyboard.setTypedInput?.(undefined);
        }
      }
    } else {
      if (device.openShellSession !== undefined && !sessions.has(key)) {
        const machine = devices.get(step.device);
        const atTheDesktop = machine instanceof LinuxMachine && user === machine.getCurrentUser();
        const loginThroughSu = machine instanceof LinuxMachine && !atTheDesktop && user !== 'root' && device.executeCommandInSession !== undefined;
        const session = device.openShellSession({ user: loginThroughSu ? 'root' : user, onDesktop: atTheDesktop });
        if (loginThroughSu && session instanceof LinuxShellSession) loginShells.set(session, null);
        sessions.set(key, session);
      }
      const reopened = sessions.get(key);
      if (reopened instanceof LinuxShellSession && loginShells.has(reopened) && loginShells.get(reopened) !== reopened.shellPid) {
        loginShells.set(reopened, reopened.shellPid);
        await settle(device.executeCommandInSession!(`su - ${user}`, reopened));
      }
      const consoleTap = LOGGING_CONSOLES.has(step.kind) ? tapConsole(device) : null;
      for (const single of commands) {
        const prompt = promptBefore(devices.get(step.device) as Equipment, step, sessions.get(key));
        const machine = devices.get(step.device);
        const shellSession = sessions.get(key);
        const played = machine instanceof LinuxMachine && shellSession !== undefined && typed !== undefined
          ? await settle(playInteraction(machine, shellSession as LinuxShellSession, single, typed))
          : step.dialogue === true && typed !== undefined && machine !== undefined
            ? await settle(playConsoleDialogue(machine, single, typed))
            : null;
        const answer = played ?? await settle(device.executeCommandInSession !== undefined
          ? device.executeCommandInSession(single, shellSession, typed === undefined ? undefined : { typed: typed })
          : LOGGING_CONSOLES.has(step.kind) && typed !== undefined
            ? device.executeCommand(single, { passwordInput: typed, textInput: typed })
            : device.executeCommand(single));
        const output = [answer.replace(/\n$/, ''), ...(consoleTap?.drain() ?? [])].filter((text) => text !== '').join('\n');
        if (shellSession instanceof LinuxShellSession && shellSession.exitStatus !== null) sessions.delete(key);
        parts.push({ command: single, prompt, output });
      }
      consoleTap?.close();
    }
    const command = commands.join('\n');
    const output = parts.map((part) => part.output).filter((text) => text !== '').join('\n');
    for (const [name, pattern] of Object.entries(step.capture ?? {})) {
      const found = pattern.exec(stripAnsi(output));
      if (found !== null) variables[name] = found[1];
    }
    const shown = stripAnsi(output);
    records.push({
      step, command, output, parts,
      missing: step.expects.filter((pattern) => !pattern.test(shown)).map(String),
      forbidden: (step.forbids ?? []).filter((pattern) => pattern.test(shown)).map(String),
    });
    afterStep?.(step);
  }
  for (const { subShell } of sqlWindows.values()) subShell.dispose();
  return { records, variables };
}
