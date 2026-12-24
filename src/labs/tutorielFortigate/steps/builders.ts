import type { TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';

export const FORTIGATE = 'FGT-01';
export const ISP = 'R-ISP';

export const fortios = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}, device = FORTIGATE): TutorialStep =>
  ({ id, device, kind: 'fortios', input, expects, ...extra });

export const ios = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}, device = ISP): TutorialStep =>
  ({ id, device, kind: 'ios', input, expects, ...extra });

export const powershell = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ({ id, device, kind: 'powershell', input, expects, ...extra });

export const host = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  ({ id, device, user: 'root', kind: 'shell', input, expects, ...extra });
