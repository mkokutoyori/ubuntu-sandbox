import type { StepKind, TutorialStep } from './engine';
import type { StepExtra } from './oracleSteps';

type DeviceStepExtra = StepExtra & Pick<TutorialStep, 'dialogue'>;
type DeviceStepBuilder = (id: string, device: string, input: string, expects: readonly RegExp[], extra?: DeviceStepExtra) => TutorialStep;

export const WINDOWS_USER = 'User';

export const dotted = (address: string): string => address.replace(/\./g, '\\.');

function builder(kind: StepKind, user?: string): DeviceStepBuilder {
  return (id, device, input, expects, extra = {}) => ({ id, device, ...(user === undefined ? {} : { user }), kind, input, expects, ...extra });
}

export const linux = builder('shell', 'root');
export const ios = builder('ios');
export const vrp = builder('vrp');
export const fortios = builder('fortios');
export const powershell = builder('powershell', WINDOWS_USER);
export const administrator = builder('powershell');

export const linuxAs = (user: string, ...step: Parameters<DeviceStepBuilder>): TutorialStep => ({ ...linux(...step), user });
