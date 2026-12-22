import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_TWO_STEPS, ...PART_THREE_STEPS];
