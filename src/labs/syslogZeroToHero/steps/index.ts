import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS } from './partFour';
import { PART_FIVE_STEPS } from './partFive';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_TWO_STEPS, ...PART_THREE_STEPS, ...PART_FOUR_STEPS, ...PART_FIVE_STEPS];
