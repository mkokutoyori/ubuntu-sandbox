const LIBC_NAMES = ['SUCCESS', 'FAILURE'];
const LSB_NAMES = ['INVALIDARGUMENT', 'NOTIMPLEMENTED', 'NOPERMISSION', 'NOTINSTALLED', 'NOTCONFIGURED', 'NOTRUNNING'];
const BSD_NAMES = [
  'USAGE', 'DATAERR', 'NOINPUT', 'NOUSER', 'NOHOST', 'UNAVAILABLE', 'SOFTWARE', 'OSERR', 'OSFILE', 'CANTCREAT', 'IOERR',
  'TEMPFAIL', 'PROTOCOL', 'NOPERM', 'CONFIG',
];
const SYSTEMD_NAMES = [
  'CHDIR', 'NICE', 'FDS', 'EXEC', 'MEMORY', 'LIMITS', 'OOM_ADJUST', 'SIGNAL_MASK', 'STDIN', 'STDOUT', 'CHROOT', 'IOPRIO',
  'TIMERSLACK', 'SECUREBITS', 'SETSCHEDULER', 'CPUAFFINITY', 'GROUP', 'USER', 'CAPABILITIES', 'CGROUP', 'SETSID', 'CONFIRM',
  'STDERR', undefined, 'PAM', 'NETWORK', 'NAMESPACE', 'NO_NEW_PRIVILEGES', 'SECCOMP', 'SELINUX_CONTEXT', 'PERSONALITY',
  'APPARMOR', 'ADDRESS_FAMILIES', 'RUNTIME_DIRECTORY', undefined, 'CHOWN', 'SMACK_PROCESS_LABEL', 'KEYRING',
  'STATE_DIRECTORY', 'CACHE_DIRECTORY', 'LOGS_DIRECTORY', 'CONFIGURATION_DIRECTORY', 'NUMA_POLICY', 'CREDENTIALS',
];

const NAMES = new Map<number, string>([
  ...[...LIBC_NAMES, ...LSB_NAMES].entries(),
  ...BSD_NAMES.map((name, index): [number, string] => [64 + index, name]),
  ...SYSTEMD_NAMES.flatMap((name, index): Array<[number, string]> => (name === undefined ? [] : [[200 + index, name]])),
  [255, 'EXCEPTION'],
]);

export function exitStatusLabel(code: number): string {
  return NAMES.get(code) ?? 'n/a';
}

export function exitStatusNamed(name: string): number | null {
  for (const [code, label] of NAMES) if (label === name) return code;
  return null;
}

export const EXIT_CHDIR = 200;
export const EXIT_EXEC = 203;
export const EXIT_USER = 217;
export const EXIT_GROUP = 216;
