import type { Equipment } from '@/network';
import { getDefaultScheduler } from '@/events/Scheduler';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';
import { scriptLines, scriptTranscript } from '@/terminal/subshells/rman/core/scriptTranscript';
import { LinuxMachine } from '@/network/devices/LinuxMachine';
import type { LinuxShellSession } from '@/network/devices/linux/shell/LinuxShellSession';
import { bashPromptParts, formatBashPrompt } from '@/network/devices/linux/shell/BashPrompt';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { splitCmdArgs } from '@/network/devices/windows/cmdline';
import type { WindowsShellSession } from '@/network/devices/windows/shell/WindowsShellSession';
import type { LoggingMonitorSource } from '@/network/devices/inspection/config/LoggingConfig';
import { InteractionPlanRunner } from '@/shell/interaction/InteractionPlanRunner';
import { stripAnsi } from '@/terminal/core/OutputFormatter';
import type { IShell } from '@/shell/IShell';
import { NestedSshLogin } from '@/shell/NestedSshLogin';
import { WINDOWS_SSH_COMMAND_WORD } from '@/terminal/sessions/sshArgs';
import type { HeadlessAnswers } from '@/shell/interaction/HeadlessInteraction';

export type StepKind = 'shell' | 'sql' | 'rman' | 'powershell' | 'fortios' | 'ios';

export const TUTORIAL_VARIABLE_NAME = '[A-Z][A-Z0-9_]*';

export function substituteVariables(text: string, variables: Readonly<Record<string, string>>): string {
  return text.replace(new RegExp(`\\$(${TUTORIAL_VARIABLE_NAME})`, 'g'), (whole, name: string) => variables[name] ?? whole);
}

export interface TutorialStep {
  readonly id: string;
  readonly device: string;
  readonly user?: string;
  readonly typed?: string;
  readonly kind: StepKind;
  readonly input: string;
  readonly expects: readonly RegExp[];
  readonly forbids?: readonly RegExp[];
  readonly capture?: Readonly<Record<string, RegExp>>;
  readonly head?: number;
  readonly tail?: number;
  readonly shows?: readonly RegExp[];
  readonly advanceMs?: number;
  readonly keepBanner?: boolean;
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
  getPrompt?(): string;
}

async function playInteraction(machine: LinuxMachine, session: LinuxShellSession, command: string, typed: string): Promise<string | null> {
  const plan = machine.interactionPlanInSession(command, session);
  if (plan === null) return null;
  const answers = typed.split('\n');
  const runner = new InteractionPlanRunner(plan, (line) => machine.executeCommandInSession(line, session));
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

const RMAN_LAUNCH = ['rman', 'target', '/'] as const;
const RMAN_PROMPT = 'RMAN> ';

const HEREDOC_START = /<<-?\s*(['"]?)(\w+)\1/;

function shellCommands(input: string): string[] {
  const commands: string[] = [];
  let pending: string[] = [];
  let terminator: string | null = null;
  for (const line of input.split('\n')) {
    pending.push(line);
    if (terminator !== null) {
      if (line.trim() === terminator) { commands.push(pending.join('\n')); pending = []; terminator = null; }
      continue;
    }
    const opening = HEREDOC_START.exec(line);
    if (opening !== null) terminator = opening[2];
    else { commands.push(pending.join('\n')); pending = []; }
  }
  if (pending.length > 0) commands.push(pending.join('\n'));
  return commands;
}

function commandsOf(step: TutorialStep, variables: Readonly<Record<string, string>>): string[] {
  const input = substituteVariables(step.input, variables);
  if (step.kind === 'powershell' || step.kind === 'fortios' || step.kind === 'ios') return input.split('\n').filter((line) => line.trim() !== '');
  if (step.kind === 'sql' || step.kind === 'rman') return input.split('\n');
  return shellCommands(input);
}

function promptedParts(launch: string, launchPrompt: string | undefined, transcript: readonly string[], prompt: string): TutorialPart[] {
  const parts: { command: string; prompt?: string; output: string[] }[] = [{ command: launch, prompt: launchPrompt, output: [] }];
  for (const line of transcript) {
    if (line.startsWith(prompt)) parts.push({ command: line.slice(prompt.length), prompt, output: [] });
    else parts[parts.length - 1].output.push(line);
  }
  return parts.map(({ output, ...part }) => ({ ...part, output: output.join('\n') }));
}

interface PowerShellRunner {
  readonly prompt: () => string;
  readonly run: (line: string, typed?: string) => Promise<string>;
}

async function playSshKeygen(device: Equipment, line: string, typed: string | undefined): Promise<{ output: string[]; exit: boolean; childShell?: IShell } | null> {
  if (!(device instanceof WindowsPC) || typed === undefined || !/^ssh-keygen(\.exe)?(\s|$)/i.test(line)) return null;
  const answers = typed.split('\n');
  const output: string[] = [];
  await device.runSshKeygenInteractive(splitCmdArgs(line).slice(1), {
    print: (text) => { output.push(text); },
    ask: async (question, hidden) => {
      const answer = answers.shift() ?? '';
      output.push(hidden ? question : `${question}${answer}`);
      return answer;
    },
  });
  return { output, exit: false };
}

async function playSshLogin(
  device: Equipment, line: string, typed: string | undefined,
): Promise<{ output: string[]; exit: boolean; childShell?: IShell } | null> {
  if (!(device instanceof WindowsPC)) return null;
  if (!WINDOWS_SSH_COMMAND_WORD.test(line) || /[|;&<>]/.test(line.replace(/"[^"]*"|'[^']*'/g, ''))) return null;
  const login = new NestedSshLogin();
  const answers = (typed ?? '').split('\n');
  const output: string[] = [];
  let progress = await login.launch(line, { defaultUser: device.getUserManager().currentUser, sourceDevice: device });
  while (progress !== null) {
    output.push(...progress.output);
    if (progress.pendingInput === undefined) return { output, exit: false, childShell: progress.childShell };
    const answer = answers.shift() ?? '';
    output.push(progress.pendingInput.kind === 'password' ? progress.pendingInput.promptText : `${progress.pendingInput.promptText}${answer}`);
    progress = await login.answer(answer);
  }
  return null;
}

function powershellOf(runners: Map<string, PowerShellRunner>, name: string, device: Equipment): PowerShellRunner {
  let runner = runners.get(name);
  if (runner === undefined) {
    const profile = device instanceof WindowsPC ? device.getEnvVars().get('USERPROFILE') : undefined;
    const shell = PowerShellSubShell.create(device as never, profile === undefined ? undefined : { initialCwd: profile }).subShell;
    const children: IShell[] = [];
    runner = {
      prompt: () => children[children.length - 1]?.getPrompt() ?? shell.getPrompt(),
      run: async (line, typed) => {
        const child = children[children.length - 1];
        const remote = child === undefined ? await playSshKeygen(device, line, typed) ?? await playSshLogin(device, line, typed) : null;
        const result = remote ?? (child === undefined ? await shell.processLine(line) : await child.processLine(line));
        if (child !== undefined && result.exit === true) {
          children.pop();
          child.dispose();
        }
        if (result.childShell !== undefined) {
          result.childShell.activate();
          children.push(result.childShell);
        }
        return result.output.join('\n');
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
    const { user, cwd } = session as LinuxShellSession;
    return bashPromptOf(device, user, cwd);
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

export async function runTutorial(devices: ReadonlyMap<string, Equipment>, steps: readonly TutorialStep[]): Promise<TutorialRun> {
  const sessions = new Map<string, unknown>();
  const powershells = new Map<string, PowerShellRunner>();
  const loggedOn = new Map<string, string>();
  const variables: Record<string, string> = {};
  const records: TutorialRecord[] = [];
  for (const step of steps) {
    const device = devices.get(step.device) as unknown as SessionCapableDevice | undefined;
    if (device === undefined) throw new Error(`tutorial step ${step.id}: no device named ${step.device}`);
    const scheduler = getDefaultScheduler() as { advance?: (ms: number) => void; advanceBy?: (ms: number) => Promise<void>; advanceUntilSettled?: <T>(work: Promise<T>) => Promise<T> };
    const settle = <T>(work: Promise<T>): Promise<T> => (scheduler.advanceUntilSettled === undefined ? work : scheduler.advanceUntilSettled(work));
    if (step.advanceMs !== undefined) {
      if (scheduler.advanceBy !== undefined) await scheduler.advanceBy(step.advanceMs);
      else scheduler.advance?.(step.advanceMs);
    }
    const user = step.user ?? (step.kind === 'powershell' ? 'Administrator' : 'root');
    const key = `${step.device}/${user}`;
    const commands = commandsOf(step, variables);
    const parts: TutorialPart[] = [];
    if (step.kind === 'sql') {
      const { subShell } = SqlPlusSubShell.create(devices.get(step.device) as Equipment, ['/', 'as', 'sysdba'], user);
      for (const line of commands) {
        const prompt = subShell.getPrompt();
        const result = await settle(Promise.resolve(subShell.processLineCooperative(line)));
        parts.push({ command: line, prompt, output: result.output.join('\n') });
        if (result.exit) break;
      }
      subShell.dispose();
    } else if (step.kind === 'rman') {
      const { subShell, banner } = ReactiveRmanSubShell.create(devices.get(step.device) as Equipment, [...RMAN_LAUNCH.slice(1)], { user });
      const transcript = [...banner];
      const session = scriptTranscript(subShell, scriptLines(commands.join('\n')), transcript, { fromFile: false, asInclude: false, closing: false, readScript: () => null });
      for (let progress = session.next(); progress.done !== true; progress = session.next()) await settle(Promise.resolve());
      subShell.dispose();
      parts.push(...promptedParts(RMAN_LAUNCH.join(' '), launchPromptOf(devices.get(step.device) as Equipment, user), transcript, RMAN_PROMPT));
    } else if (step.kind === 'powershell') {
      if (loggedOn.get(step.device) !== user) {
        (device as unknown as { setCurrentUser?(name: string): void }).setCurrentUser?.(user);
        loggedOn.set(step.device, user);
      }
      const runner = powershellOf(powershells, step.device, devices.get(step.device) as Equipment);
      const keyboard = device as unknown as { setTypedInput?(text: string | undefined): void };
      for (const single of commands) {
        const prompt = runner.prompt();
        keyboard.setTypedInput?.(step.typed);
        try {
          parts.push({ command: single, prompt, output: await settle(runner.run(single, step.typed)) });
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
        if (loginThroughSu) await settle(device.executeCommandInSession!(`su - ${user}`, session));
        sessions.set(key, session);
      }
      const consoleTap = step.kind === 'ios' ? tapConsole(device) : null;
      for (const single of commands) {
        const prompt = promptBefore(devices.get(step.device) as Equipment, step, sessions.get(key));
        const machine = devices.get(step.device);
        const shellSession = sessions.get(key);
        if (machine instanceof LinuxMachine && shellSession !== undefined && /^(exit|logout)$/.test(single.trim())) {
          const left = machine.handleExitInSession(shellSession as LinuxShellSession);
          if (!left.inSu) sessions.delete(key);
          parts.push({ command: single, prompt, output: left.output });
          continue;
        }
        const played = machine instanceof LinuxMachine && shellSession !== undefined && step.typed !== undefined
          ? await settle(playInteraction(machine, shellSession as LinuxShellSession, single, step.typed))
          : null;
        const answer = played ?? await settle(device.executeCommandInSession !== undefined
          ? device.executeCommandInSession(single, shellSession, step.typed === undefined ? undefined : { typed: step.typed })
          : step.kind === 'ios' && step.typed !== undefined
            ? device.executeCommand(single, { passwordInput: step.typed, textInput: step.typed })
            : device.executeCommand(single));
        const output = [answer.replace(/\n$/, ''), ...(consoleTap?.drain() ?? [])].filter((text) => text !== '').join('\n');
        parts.push({ command: single, prompt, output });
      }
      consoleTap?.close();
    }
    const command = commands.join('\n');
    const output = stripAnsi(parts.map((part) => part.output).filter((text) => text !== '').join('\n'));
    for (const [name, pattern] of Object.entries(step.capture ?? {})) {
      const found = pattern.exec(output);
      if (found !== null) variables[name] = found[1];
    }
    records.push({
      step, command, output, parts,
      missing: step.expects.filter((pattern) => !pattern.test(output)).map(String),
      forbidden: (step.forbids ?? []).filter((pattern) => pattern.test(output)).map(String),
    });
  }
  return { records, variables };
}
