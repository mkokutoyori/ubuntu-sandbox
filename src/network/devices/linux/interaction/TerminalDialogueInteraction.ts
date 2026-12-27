import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { ASKING_TOOLS, type AskingTool } from '../shadow/ShadowTools';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/keygen/KeygenTypes';

export type TerminalProgram = (terminal: SshKeygenTerminal) => Promise<unknown>;

export interface TerminalPlannerDevice {
  rsyncOnTerminal?(args: readonly string[]): TerminalProgram | null;
  sshAddOnTerminal?(args: readonly string[]): TerminalProgram | null;
  updateAlternativesOnTerminal?(args: readonly string[], asRoot: boolean): TerminalProgram;
  loginOnTerminal?(args: readonly string[]): { readonly program: TerminalProgram; readonly shellLine: () => string | null } | null;
  shadowToolOnTerminal?(name: AskingTool, args: readonly string[], asRoot: boolean): TerminalProgram;
}

const SHELL_SYNTAX = /[|;&<>`$(){}*?]/;

interface Question { readonly prompt: string; readonly hidden: boolean }

class TerminalDialogue {
  private shown: string[] = [];
  private question: Question | null = null;
  private answerQuestion: ((answer: string) => void) | null = null;
  private wake: () => void = () => undefined;
  private running = false;

  constructor(private readonly program: TerminalProgram) {}

  get prompt(): string | null { return this.question?.prompt ?? null; }
  get isHidden(): boolean { return this.question?.hidden === true; }

  takeShown(): string { return this.shown.splice(0).join('\n'); }

  async untilQuestion(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const reached = new Promise<void>((resolve) => { this.wake = resolve; });
    void this.program({
      print: (line) => { this.shown.push(line); },
      ask: (prompt, hidden) => {
        this.question = { prompt, hidden };
        const answered = new Promise<string>((resolve) => { this.answerQuestion = resolve; });
        this.wake();
        return answered;
      },
    }).then(() => this.wake());
    await reached;
  }

  async answer(text: string): Promise<void> {
    const reached = new Promise<void>((resolve) => { this.wake = resolve; });
    this.question = null;
    this.answerQuestion?.(text);
    await reached;
  }
}

function dialogueSteps(program: TerminalProgram): InteractionStep[] {
  const dialogue = new TerminalDialogue(program);
  const show = (rt: InteractionRuntime): void => {
    const shown = dialogue.takeShown();
    if (shown !== '') rt.output(shown);
  };
  return [
    { kind: 'run', run: async (rt) => { await dialogue.untilQuestion(); show(rt); } },
    { kind: 'label', name: 'dialogue-ask' },
    { kind: 'branch', to: () => (dialogue.prompt === null ? 'dialogue-end' : dialogue.isHidden ? 'dialogue-secret' : null) },
    { kind: 'text', get prompt(): string { return dialogue.prompt ?? ''; }, storeAs: 'dialogue_answer', allowEmpty: true },
    { kind: 'branch', to: () => 'dialogue-answer' },
    { kind: 'label', name: 'dialogue-secret' },
    { kind: 'password', get prompt(): string { return dialogue.prompt ?? ''; }, storeAs: 'dialogue_answer' },
    { kind: 'label', name: 'dialogue-answer' },
    { kind: 'run', run: async (rt) => { await dialogue.answer(rt.values.get('dialogue_answer') ?? ''); show(rt); } },
    { kind: 'branch', to: () => 'dialogue-ask' },
    { kind: 'label', name: 'dialogue-end' },
  ];
}

export function sshAddSteps(commandLine: string, words: readonly string[], device: TerminalPlannerDevice): InteractionStep[] | null {
  if (words[0] !== 'ssh-add' || SHELL_SYNTAX.test(commandLine)) return null;
  const program = device.sshAddOnTerminal?.(words.slice(1)) ?? null;
  return program === null ? null : dialogueSteps(program);
}

export function rsyncSteps(commandLine: string, words: readonly string[], device: TerminalPlannerDevice): InteractionStep[] | null {
  if (words[0] !== 'rsync' || SHELL_SYNTAX.test(commandLine)) return null;
  const program = device.rsyncOnTerminal?.(words.slice(1)) ?? null;
  return program === null ? null : dialogueSteps(program);
}

function loginSteps(commandLine: string, args: readonly string[], device: TerminalPlannerDevice): InteractionStep[] | null {
  const login = device.loginOnTerminal?.(args) ?? null;
  if (login === null) return null;
  const elevation = commandLine.startsWith('sudo ') ? 'sudo ' : '';
  return [...dialogueSteps(login.program), {
    kind: 'run',
    run: async (rt) => {
      const line = login.shellLine();
      const shown = line === null ? '' : await rt.exec(`${elevation}${line}`);
      if (shown !== '') rt.output(shown);
    },
  }];
}

export function shadowToolSteps(commandLine: string, words: readonly string[], asRoot: boolean, device: TerminalPlannerDevice): InteractionStep[] | null {
  const [name, ...args] = words;
  if (name === 'update-alternatives' && args.some((word) => word === '--config' || word === '--all') && !SHELL_SYNTAX.test(commandLine)) {
    const program = device.updateAlternativesOnTerminal?.(args, asRoot);
    return program === undefined ? null : dialogueSteps(program);
  }
  if (name === 'login') return asRoot && !SHELL_SYNTAX.test(commandLine) ? loginSteps(commandLine, args, device) : null;
  const tool = ASKING_TOOLS.find((asking) => asking === name);
  if (tool === undefined || device.shadowToolOnTerminal === undefined || SHELL_SYNTAX.test(commandLine)) return null;
  return dialogueSteps(device.shadowToolOnTerminal(tool, args, asRoot));
}
