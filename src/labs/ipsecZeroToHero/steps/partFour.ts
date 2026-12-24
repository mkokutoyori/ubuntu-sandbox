import type { TutorialStep } from '@/labs/tutorial/engine';
import { TROUBLESHOOTING_METHOD } from './partFour/method';
import { PHASE_ONE_DOES_NOT_COME_UP } from './partFour/phaseOne';

const READING_PAUSE_MS = 20_000;

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  ...TROUBLESHOOTING_METHOD, ...PHASE_ONE_DOES_NOT_COME_UP,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
