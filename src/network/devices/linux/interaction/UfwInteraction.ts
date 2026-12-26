import type { InteractionStep } from '@/shell/interaction/CommandInteraction';
import { confirmedRerunSteps } from './ConfirmedRerun';

export interface UfwPlannerDevice {
  ufwConfirmation?(args: string[]): string | null;
}

const isYes = (answer: string): boolean => ['y', 'yes'].includes(answer.trim().toLowerCase());

export function ufwConfirmationSteps(
  commandLine: string, words: readonly string[], device: UfwPlannerDevice,
): InteractionStep[] | null {
  return confirmedRerunSteps(commandLine, words, 'ufw', (args) => {
    const prompt = device.ufwConfirmation?.([...args]) ?? null;
    if (prompt === null) return null;
    const at = args[0] === '--dry-run' ? 1 : 0;
    return { prompt, accepts: isYes, confirmedArgs: [...args.slice(0, at), '--force', ...args.slice(at)], refusal: 'Aborted', alreadyShown: false };
  });
}
