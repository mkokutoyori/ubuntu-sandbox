import { USEC_PER_SEC } from '../systemd/SystemdTime';
import type { LogindSeat, LogindSession, LogindUser } from './LogindModel';

export const MAX_UINT64 = '18446744073709551615';

export type LoginPropertyValue =
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'boolean'; readonly value: boolean }
  | { readonly kind: 'u32'; readonly value: number }
  | { readonly kind: 'u64'; readonly value: string }
  | { readonly kind: 'timestamp'; readonly valueMs: number }
  | { readonly kind: 'timespan'; readonly valueUsec: number }
  | { readonly kind: 'strv'; readonly value: readonly string[] }
  | { readonly kind: 'unprintable' };

export type LoginProperty = readonly [name: string, value: LoginPropertyValue];

const text = (value: string): LoginPropertyValue => ({ kind: 'string', value });
const yesNo = (value: boolean): LoginPropertyValue => ({ kind: 'boolean', value });
const u64 = (value: number | string): LoginPropertyValue => ({ kind: 'u64', value: String(value) });

export interface LoginPropertySource {
  bootMs(): number;
  isLocked(sessionId: string): boolean;
  physicalMemoryBytes(): number;
  sessions(): readonly LogindSession[];
}

export const sessionProperties = (host: LoginPropertySource, session: LogindSession): LoginProperty[] => [
  ['Id', text(session.id)],
  ['User', { kind: 'u32', value: session.uid }],
  ['Name', text(session.user)],
  ['Timestamp', { kind: 'timestamp', valueMs: session.loginAtMs }],
  ['TimestampMonotonic', u64(Math.max(0, (session.loginAtMs - host.bootMs()) * 1000))],
  ['VTNr', { kind: 'u32', value: session.vtnr }],
  ['Seat', text(session.seat)],
  ['TTY', text(session.tty)],
  ['Display', text('')],
  ['Remote', yesNo(session.remote)],
  ['RemoteHost', text(session.remoteHost)],
  ['RemoteUser', text('')],
  ['Service', text(session.service)],
  ['Desktop', text('')],
  ['Scope', text(session.scope)],
  ['Leader', { kind: 'u32', value: session.leader }],
  ['Audit', { kind: 'u32', value: Number(session.id) }],
  ['Type', text(session.type)],
  ['Class', text(session.sessionClass)],
  ['Active', yesNo(session.state === 'active')],
  ['State', text(session.state)],
  ['IdleHint', yesNo(false)],
  ['IdleSinceHint', u64(0)],
  ['IdleSinceHintMonotonic', u64(0)],
  ['LockedHint', yesNo(host.isLocked(session.id))],
];

export const userProperties = (host: LoginPropertySource, user: LogindUser): LoginProperty[] => [
  ['UID', { kind: 'u32', value: user.uid }],
  ['GID', { kind: 'u32', value: user.gid }],
  ['Name', text(user.name)],
  ['Timestamp', { kind: 'timestamp', valueMs: user.sinceMs }],
  ['TimestampMonotonic', u64(Math.max(0, (user.sinceMs - host.bootMs()) * 1000))],
  ['RuntimePath', text(`/run/user/${user.uid}`)],
  ['Service', text(`user@${user.uid}.service`)],
  ['Slice', text(`user-${user.uid}.slice`)],
  ['Display', text(user.display)],
  ['State', text(user.state)],
  ['Sessions', { kind: 'strv', value: user.sessions.map((session) => session.id) }],
  ['IdleHint', yesNo(false)],
  ['IdleSinceHint', u64(0)],
  ['IdleSinceHintMonotonic', u64(0)],
  ['Linger', yesNo(user.lingering)],
];

export const seatProperties = (seat: LogindSeat): LoginProperty[] => [
  ['Id', text(seat.id)],
  ['ActiveSession', text(seat.activeSession)],
  ['CanMultiSession', yesNo(true)],
  ['CanTTY', yesNo(true)],
  ['CanGraphical', yesNo(false)],
  ['Sessions', { kind: 'strv', value: seat.sessions.map((session) => session.id) }],
  ['IdleHint', yesNo(false)],
  ['IdleSinceHint', u64(0)],
  ['IdleSinceHintMonotonic', u64(0)],
];

export const managerProperties = (host: LoginPropertySource): LoginProperty[] => {
  const memory = host.physicalMemoryBytes();
  const runtimeDirectorySize = Math.floor(memory / 10);
  return [
    ['EnableWallMessages', yesNo(true)],
    ['WallMessage', text('')],
    ['NAutoVTs', { kind: 'u32', value: 6 }],
    ['KillOnlyUsers', { kind: 'strv', value: [] }],
    ['KillExcludeUsers', { kind: 'strv', value: ['root'] }],
    ['KillUserProcesses', yesNo(false)],
    ['RebootParameter', text('')],
    ['RebootToFirmwareSetup', yesNo(false)],
    ['RebootToBootLoaderMenu', u64(MAX_UINT64)],
    ['RebootToBootLoaderEntry', text('')],
    ['BootLoaderEntries', { kind: 'strv', value: [] }],
    ['IdleHint', yesNo(false)],
    ['IdleSinceHint', u64(0)],
    ['IdleSinceHintMonotonic', u64(0)],
    ['BlockInhibited', text('')],
    ['DelayInhibited', text('')],
    ['InhibitDelayMaxUSec', { kind: 'timespan', valueUsec: 5 * USEC_PER_SEC }],
    ['UserStopDelayUSec', { kind: 'timespan', valueUsec: 10 * USEC_PER_SEC }],
    ['HandlePowerKey', text('poweroff')],
    ['HandleSuspendKey', text('suspend')],
    ['HandleHibernateKey', text('hibernate')],
    ['HandleLidSwitch', text('suspend')],
    ['HandleLidSwitchExternalPower', text('suspend')],
    ['HandleLidSwitchDocked', text('ignore')],
    ['HoldoffTimeoutUSec', { kind: 'timespan', valueUsec: 30 * USEC_PER_SEC }],
    ['IdleAction', text('ignore')],
    ['IdleActionUSec', { kind: 'timespan', valueUsec: 30 * 60 * USEC_PER_SEC }],
    ['PreparingForShutdown', yesNo(false)],
    ['PreparingForSleep', yesNo(false)],
    ['ScheduledShutdown', { kind: 'unprintable' }],
    ['Docked', yesNo(false)],
    ['LidClosed', yesNo(false)],
    ['OnExternalPower', yesNo(true)],
    ['RemoveIPC', yesNo(true)],
    ['RuntimeDirectorySize', u64(runtimeDirectorySize)],
    ['RuntimeDirectoryInodesMax', u64(Math.ceil(runtimeDirectorySize / 4096))],
    ['InhibitorsMax', u64(8192)],
    ['NCurrentInhibitors', u64(0)],
    ['SessionsMax', u64(8192)],
    ['NCurrentSessions', u64(host.sessions().length)],
    ['UserTasksMax', u64(MAX_UINT64)],
  ];
};
