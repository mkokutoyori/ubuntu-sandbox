import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';

export interface RmDryRun {
  readonly interleaved: string;
  readonly questions: ReadonlyArray<{ readonly offset: number; readonly text: string }>;
}

export interface RmPlannerDevice {
  rmQuestions?(args: string[], answers: readonly string[]): RmDryRun | null;
  typeAheadOnTerminal?(lines: readonly string[]): void;
}

const SHELL_SYNTAX = /[|;&<>`$(){}~]/;
const QUOTING = /['"\\]/;
const GLOB = /[*?[]/;

export function rmInteractionSteps(commandLine: string, words: readonly string[], device: RmPlannerDevice): InteractionStep[] | null {
  if (SHELL_SYNTAX.test(commandLine) || (QUOTING.test(commandLine) && GLOB.test(commandLine)) || words[0] !== 'rm') return null;
  const args = [...words.slice(1)];
  const first = device.rmQuestions?.(args, []) ?? null;
  if (first === null || first.questions.length === 0 || device.typeAheadOnTerminal === undefined) return null;
  const answers: string[] = [];
  let shown = 0;
  let pending: string | null = null;
  const show = (rt: InteractionRuntime, text: string): void => {
    const trimmed = text.replace(/\n$/, '');
    if (trimmed !== '') rt.output(trimmed);
  };
  const question: InteractionStep = {
    kind: 'text',
    get prompt(): string { return pending ?? ''; },
    allowEmpty: true,
    storeAs: 'rm_answer',
  };
  return [
    { kind: 'label', name: 'rm-ask' },
    {
      kind: 'run',
      run: async (rt) => {
        const dry = device.rmQuestions?.(args, answers) ?? null;
        const next = dry?.questions[answers.length];
        if (dry === null || next === undefined) { pending = null; return; }
        show(rt, dry.interleaved.slice(shown, next.offset));
        shown = next.offset + next.text.length;
        pending = next.text;
      },
    },
    { kind: 'branch', to: () => (pending === null ? 'rm-run' : null) },
    question,
    { kind: 'run', run: async (rt) => { answers.push(rt.values.get('rm_answer') ?? ''); } },
    { kind: 'branch', to: () => 'rm-ask' },
    { kind: 'label', name: 'rm-run' },
    {
      kind: 'run',
      run: async (rt) => {
        const dry = device.rmQuestions?.(args, answers) ?? null;
        const before = dry === null ? '' : dry.interleaved.slice(0, shown);
        device.typeAheadOnTerminal?.(answers);
        const result = await rt.exec(commandLine);
        show(rt, before !== '' && result.startsWith(before) ? result.slice(before.length) : result);
      },
    },
  ];
}
