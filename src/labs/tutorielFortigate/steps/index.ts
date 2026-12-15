import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';

export interface BookPart {
  readonly name: string;
  readonly steps: readonly TutorialStep[];
  readonly snapshot: string;
}

export const BOOK_PARTS: readonly BookPart[] = [
  { name: 'partie-1', steps: PART_ONE_STEPS, snapshot: '01-reseau-de-base.json' },
];

export const BOOK_STEPS: readonly TutorialStep[] = BOOK_PARTS.flatMap((part) => part.steps);
