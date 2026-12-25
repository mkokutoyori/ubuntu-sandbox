import type { TutorialStep } from '@/labs/tutorial/engine';
import { dotted, ios } from '@/labs/tutorial/deviceSteps';

export const ENABLE_SECRET = 'Automate-1874';
export const IOS_REFUSALS: readonly RegExp[] = [/^% (?:Invalid|Incomplete|Ambiguous|Unknown|Unrecognized)/m, /Access denied/];
export const REFUSED = { forbids: IOS_REFUSALS } as const;
export const CONFIGURED = /%SYS-5-CONFIG_I: Configured from console/;
export const SAVED = /^\[OK\]$/m;
export const NO_LOSS = /, 0% packet loss/;
export const ALL_LOST = /, 100% packet loss/;
export const REPLIES = (count: number): RegExp => new RegExp(`Received = ${count}, Lost = 0`);
export const NO_REPLY = (count: number): RegExp => new RegExp(`Received = 0, Lost = ${count}`);
export const IOS_PINGED = /^Success rate is (?:80|100) percent/m;

export const elevated = (id: string, device: string, input = '', expects: readonly RegExp[] = [/^$/]): TutorialStep =>
  ios(id, device, `enable${input === '' ? '' : `\n${input}`}`, expects, { typed: ENABLE_SECRET, ...REFUSED });

export const configure = (id: string, device: string, lines: string, expects: readonly RegExp[] = [CONFIGURED], extra: Parameters<typeof ios>[4] = {}): TutorialStep =>
  ios(id, device, `configure terminal\n${lines}\nend`, expects, { ...REFUSED, ...extra });

export const upLine = (iface: string, address: string): RegExp => new RegExp(`^${dotted(iface)} +${dotted(address)} +YES \\S+ +up +up$`, 'm');

export const openAndConfigure = (id: string, device: string, lines: string, expects: readonly RegExp[] = [CONFIGURED], extra: Parameters<typeof ios>[4] = {}): TutorialStep =>
  ios(id, device, `enable\nconfigure terminal\n${lines}\nend`, expects, { ...REFUSED, typed: ENABLE_SECRET, ...extra });
