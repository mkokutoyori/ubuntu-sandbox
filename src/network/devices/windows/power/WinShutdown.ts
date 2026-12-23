import { WIN32_MESSAGES } from '../Win32Messages';

export type ShutdownKind = 'restart' | 'power off';

export interface ShutdownReason {
  readonly title: string;
  readonly code: string;
}

export interface ShutdownPlan {
  readonly kind: ShutdownKind;
  readonly delaySeconds: number;
  readonly reason: ShutdownReason;
  readonly comment: string;
}

export type ShutdownRequest =
  | { readonly action: 'plan'; readonly plan: ShutdownPlan; readonly computer: string | null }
  | { readonly action: 'abort'; readonly computer: string | null }
  | { readonly action: 'sign-out' }
  | { readonly action: 'usage' }
  | { readonly action: 'refused'; readonly output: string };

export const SHUTDOWN_USAGE = 'Usage: shutdown [/i | /l | /s | /sg | /r | /g | /a | /p | /h | /e | /o] [/hybrid] [/fw] [/f]\n'
  + '    [/m \\\\computer][/t xxx][/d [p|u:]xx:yy [/c "comment"]]';

const MAX_DELAY_SECONDS = 315_360_000;
const DEFAULT_DELAY_SECONDS = 30;
const MAX_COMMENT = 512;
const PLANNED_FLAG = 0x8000_0000;
const USER_DEFINED_FLAG = 0x4000_0000;
const UNTITLED = 'No title for this reason could be found';

export const UNSPECIFIED_REASON: ShutdownReason = { title: UNTITLED, code: '0x800000ff' };

const PLANNED_REASONS: Readonly<Record<string, string>> = {
  '0:0': 'Other (Planned)',
  '1:1': 'Hardware: Maintenance (Planned)',
  '1:2': 'Hardware: Installation (Planned)',
  '2:2': 'Operating System: Recovery (Planned)',
  '2:3': 'Operating System: Upgrade (Planned)',
  '2:4': 'Operating System: Reconfiguration (Planned)',
  '2:16': 'Operating System: Service pack (Planned)',
  '2:17': 'Operating System: Hot fix (Planned)',
  '2:18': 'Operating System: Security fix (Planned)',
  '4:1': 'Application: Maintenance (Planned)',
  '4:2': 'Application: Installation (Planned)',
  '5:19': 'Security issue (Planned)',
  '7:0': 'Legacy API shutdown',
};

const UNPLANNED_REASONS: Readonly<Record<string, string>> = {
  '0:0': 'Other (Unplanned)',
  '0:5': 'Other Failure: System Unresponsive',
  '1:1': 'Hardware: Maintenance (Unplanned)',
  '1:2': 'Hardware: Installation (Unplanned)',
  '2:2': 'Operating System: Recovery (Unplanned)',
  '2:4': 'Operating System: Reconfiguration (Unplanned)',
  '2:17': 'Operating System: Hot fix (Unplanned)',
  '2:18': 'Operating System: Security fix (Unplanned)',
  '4:1': 'Application: Maintenance (Unplanned)',
  '4:5': 'Application: Unresponsive',
  '4:6': 'Application: Unstable',
  '5:15': 'System Failure: Stop error',
  '5:19': 'Security issue (Unplanned)',
  '5:20': 'Loss of network connectivity (Unplanned)',
  '6:11': 'Power Failure: Cord Unplugged',
  '6:12': 'Power Failure: Environment',
};

export function win32Failure(code: number): string { return `${WIN32_MESSAGES.get(code)}(${code})`; }

function parseReason(text: string): ShutdownReason | null {
  const [, flag, majorText, minorText] = /^(?:([pu]):)?(\d{1,3}):(\d{1,5})$/i.exec(text) ?? [];
  if (majorText === undefined) return null;
  const major = Number(majorText);
  const minor = Number(minorText);
  if (major > 255 || minor > 65_535) return null;
  const planned = flag?.toLowerCase() === 'p';
  const bits = (planned ? PLANNED_FLAG : flag === undefined ? 0 : USER_DEFINED_FLAG) + major * 0x1_0000 + minor;
  const titles = planned ? PLANNED_REASONS : UNPLANNED_REASONS;
  return { title: titles[`${major}:${minor}`] ?? UNTITLED, code: `0x${bits.toString(16)}` };
}

export function parseShutdown(args: readonly string[]): ShutdownRequest {
  const given = new Set<string>();
  let delaySeconds: number | null = null;
  let reason = UNSPECIFIED_REASON;
  let comment = '';
  let computer: string | null = null;
  for (let index = 0; index < args.length; index++) {
    const option = args[index].toLowerCase().replace(/^-/, '/');
    if (!['/t', '/d', '/c', '/m'].includes(option)) { given.add(option); continue; }
    const value = args[++index];
    if (value === undefined) return { action: 'usage' };
    if (option === '/t') {
      delaySeconds = /^\d+$/.test(value) ? Number(value) : Infinity;
      if (delaySeconds > MAX_DELAY_SECONDS) return { action: 'usage' };
    } else if (option === '/d') {
      const parsed = parseReason(value);
      if (parsed === null) return { action: 'usage' };
      reason = parsed;
    } else if (option === '/c') {
      comment = value.replace(/^"|"$/g, '');
      if (comment.length > MAX_COMMENT) return { action: 'usage' };
    } else {
      computer = value.replace(/^\\\\/, '');
    }
  }
  const known = new Set(['/i', '/l', '/s', '/sg', '/r', '/g', '/a', '/p', '/h', '/e', '/o', '/hybrid', '/fw', '/f']);
  if (given.size === 0 || [...given].some((option) => !known.has(option))) return { action: 'usage' };
  if (given.has('/l')) return { action: 'sign-out' };
  if (given.has('/a')) return { action: 'abort', computer };
  if (given.has('/fw')) return { action: 'refused', output: win32Failure(203) };
  if (['/i', '/h', '/o'].some((option) => given.has(option))) return { action: 'refused', output: win32Failure(50) };
  const restarts = given.has('/r') || given.has('/g');
  const immediate = given.has('/p');
  const stops = immediate || given.has('/s') || given.has('/sg');
  if (restarts === stops || (immediate && (computer !== null || delaySeconds !== null))) return { action: 'usage' };
  return {
    action: 'plan', computer,
    plan: { kind: restarts ? 'restart' : 'power off', delaySeconds: immediate ? 0 : delaySeconds ?? DEFAULT_DELAY_SECONDS, reason, comment },
  };
}

export function shutdownEventMessage(process: string, computer: string, user: string, plan: ShutdownPlan): string {
  return `The process ${process} has initiated the ${plan.kind} of computer ${computer} on behalf of user ${user} for the following reason: ${plan.reason.title}\n`
    + ` Reason Code: ${plan.reason.code}\n Shutdown Type: ${plan.kind}\n Comment: ${plan.comment}`;
}
