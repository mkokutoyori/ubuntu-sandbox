import type { TutorialStep } from '@/labs/tutorial/engine';
import { STARTING_LAB } from './plan';
import { PART_ONE_STEPS } from './steps/partOne';
import { PART_TWO_STEPS } from './steps/partTwo';
import { PART_THREE_STEPS } from './steps/partThree';
import { PART_FOUR_STEPS } from './steps/partFour';
import { PART_FIVE_STEPS } from './steps/partFive';
import { PART_SIX_STEPS } from './steps/partSix';
import { PART_SEVEN_STEPS } from './steps/partSeven';

export interface BookPart {
  readonly name: string;
  readonly lab: string;
  readonly steps: readonly TutorialStep[];
  readonly leaves?: string;
}

export const BOOK_PARTS: readonly BookPart[] = [
  { name: 'part 1', lab: STARTING_LAB, steps: PART_ONE_STEPS },
  { name: 'part 2', lab: STARTING_LAB, steps: PART_TWO_STEPS },
  { name: 'part 3', lab: STARTING_LAB, steps: PART_THREE_STEPS },
  { name: 'part 4', lab: STARTING_LAB, steps: PART_FOUR_STEPS, leaves: '04-comptes-en-ordre.json' },
  { name: 'part 5', lab: '04-comptes-en-ordre.json', steps: PART_FIVE_STEPS, leaves: '05-donnees-protegees.json' },
  { name: 'part 6', lab: '05-donnees-protegees.json', steps: PART_SIX_STEPS, leaves: '06-portes-fermees.json' },
  { name: 'part 7', lab: '06-portes-fermees.json', steps: PART_SEVEN_STEPS },
];
