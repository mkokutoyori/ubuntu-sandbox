import type { TutorialStep } from '@/labs/tutorial/engine';
import { HARDENING } from './partFour/hardening';
import { TROUBLESHOOTING_METHOD } from './partFour/method';
import { AUDIT } from './partFour/audit';
import { FULL_DAY } from './partFour/fullDay';
import { UP_BUT_NOTHING_PASSES } from './partFour/dataPlane';
import { PHASE_ONE_DOES_NOT_COME_UP } from './partFour/phaseOne';

const READING_PAUSE_MS = 20_000;

export const PART_FOUR_STEPS: readonly TutorialStep[] = [
  ...TROUBLESHOOTING_METHOD, ...PHASE_ONE_DOES_NOT_COME_UP, ...UP_BUT_NOTHING_PASSES, ...HARDENING, ...AUDIT, ...FULL_DAY,
].map((step) => ({ advanceMs: READING_PAUSE_MS, ...step }));
