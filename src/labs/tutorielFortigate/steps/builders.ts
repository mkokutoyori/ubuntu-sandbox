import type { TutorialStep } from '@/labs/tutorial/engine';
import * as deviceSteps from '@/labs/tutorial/deviceSteps';
import type { StepExtra } from '@/labs/tutorial/oracleSteps';

export const FORTIGATE = 'FGT-01';
export const ISP = 'R-ISP';

export { administrator as powershell, linux as host } from '@/labs/tutorial/deviceSteps';

export const fortios = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}, device = FORTIGATE): TutorialStep =>
  deviceSteps.fortios(id, device, input, expects, extra);

export const ios = (id: string, input: string, expects: readonly RegExp[], extra: StepExtra = {}, device = ISP): TutorialStep =>
  deviceSteps.ios(id, device, input, expects, extra);
