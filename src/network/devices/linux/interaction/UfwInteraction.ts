import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import { ufwAnswerIsYes } from '../netfilter/UfwInit';
import { confirmedRerunSteps } from './ConfirmedRerun';

export interface UfwPlannerDevice {
  ufwConfirmation?(args: string[]): string | null;
}

export function ufwConfirmationSteps(
  commandLine: string, words: readonly string[], device: UfwPlannerDevice,
): InteractionStep[] | null {
  return confirmedRerunSteps(commandLine, words, 'ufw', (args) => {
    const prompt = device.ufwConfirmation?.([...args]) ?? null;
    return prompt === null ? null : {
      prompt, accepts: ufwAnswerIsYes, confirmedArgs: ['--force', ...args], refusal: 'Aborted', alreadyShown: false,
    };
  });
}
