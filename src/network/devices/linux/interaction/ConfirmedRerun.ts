import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { shellQuote } from './ShellWords';

export interface Confirmation {
  readonly prompt: string;
  readonly accepts: (answer: string) => boolean;
  readonly confirmedArgs: readonly string[];
  readonly refusal: string;
  readonly alreadyShown: boolean;
}

const SHELL_SYNTAX = /[|;&<>`$()]/;

export function confirmedRerunSteps(
  commandLine: string, words: readonly string[], command: string,
  confirmationFor: (args: string[]) => Confirmation | null,
): InteractionStep[] | null {
  if (SHELL_SYNTAX.test(commandLine)) return null;
  const at = words.indexOf(command);
  if (at < 0) return null;
  const prefix = words.slice(0, at);
  const confirmation = confirmationFor([...words.slice(at + 1)]);
  if (confirmation === null) return null;
  const lines = confirmation.prompt.split('\n');
  const question = lines.pop() ?? '';
  const steps: InteractionStep[] = [];
  if (lines.length > 0) steps.push({ kind: 'output', lines });
  steps.push({ kind: 'text', prompt: question, allowEmpty: true, storeAs: `${command}_answer` });
  steps.push({
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      if (!confirmation.accepts(rt.values.get(`${command}_answer`) ?? '')) {
        rt.output(confirmation.refusal);
        return;
      }
      const result = await rt.exec([...prefix, command, ...confirmation.confirmedArgs].map(shellQuote).join(' '));
      const shown = lines.join('\n');
      const rest = confirmation.alreadyShown && result.startsWith(shown) ? result.slice(shown.length).replace(/^\n/, '') : result;
      if (rest) rt.output(rest);
    },
  });
  return steps;
}
