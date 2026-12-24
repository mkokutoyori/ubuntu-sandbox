import type { TutorialStep } from '@/labs/tutorial/engine';
import { BRULERIE } from '../plan';
import { ios } from './builders';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS } from './partFour';
import { PART_FIVE_STEPS } from './partFive';

export const DEPARTURE_LAB = '00-brulerie.json';

export const CONSOLES_REOPENED: readonly TutorialStep[] = [BRULERIE.router.name, 'SW-BUREAU', 'SW-SERVEURS']
  .map((device) => ios(`reprise-${device.toLowerCase()}`, device, 'enable', [/^$/m]));

export interface BookPart {
  readonly from: string;
  readonly steps: readonly TutorialStep[];
  readonly leaves?: string;
}

export const BOOK_PARTS: readonly BookPart[] = [
  { from: DEPARTURE_LAB, steps: PART_ONE_STEPS, leaves: '07-fin-de-la-partie-1.json' },
  { from: '07-fin-de-la-partie-1.json', steps: PART_TWO_STEPS, leaves: '12-fin-de-la-partie-2.json' },
  { from: '12-fin-de-la-partie-2.json', steps: PART_THREE_STEPS, leaves: '17-fin-de-la-partie-3.json' },
  { from: '17-fin-de-la-partie-3.json', steps: PART_FOUR_STEPS, leaves: '22-fin-de-la-partie-4.json' },
  { from: '22-fin-de-la-partie-4.json', steps: PART_FIVE_STEPS },
];

export const BOOK_STEPS: readonly TutorialStep[] = BOOK_PARTS.flatMap(({ steps }) => steps);
