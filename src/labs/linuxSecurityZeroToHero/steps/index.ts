import type { TutorialStep } from '@/labs/tutorial/engine';
import { PART_ONE_STEPS } from './partOne';
import { PART_TWO_STEPS } from './partTwo';
import { PART_THREE_STEPS } from './partThree';
import { PART_FOUR_STEPS } from './partFour';
import { PART_FIVE_STEPS } from './partFive';
import { PART_SIX_STEPS } from './partSix';
import { PART_SEVEN_STEPS } from './partSeven';
import { INCIDENT_SCENE, PART_EIGHT_STEPS } from './partEight';
import { PART_NINE_STEPS } from './partNine';
import { CLINIC_DEVICES, TELEWORK_DEVICES } from '../plan';
import { addTelework } from '../telework';

const STEPS_BEFORE_THE_INCIDENT: readonly TutorialStep[] = [...PART_ONE_STEPS, ...PART_TWO_STEPS, ...PART_THREE_STEPS, ...PART_FOUR_STEPS, ...PART_FIVE_STEPS, ...PART_SIX_STEPS, ...PART_SEVEN_STEPS];

export const BOOK_STEPS: readonly TutorialStep[] = [...STEPS_BEFORE_THE_INCIDENT, ...PART_EIGHT_STEPS, ...PART_NINE_STEPS];

export const REPLAYED_STEPS: readonly TutorialStep[] = [...STEPS_BEFORE_THE_INCIDENT, ...INCIDENT_SCENE, ...PART_EIGHT_STEPS];

const DEPARTURE_LAB = '00-clinique.json';
const TELEWORK_LAB = '30-teletravail.json';

export const REPLAYS: ReadonlyArray<{ readonly lab: string; readonly steps: readonly TutorialStep[] }> = [
  { lab: DEPARTURE_LAB, steps: REPLAYED_STEPS },
  { lab: TELEWORK_LAB, steps: PART_NINE_STEPS },
];

export interface CheckpointLab {
  readonly file: string;
  readonly from: string;
  readonly through: string;
  readonly devices: readonly string[];
  readonly extend?: () => Promise<unknown>;
}

const TELEWORK_LAB_DEVICES = [...CLINIC_DEVICES, ...TELEWORK_DEVICES];

const clinicAt = (file: string, through: string): CheckpointLab => ({ file, from: DEPARTURE_LAB, through, devices: CLINIC_DEVICES });

export const CHECKPOINT_LABS: readonly CheckpointLab[] = [
  clinicAt('09-comptes-en-ordre.json', 'ch09-umask-julien'),
  clinicAt('14-porte-blindee.json', 'ch14-bilan'),
  clinicAt('19-clinique-verrouillee.json', 'ch19-bilan'),
  clinicAt('23-surface-reduite.json', 'ch23-bilan'),
  clinicAt('25-clinique-chiffree.json', 'ch25-bilan'),
  clinicAt('28-coffre-et-boite-noire.json', 'ch28-bilan'),
  clinicAt('29-vendredi-soir.json', 'scene-racine'),
  { file: TELEWORK_LAB, from: DEPARTURE_LAB, through: 'ch29-bilan', devices: TELEWORK_LAB_DEVICES, extend: addTelework },
  { file: '35-portable-vole.json', from: TELEWORK_LAB, through: 'ch34-coffre', devices: TELEWORK_LAB_DEVICES },
];

export function stepsThrough({ from, through }: CheckpointLab): readonly TutorialStep[] {
  const steps = REPLAYS.find(({ lab }) => lab === from)?.steps ?? [];
  const last = steps.findIndex((step) => step.id === through);
  if (last < 0) throw new Error(`unknown step ${through}`);
  return steps.slice(0, last + 1);
}
