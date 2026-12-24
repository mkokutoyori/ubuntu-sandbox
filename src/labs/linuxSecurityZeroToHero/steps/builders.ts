import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { linux } from '@/labs/syslogZeroToHero/steps/builders';

export { linux, ios, powershell, administrator } from '@/labs/syslogZeroToHero/steps/builders';

export const linuxAs = (user: string, id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ({ ...linux(id, device, input, expects, extra), user });

export const dotted = (address: string): string => address.replace(/\./g, '\\.');
