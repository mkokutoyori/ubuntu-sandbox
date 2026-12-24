import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';
import { administrator, linux, powershell } from '@/labs/syslogZeroToHero/steps/builders';

export { administrator, ios, linux, powershell } from '@/labs/syslogZeroToHero/steps/builders';

export const server = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  administrator(id, 'SRV-ARPEGE', input, expects, extra);

export const serverAs = (id: string, user: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ({ id, device: 'SRV-ARPEGE', user, kind: 'powershell', input, expects, ...extra });

export const attacker = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  linux(id, 'PC-PIRATE', input, expects, extra);

export const attackerAs = (id: string, user: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ({ id, device: 'PC-PIRATE', user, kind: 'shell', input, expects, ...extra });

export const dotted = (address: string): string => address.replace(/\./g, '\\.');
