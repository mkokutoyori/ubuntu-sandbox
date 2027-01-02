import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_FIVE_STEPS, SECOND_OPERATOR_STEPS } from './partFive';
import { PART_FOUR_STEPS } from './partFour';
import { PART_ONE_STEPS } from './partOne';
import { PART_THREE_STEPS } from './partThree';
import { PART_TWO_STEPS } from './partTwo';

export interface BookPart {
  readonly name: string;
  readonly steps: readonly TutorialStep[];
  readonly snapshot: string;
}

export const DEPARTURE_LAB = '00-depart.json';

export const BOOK_PARTS: readonly BookPart[] = [
  { name: 'partie-1', steps: PART_ONE_STEPS, snapshot: '01-fin-partie-1.json' },
  { name: 'partie-2', steps: PART_TWO_STEPS, snapshot: '02-fin-partie-2.json' },
  { name: 'partie-3', steps: PART_THREE_STEPS, snapshot: '03-fin-partie-3.json' },
  { name: 'partie-4', steps: PART_FOUR_STEPS, snapshot: '04-fin-partie-4.json' },
  { name: 'les deux operateurs', steps: SECOND_OPERATOR_STEPS, snapshot: '05-deux-operateurs.json' },
  { name: 'partie-5', steps: PART_FIVE_STEPS, snapshot: '06-fin-partie-5.json' },
];

export const BOOK_STEPS: readonly TutorialStep[] = BOOK_PARTS.flatMap((part) => part.steps);
