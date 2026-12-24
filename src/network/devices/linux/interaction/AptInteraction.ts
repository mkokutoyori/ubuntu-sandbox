import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import { confirmedRerunSteps } from './ConfirmedRerun';
import { aptAnswerIsYes } from '../packages/AptUpgrade';

export interface AptPlannerDevice {
  aptConfirmation?(args: string[]): string | null;
}

export function aptConfirmationSteps(
  commandLine: string, words: readonly string[], command: 'apt' | 'apt-get', device: AptPlannerDevice,
): InteractionStep[] | null {
  return confirmedRerunSteps(commandLine, words, command, (args) => {
    const prompt = device.aptConfirmation?.([...args]) ?? null;
    return prompt === null ? null : {
      prompt, accepts: aptAnswerIsYes, confirmedArgs: ['-y', ...args], refusal: 'Abort.', alreadyShown: true,
    };
  });
}
