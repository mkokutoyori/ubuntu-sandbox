import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS];

export const CHECKPOINT_LABS: ReadonlyArray<{ readonly file: string; readonly through: string }> = [];

export function stepsThrough(stepId: string): readonly TutorialStep[] {
  const last = BOOK_STEPS.findIndex((step) => step.id === stepId);
  if (last < 0) throw new Error(`unknown step ${stepId}`);
  return BOOK_STEPS.slice(0, last + 1);
}
