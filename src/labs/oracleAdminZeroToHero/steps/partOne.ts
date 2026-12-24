import type { TutorialStep } from '@/labs/tutorial/engine';
import { oracleStepBuilders } from '@/labs/tutorial/oracleSteps';
import { HOSTS } from '../plan';

const ORA = HOSTS.oracle.device;
const { oracle } = oracleStepBuilders(ORA);

export const PART_ONE_STEPS: readonly TutorialStep[] = [
  oracle('avant-propos-invite', ORA, 'hostname', [/^srv-ora$/m]),
];
