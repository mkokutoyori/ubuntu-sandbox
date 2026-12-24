import type { PolkitQuestion } from './Polkit';

interface PolkitPolicy {
  readonly message: string;
  readonly implies?: readonly string[];
  readonly grantedToAnyone?: boolean;
}

const HOSTNAME = 'org.freedesktop.hostname1';
const LOCALE = 'org.freedesktop.locale1';
const TIMEDATE = 'org.freedesktop.timedate1';
const LOGIN = 'org.freedesktop.login1';

export const SET_HOSTNAME = `${HOSTNAME}.set-hostname`;
export const SET_STATIC_HOSTNAME = `${HOSTNAME}.set-static-hostname`;
export const SET_MACHINE_INFO = `${HOSTNAME}.set-machine-info`;
export const SET_LOCALE = `${LOCALE}.set-locale`;
export const SET_KEYBOARD = `${LOCALE}.set-keyboard`;
export const SET_TIME = `${TIMEDATE}.set-time`;
export const SET_TIMEZONE = `${TIMEDATE}.set-timezone`;
export const SET_LOCAL_RTC = `${TIMEDATE}.set-local-rtc`;
export const SET_NTP = `${TIMEDATE}.set-ntp`;
export const SET_SELF_LINGER = `${LOGIN}.set-self-linger`;
export const SET_USER_LINGER = `${LOGIN}.set-user-linger`;
export const ATTACH_DEVICE = `${LOGIN}.attach-device`;
export const FLUSH_DEVICES = `${LOGIN}.flush-devices`;

export const MANAGE_UNITS = 'org.freedesktop.systemd1.manage-units';
export const MANAGE_UNIT_FILES = 'org.freedesktop.systemd1.manage-unit-files';
export const RELOAD_DAEMON = 'org.freedesktop.systemd1.reload-daemon';
export const SET_ENVIRONMENT = 'org.freedesktop.systemd1.set-environment';

const POLICIES: ReadonlyMap<string, PolkitPolicy> = new Map<string, PolkitPolicy>([
  [SET_HOSTNAME, { message: 'Authentication is required to set the local hostname.' }],
  [SET_STATIC_HOSTNAME, {
    message: 'Authentication is required to set the statically configured local hostname, as well as the pretty hostname.',
    implies: [SET_HOSTNAME, SET_MACHINE_INFO],
  }],
  [SET_MACHINE_INFO, { message: 'Authentication is required to set local machine information.' }],
  [SET_LOCALE, { message: 'Authentication is required to set the system locale.', implies: [SET_KEYBOARD] }],
  [SET_KEYBOARD, { message: 'Authentication is required to set the system keyboard settings.' }],
  [SET_TIME, { message: 'Authentication is required to set the system time.', implies: [SET_TIMEZONE, SET_NTP] }],
  [SET_TIMEZONE, { message: 'Authentication is required to set the system timezone.' }],
  [SET_LOCAL_RTC, { message: 'Authentication is required to control whether the RTC stores the local or UTC time.' }],
  [SET_NTP, { message: 'Authentication is required to control whether network time synchronization shall be enabled.' }],
  [SET_SELF_LINGER, { message: 'Explicit request is required to run programs as a non-logged-in user.', grantedToAnyone: true }],
  [SET_USER_LINGER, { message: 'Authentication is required to run programs as a non-logged-in user.' }],
  [ATTACH_DEVICE, { message: 'Authentication is required to attach a device to a seat.', implies: [FLUSH_DEVICES] }],
  [FLUSH_DEVICES, { message: 'Authentication is required to reset how devices are attached to seats.' }],
  [MANAGE_UNITS, { message: 'Authentication is required to manage system services or other units.' }],
  [MANAGE_UNIT_FILES, {
    message: 'Authentication is required to manage system service or unit files.', implies: [RELOAD_DAEMON, MANAGE_UNITS],
  }],
  [SET_ENVIRONMENT, { message: 'Authentication is required to set or unset system and service manager environment variables.' }],
  [RELOAD_DAEMON, { message: 'Authentication is required to reload the systemd state.' }],
]);

export const policyMessage = (action: string): string => POLICIES.get(action)?.message ?? '';

export const policyQuestion = (action: string): PolkitQuestion => ({ action, message: policyMessage(action) });

export const grantedToAnyone = (action: string): boolean => POLICIES.get(action)?.grantedToAnyone === true;

export const retainedAuthorization = (action: string, granted: ReadonlySet<string>): boolean =>
  granted.has(action) || [...granted].some((held) => POLICIES.get(held)?.implies?.includes(action) === true);
