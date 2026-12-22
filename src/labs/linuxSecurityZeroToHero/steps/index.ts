import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS } from './partFour';
import { PART_FIVE_STEPS } from './partFive';
import { PART_SIX_STEPS } from './partSix';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_TWO_STEPS, ...PART_THREE_STEPS, ...PART_FOUR_STEPS, ...PART_FIVE_STEPS, ...PART_SIX_STEPS];

export const CHECKPOINT_LABS: ReadonlyArray<{ readonly file: string; readonly through: string }> = [
  { file: '09-comptes-en-ordre.json', through: 'ch09-umask-julien' },
  { file: '14-porte-blindee.json', through: 'ch14-bilan' },
  { file: '19-clinique-verrouillee.json', through: 'ch19-bilan' },
  { file: '23-surface-reduite.json', through: 'ch23-bilan' },
];

export function stepsThrough(stepId: string): readonly TutorialStep[] {
  const last = BOOK_STEPS.findIndex((step) => step.id === stepId);
  if (last < 0) throw new Error(`unknown step ${stepId}`);
  return BOOK_STEPS.slice(0, last + 1);
}
