import type { TutorialStep } from '@/labs/tutorial/engine';
import { ARPEGE_DEVICES, ARPEGE_DOMAIN_DEVICES } from '../plan';
import { PART_ONE_CHAPTER_FOUR, PART_ONE_CHAPTER_THREE, PART_ONE_STEPS } from './partOne';
import {
  PART_TWO_CHAPTER_EIGHT, PART_TWO_CHAPTER_FIVE, PART_TWO_CHAPTER_NINE, PART_TWO_CHAPTER_SEVEN, PART_TWO_CHAPTER_SIX, PART_TWO_CHAPTER_TEN,
} from './partTwo';
import { PART_THREE_CHAPTER_ELEVEN, PART_THREE_CHAPTER_TWELVE, PART_THREE_CHAPTER_THIRTEEN, PART_THREE_CHAPTER_FOURTEEN } from './partThree';
import { PART_THREE_CHAPTER_FIFTEEN, PART_THREE_CHAPTER_SEVENTEEN, PART_THREE_CHAPTER_SIXTEEN } from './partThreeFirewall';
import { PART_FOUR_CHAPTER_EIGHTEEN, PART_FOUR_CHAPTER_NINETEEN } from './partFour';
import { PART_FOUR_CHAPTER_TWENTY } from './partFourServices';
import { PART_FOUR_CHAPTER_TWENTY_ONE } from './partFourPractice';
import { PART_FIVE_CHAPTER_TWENTY_THREE, PART_FIVE_CHAPTER_TWENTY_TWO } from './partFive';
import { PART_SIX_STEPS } from './partSix';
import {
  PART_SEVEN_CHAPTER_THIRTY, PART_SEVEN_CHAPTER_THIRTY_ONE, PART_SEVEN_CHAPTER_TWENTY_EIGHT, PART_SEVEN_CHAPTER_TWENTY_NINE, PART_SEVEN_CHAPTER_TWENTY_SEVEN,
} from './partSeven';
import { PART_EIGHT_CHAPTER_THIRTY_FOUR, PART_EIGHT_CHAPTER_THIRTY_THREE, PART_EIGHT_CHAPTER_THIRTY_TWO } from './partEight';
import { PART_NINE_CHAPTER_THIRTY_FIVE, PART_NINE_CHAPTER_THIRTY_SEVEN, PART_NINE_CHAPTER_THIRTY_SIX } from './partNine';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_ONE_CHAPTER_THREE, ...PART_ONE_CHAPTER_FOUR,
  ...PART_TWO_CHAPTER_FIVE, ...PART_TWO_CHAPTER_SIX, ...PART_TWO_CHAPTER_SEVEN, ...PART_TWO_CHAPTER_EIGHT,
  ...PART_TWO_CHAPTER_NINE, ...PART_TWO_CHAPTER_TEN, ...PART_THREE_CHAPTER_ELEVEN, ...PART_THREE_CHAPTER_TWELVE,
  ...PART_THREE_CHAPTER_THIRTEEN, ...PART_THREE_CHAPTER_FOURTEEN,
  ...PART_THREE_CHAPTER_FIFTEEN, ...PART_THREE_CHAPTER_SIXTEEN, ...PART_THREE_CHAPTER_SEVENTEEN,
  ...PART_FOUR_CHAPTER_EIGHTEEN, ...PART_FOUR_CHAPTER_NINETEEN, ...PART_FOUR_CHAPTER_TWENTY, ...PART_FOUR_CHAPTER_TWENTY_ONE,
  ...PART_FIVE_CHAPTER_TWENTY_TWO, ...PART_FIVE_CHAPTER_TWENTY_THREE, ...PART_SIX_STEPS,
  ...PART_SEVEN_CHAPTER_TWENTY_SEVEN, ...PART_SEVEN_CHAPTER_TWENTY_EIGHT, ...PART_SEVEN_CHAPTER_TWENTY_NINE, ...PART_SEVEN_CHAPTER_THIRTY,
  ...PART_SEVEN_CHAPTER_THIRTY_ONE, ...PART_EIGHT_CHAPTER_THIRTY_TWO,
  ...PART_EIGHT_CHAPTER_THIRTY_THREE, ...PART_EIGHT_CHAPTER_THIRTY_FOUR,
  ...PART_NINE_CHAPTER_THIRTY_FIVE, ...PART_NINE_CHAPTER_THIRTY_SIX, ...PART_NINE_CHAPTER_THIRTY_SEVEN];

export interface BookSegment {
  readonly from: string;
  readonly through: string;
  readonly leaves: string | null;
  readonly devices: readonly string[];
}

const LAST_STEP = BOOK_STEPS[BOOK_STEPS.length - 1].id;

export const BOOK_SEGMENTS: readonly BookSegment[] = [
  { from: '00-cabinet.json', through: 'ch10-contre-visite', leaves: '10-fin-de-la-partie-2.json', devices: ARPEGE_DEVICES },
  { from: '10-fin-de-la-partie-2.json', through: 'ch17-pirate-fin', leaves: '17-fin-de-la-partie-3.json', devices: ARPEGE_DEVICES },
  { from: '17-fin-de-la-partie-3.json', through: 'ch21-pirate', leaves: '21-fin-de-la-partie-4.json', devices: ARPEGE_DEVICES },
  { from: '21-fin-de-la-partie-4.json', through: 'ch26-retour', leaves: '26-fin-de-la-partie-6.json', devices: ARPEGE_DEVICES },
  { from: '26-fin-de-la-partie-6.json', through: 'ch31-pirate', leaves: '31-fin-de-la-partie-7.json', devices: ARPEGE_DOMAIN_DEVICES },
  { from: '31-fin-de-la-partie-7.json', through: 'ch34-pirate', leaves: '34-fin-de-la-partie-8.json', devices: ARPEGE_DOMAIN_DEVICES },
  { from: '34-fin-de-la-partie-8.json', through: LAST_STEP, leaves: null, devices: ARPEGE_DOMAIN_DEVICES },
];

function positionOf(stepId: string): number {
  const position = BOOK_STEPS.findIndex((step) => step.id === stepId);
  if (position < 0) throw new Error(`unknown step ${stepId}`);
  return position;
}

export function stepsOfSegment({ from, through }: BookSegment): readonly TutorialStep[] {
  const previous = BOOK_SEGMENTS.find(({ leaves }) => leaves === from);
  return BOOK_STEPS.slice(previous === undefined ? 0 : positionOf(previous.through) + 1, positionOf(through) + 1);
}
