type ExitStatusClass = 'libc' | 'systemd' | 'lsb' | 'bsd';

const named = (first: number, names: readonly (string | null)[], group: ExitStatusClass): [number, { name: string; group: ExitStatusClass }][] =>
  names.flatMap((name, index) => (name === null ? [] : [[first + index, { name, group }]] as [number, { name: string; group: ExitStatusClass }][]));

const EXIT_STATUSES: ReadonlyMap<number, { readonly name: string; readonly group: ExitStatusClass }> = new Map([
  ...named(0, ['SUCCESS', 'FAILURE'], 'libc'),
  ...named(2, ['INVALIDARGUMENT', 'NOTIMPLEMENTED', 'NOPERMISSION', 'NOTINSTALLED', 'NOTCONFIGURED', 'NOTRUNNING'], 'lsb'),
  ...named(64, [
    'USAGE', 'DATAERR', 'NOINPUT', 'NOUSER', 'NOHOST', 'UNAVAILABLE', 'SOFTWARE', 'OSERR', 'OSFILE', 'CANTCREAT', 'IOERR', 'TEMPFAIL',
    'PROTOCOL', 'NOPERM', 'CONFIG',
  ], 'bsd'),
  ...named(200, [
    'CHDIR', 'NICE', 'FDS', 'EXEC', 'MEMORY', 'LIMITS', 'OOM_ADJUST', 'SIGNAL_MASK', 'STDIN', 'STDOUT', 'CHROOT', 'IOPRIO', 'TIMERSLACK',
    'SECUREBITS', 'SETSCHEDULER', 'CPUAFFINITY', 'GROUP', 'USER', 'CAPABILITIES', 'CGROUP', 'SETSID', 'CONFIRM', 'STDERR', null, 'PAM',
    'NETWORK', 'NAMESPACE', 'NO_NEW_PRIVILEGES', 'SECCOMP', 'SELINUX_CONTEXT', 'PERSONALITY', 'APPARMOR', 'ADDRESS_FAMILIES',
    'RUNTIME_DIRECTORY', null, 'CHOWN', 'SMACK_PROCESS_LABEL', 'KEYRING', 'STATE_DIRECTORY', 'CACHE_DIRECTORY', 'LOGS_DIRECTORY',
    'CONFIGURATION_DIRECTORY', 'NUMA_POLICY', 'CREDENTIALS',
  ], 'systemd'),
  ...named(255, ['EXCEPTION'], 'systemd'),
]);

export function journalledExitStatus(code: number): string {
  return `${code}/${exitStatusLabel(code)}`;
}

export function shownExitStatus(code: number): string {
  const status = EXIT_STATUSES.get(code);
  return status !== undefined && (status.group === 'libc' || status.group === 'systemd') ? `${code}/${status.name}` : String(code);
}

export function exitStatusLabel(code: number): string {
  return EXIT_STATUSES.get(code)?.name ?? 'n/a';
}

export function exitStatusNamed(name: string): number | null {
  for (const [code, status] of EXIT_STATUSES) if (status.name === name) return code;
  return null;
}

export const isSpawnFailure = (code: number): boolean => EXIT_STATUSES.get(code)?.group === 'systemd' && code !== EXIT_EXCEPTION;

export const EXIT_EXCEPTION = 255;
export const EXIT_CHDIR = 200;
export const EXIT_EXEC = 203;
export const EXIT_LIMITS = 205;
export const EXIT_OOM_ADJUST = 206;
export const EXIT_IOPRIO = 211;
export const EXIT_SETSCHEDULER = 214;
export const EXIT_CPUAFFINITY = 215;
export const EXIT_USER = 217;
export const EXIT_GROUP = 216;
export const EXIT_NAMESPACE = 226;

const CLASS_NAMES: Readonly<Record<ExitStatusClass, string>> = { libc: 'libc', systemd: 'systemd', lsb: 'LSB', bsd: 'BSD' };

export interface ExitStatusEntry {
  readonly code: number;
  readonly name: string | null;
  readonly group: string | null;
}

export function exitStatusEntry(code: number): ExitStatusEntry {
  const status = EXIT_STATUSES.get(code);
  return status === undefined ? { code, name: null, group: null } : { code, name: status.name, group: CLASS_NAMES[status.group] };
}

export function namedExitStatuses(): ExitStatusEntry[] {
  return [...EXIT_STATUSES.keys()].sort((a, b) => a - b).map(exitStatusEntry);
}
