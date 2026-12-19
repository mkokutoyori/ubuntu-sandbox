import type { InteractionRuntime, InteractionStep } from '@/shell/interaction/CommandInteraction';
import { ufwAnswerIsYes } from '../netfilter/UfwInit';
import { shellQuote } from './ShellWords';

export interface UfwPlannerDevice {
  ufwConfirmation?(args: string[]): string | null;
}

const SHELL_SYNTAX = /[|;&<>`$()]/;

export function ufwConfirmationSteps(
  commandLine: string, words: readonly string[], device: UfwPlannerDevice,
): InteractionStep[] | null {
  if (SHELL_SYNTAX.test(commandLine)) return null;
  const at = words.indexOf('ufw');
  if (at < 0) return null;
  const prefix = words.slice(0, at);
  const args = words.slice(at + 1);
  const prompt = device.ufwConfirmation?.([...args]) ?? null;
  if (prompt === null) return null;
  const lines = prompt.split('\n');
  const question = lines.pop() ?? '';
  const steps: InteractionStep[] = [];
  if (lines.length > 0) steps.push({ kind: 'output', lines });
  steps.push({ kind: 'text', prompt: question, allowEmpty: true, storeAs: 'ufw_answer' });
  steps.push({
    kind: 'run',
    run: async (rt: InteractionRuntime) => {
      if (!ufwAnswerIsYes(rt.values.get('ufw_answer') ?? '')) {
        rt.output('Aborted');
        return;
      }
      const result = await rt.exec([...prefix, 'ufw', '--force', ...args].map(shellQuote).join(' '));
      if (result) rt.output(result);
    },
  });
  return steps;
}
