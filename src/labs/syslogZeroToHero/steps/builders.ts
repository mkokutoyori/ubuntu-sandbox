import type { StepKind, TutorialStep } from '@/labs/tutorial/engine';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';

export const WINDOWS_USER = 'User';

export const dotted = (address: string): string => address.replace(/\./g, '\\.');
export const SYSLOG_STAMP = '\\w{3} [ \\d]\\d \\d\\d:\\d\\d:\\d\\d';
export const RFC5424_STAMP = '\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\.\\d{6}\\+00:00';

function step(kind: StepKind, id: string, device: string, user: string | undefined, input: string, expects: readonly RegExp[], extra: StepExtra): TutorialStep {
  return { id, device, ...(user === undefined ? {} : { user }), kind, input, expects, ...extra };
}

export const linux = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  step('shell', id, device, 'root', input, expects, extra);

export const ios = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  step('ios', id, device, undefined, input, expects, extra);

export const powershell = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  step('powershell', id, device, WINDOWS_USER, input, expects, extra);

export const administrator = (id: string, device: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}): TutorialStep =>
  step('powershell', id, device, undefined, input, expects, extra);
