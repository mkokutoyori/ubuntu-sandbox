import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS } from './partFour';
import { PART_FIVE_STEPS } from './partFive';
import { PART_SIX_STEPS } from './partSix';
import { PART_SEVEN_STEPS } from './partSeven';
import { PART_EIGHT_STEPS } from './partEight';
import { PART_EIGHT_SEQUEL_STEPS } from './partEightSequel';

export const BOOK_STEPS: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_TWO_STEPS, ...PART_THREE_STEPS, ...PART_FOUR_STEPS, ...PART_FIVE_STEPS, ...PART_SIX_STEPS, ...PART_SEVEN_STEPS, ...PART_EIGHT_STEPS, ...PART_EIGHT_SEQUEL_STEPS];

export const DEPARTURE_LAB = '00-fruitiere.json';

export interface CheckpointLab {
  readonly file: string;
  readonly through: string;
}

export const CHECKPOINT_LABS: readonly CheckpointLab[] = [
  { file: '16-confiance.json', through: 'ch16-magasin' },
  { file: '22-boutique-en-https.json', through: 'ch22-nettoyer' },
  { file: '26-cle-volee.json', through: 'ch26-retour' },
  { file: '33-routeurs.json', through: 'ch33-journal' },
  { file: '34-autorite-windows.json', through: 'ch34-verifier' },
  { file: '37-renouvellement.json', through: 'ch37-seuil' },
  { file: '43-nouvelle-emettrice.json', through: 'ch43-blanche-apres' },
];
