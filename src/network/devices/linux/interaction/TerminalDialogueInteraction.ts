import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import type { SshKeygenTerminal } from '@/network/protocols/ssh/keygen/KeygenTypes';

export type TerminalProgram = (terminal: SshKeygenTerminal) => Promise<unknown>;

export interface TerminalPlannerDevice {
  sshAddOnTerminal?(args: readonly string[]): TerminalProgram | null;
}

const SHELL_SYNTAX = /[|;&<>`$(){}*?]/;

class TerminalDialogue {
  private shown: string[] = [];
  private question: string | null = null;
  private answerQuestion: ((answer: string) => void) | null = null;
  private wake: () => void = () => undefined;
  private running = false;

  constructor(private readonly program: TerminalProgram) {}

  get prompt(): string | null { return this.question; }

  takeShown(): string { return this.shown.splice(0).join('\n'); }

  async untilQuestion(): Promise<void> {
    if (this.running) return;
    this.running = true;
    const reached = new Promise<void>((resolve) => { this.wake = resolve; });
    void this.program({
      print: (line) => { this.shown.push(line); },
      ask: (prompt) => {
        this.question = prompt;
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
    { kind: 'branch', to: () => (dialogue.prompt === null ? 'dialogue-end' : null) },
    { kind: 'password', get prompt(): string { return dialogue.prompt ?? ''; }, storeAs: 'dialogue_answer' },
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
