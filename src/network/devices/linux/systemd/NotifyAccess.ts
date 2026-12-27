import { parseSec } from './SystemdTime';
import type { UnitDirectives } from './ServiceSettings';

const NOTIFY_ACCESS = ['none', 'main', 'exec', 'all'] as const;

export type NotifyAccess = (typeof NOTIFY_ACCESS)[number];

export const NOTIFY_SOCKET = '/run/systemd/notify';

export interface NotifySender {
  readonly pid: number;
  readonly uid: number;
}

const isNotifyAccess = (word: string): word is NotifyAccess => (NOTIFY_ACCESS as readonly string[]).includes(word);

export function notifyAccessOf(type: string | undefined, directives: UnitDirectives): NotifyAccess {
  const last = (setting: string): string => directives[setting]?.at(-1) ?? '';
  const declared = (directives.NotifyAccess ?? []).filter(isNotifyAccess).at(-1) ?? 'none';
  const watchdog = parseSec(last('WatchdogSec'));
  const needed = type === 'notify' || (watchdog.ok && watchdog.usec > 0) || Number(last('FileDescriptorStoreMax')) > 0;
  return declared === 'none' && needed ? 'main' : declared;
}

export function refusalOfNotification(access: NotifyAccess, pid: number, main: number | null, control: number | null): string | null {
  const got = `Got notification message from PID ${pid}, but reception`;
  if (access === 'none') return `${got} is disabled.`;
  if (access === 'main' && pid !== main) {
    return main === null ? `${got} only permitted for main PID which is currently not known` : `${got} only permitted for main PID ${main}`;
  }
  if (access !== 'exec' || pid === main || pid === control) return null;
  if (main !== null && control !== null) return `${got} only permitted for main PID ${main} and control PID ${control}`;
  if (main !== null) return `${got} only permitted for main PID ${main}`;
  return control === null ? `${got} only permitted for main PID and control PID which are currently not known` : `${got} only permitted for control PID ${control}`;
}
