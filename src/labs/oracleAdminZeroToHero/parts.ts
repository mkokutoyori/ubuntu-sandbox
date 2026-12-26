import type { TutorialStep } from '@/labs/tutorial/engine';
import { chapterLab } from './plan';
import { PART_ONE_STEPS } from './steps/partOne';
import { PART_TWO_STEPS } from './steps/partTwo';
import { PART_THREE_STEPS } from './steps/partThree';
import { PART_FOUR_STEPS } from './steps/partFour';
import { PART_FIVE_STEPS } from './steps/partFive';
import { PART_SIX_STEPS } from './steps/partSix';
import { PART_SEVEN_STEPS } from './steps/partSeven';

export interface BookPart {
  readonly number: number;
  readonly opens: number;
  readonly startsFromScratch: boolean;
  readonly steps: readonly TutorialStep[];
}

export interface BookChapter {
  readonly number: number;
  readonly part: number;
  readonly lab: string;
  readonly startsFromScratch: boolean;
  readonly steps: readonly TutorialStep[];
}

export const BOOK_PARTS: readonly BookPart[] = [
  { number: 1, opens: 1, startsFromScratch: true, steps: PART_ONE_STEPS },
  { number: 2, opens: 8, startsFromScratch: true, steps: PART_TWO_STEPS },
  { number: 3, opens: 17, startsFromScratch: true, steps: PART_THREE_STEPS },
  { number: 4, opens: 23, startsFromScratch: true, steps: PART_FOUR_STEPS },
  { number: 5, opens: 31, startsFromScratch: false, steps: PART_FIVE_STEPS },
  { number: 6, opens: 37, startsFromScratch: false, steps: PART_SIX_STEPS },
  { number: 7, opens: 41, startsFromScratch: false, steps: PART_SEVEN_STEPS },
];

const chapterOf = (part: BookPart, step: TutorialStep): number => Number(/^ch(\d+)-/.exec(step.id)?.[1] ?? part.opens);

function chaptersOf(part: BookPart): BookChapter[] {
  if (part.steps.length === 0) return [];
  const last = Math.max(...part.steps.map((step) => chapterOf(part, step)));
  return Array.from({ length: last - part.opens + 1 }, (_, index) => part.opens + index).map((number) => ({
    number,
    part: part.number,
    lab: chapterLab(number),
    startsFromScratch: part.startsFromScratch && number === part.opens,
    steps: part.steps.filter((step) => chapterOf(part, step) === number),
  }));
}

export const BOOK_CHAPTERS: readonly BookChapter[] = BOOK_PARTS.flatMap(chaptersOf);
