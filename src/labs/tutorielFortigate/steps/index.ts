import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';

export interface BookPart {
  readonly name: string;
  readonly steps: readonly TutorialStep[];
  readonly snapshot: string;
}

export const BOOK_PARTS: readonly BookPart[] = [
  { name: 'partie-1', steps: PART_ONE_STEPS, snapshot: '01-reseau-de-base.json' },
  { name: 'partie-2', steps: PART_TWO_STEPS, snapshot: '02-politiques-et-nat.json' },
  { name: 'partie-3', steps: PART_THREE_STEPS, snapshot: '03-services-et-inspection.json' },
];

export const BOOK_STEPS: readonly TutorialStep[] = BOOK_PARTS.flatMap((part) => part.steps);
