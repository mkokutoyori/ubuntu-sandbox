import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_CHAPTER_FOUR, PART_ONE_CHAPTER_THREE, PART_ONE_STEPS } from './partOne';
import {
  PART_TWO_CHAPTER_EIGHT, PART_TWO_CHAPTER_FIVE, PART_TWO_CHAPTER_NINE, PART_TWO_CHAPTER_SEVEN, PART_TWO_CHAPTER_SIX, PART_TWO_CHAPTER_TEN,
} from './partTwo';
import { PART_THREE_CHAPTER_ELEVEN, PART_THREE_CHAPTER_TWELVE, PART_THREE_CHAPTER_THIRTEEN, PART_THREE_CHAPTER_FOURTEEN } from './partThree';
import { PART_THREE_CHAPTER_FIFTEEN, PART_THREE_CHAPTER_SEVENTEEN, PART_THREE_CHAPTER_SIXTEEN } from './partThreeFirewall';
import { PART_FOUR_CHAPTER_EIGHTEEN, PART_FOUR_CHAPTER_NINETEEN } from './partFour';
import { PART_FOUR_CHAPTER_TWENTY } from './partFourServices';
import { PART_FOUR_CHAPTER_TWENTY_ONE } from './partFourPractice';
import { PART_SIX_STEPS } from './partSix';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_ONE_CHAPTER_THREE, ...PART_ONE_CHAPTER_FOUR,
  ...PART_TWO_CHAPTER_FIVE, ...PART_TWO_CHAPTER_SIX, ...PART_TWO_CHAPTER_SEVEN, ...PART_TWO_CHAPTER_EIGHT,
  ...PART_TWO_CHAPTER_NINE, ...PART_TWO_CHAPTER_TEN, ...PART_THREE_CHAPTER_ELEVEN, ...PART_THREE_CHAPTER_TWELVE,
  ...PART_THREE_CHAPTER_THIRTEEN, ...PART_THREE_CHAPTER_FOURTEEN,
  ...PART_THREE_CHAPTER_FIFTEEN, ...PART_THREE_CHAPTER_SIXTEEN, ...PART_THREE_CHAPTER_SEVENTEEN,
  ...PART_FOUR_CHAPTER_EIGHTEEN, ...PART_FOUR_CHAPTER_NINETEEN, ...PART_FOUR_CHAPTER_TWENTY, ...PART_FOUR_CHAPTER_TWENTY_ONE,
  ...PART_SIX_STEPS];

export const CHECKPOINT_LABS: ReadonlyArray<{ readonly file: string; readonly through: string }> = [
  { file: '10-fin-de-la-partie-2.json', through: 'ch10-contre-visite' },
  { file: '17-fin-de-la-partie-3.json', through: 'ch17-pirate-fin' },
  { file: '21-fin-de-la-partie-4.json', through: 'ch21-pirate' },
  { file: '26-fin-de-la-partie-6.json', through: 'ch26-retour' },
];

export function stepsThrough(stepId: string): readonly TutorialStep[] {
  const last = BOOK_STEPS.findIndex((step) => step.id === stepId);
  if (last < 0) throw new Error(`unknown step ${stepId}`);
  return BOOK_STEPS.slice(0, last + 1);
}
