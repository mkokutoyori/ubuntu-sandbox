import { systemctlPolkitRequests } from '../systemd/SystemctlAuthorization';
import { resolvectlPolkitRequests } from '../commands/net/resolvectl/ResolvectlAuthorization';
import type { PolkitRequest } from './PolkitAuthority';

interface GuardedVerb {
  readonly action: string;
  readonly message: string;
  readonly failure: string;
}

const GUARDED: Readonly<Record<string, Readonly<Record<string, GuardedVerb>>>> = {
  timedatectl: {
    'set-time': {
      action: 'org.freedesktop.timedate1.set-time', message: 'Authentication is required to set the system time.', failure: 'Failed to set time',
    },
    'set-timezone': {
      action: 'org.freedesktop.timedate1.set-timezone', message: 'Authentication is required to set the system timezone.', failure: 'Failed to set time zone',
    },
    'set-ntp': {
      action: 'org.freedesktop.timedate1.set-ntp',
      message: 'Authentication is required to control whether network time synchronization shall be enabled.',
      failure: 'Failed to set ntp',
    },
  },
  localectl: {
    'set-locale': {
      action: 'org.freedesktop.locale1.set-locale', message: 'Authentication is required to set the system locale.', failure: 'Failed to issue method call',
    },
    'set-keymap': {
      action: 'org.freedesktop.locale1.set-keyboard',
      message: 'Authentication is required to set the system keyboard settings.',
      failure: 'Failed to set keymap',
    },
  },
};

export const POLKIT_CLIENTS: ReadonlySet<string> = new Set(['systemctl', 'service', 'resolvectl', ...Object.keys(GUARDED)]);

export function polkitRequestsOf(command: string, args: readonly string[]): PolkitRequest[] {
  if (command === 'systemctl') return systemctlPolkitRequests(args);
  if (command === 'resolvectl') return resolvectlPolkitRequests(args);
  const verb = args.find((word) => !word.startsWith('-')) ?? '';
  const guarded = GUARDED[command]?.[verb];
  return guarded === undefined ? [] : [{
    action: guarded.action, message: guarded.message, refused: (reason) => `${guarded.failure}: ${reason}`, keptEverywhere: true,
  }];
}
