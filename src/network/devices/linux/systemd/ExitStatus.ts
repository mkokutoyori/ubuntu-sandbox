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
  return `${code}/${EXIT_STATUSES.get(code)?.name ?? 'n/a'}`;
}

export function shownExitStatus(code: number): string {
  const status = EXIT_STATUSES.get(code);
  return status !== undefined && (status.group === 'libc' || status.group === 'systemd') ? `${code}/${status.name}` : String(code);
}

export const EXIT_CHDIR = 200;
export const EXIT_EXEC = 203;
export const EXIT_USER = 217;
export const EXIT_NAMESPACE = 226;

export interface EndedProcess {
  readonly code?: number;
  readonly signal?: string;
}

const CLEAN_DAEMON_SIGNALS: ReadonlySet<string> = new Set(['SIGHUP', 'SIGINT', 'SIGTERM', 'SIGPIPE']);
const STATUS_BY_NAME: ReadonlyMap<string, number> = new Map([...EXIT_STATUSES].map(([code, { name }]) => [name, code]));

export function matchesExitStatus(settings: readonly string[] | undefined, exit: EndedProcess): boolean {
  return (settings ?? []).flatMap((line) => line.split(/\s+/)).some((word) => {
    if (exit.signal !== undefined) return word === exit.signal || `SIG${word}` === exit.signal;
    const status = /^\d+$/.test(word) ? Number(word) : STATUS_BY_NAME.get(word);
    return status !== undefined && status === (exit.code ?? 0);
  });
}

export function isCleanExit(exit: EndedProcess, successStatuses?: readonly string[]): boolean {
  const clean = exit.signal === undefined ? (exit.code ?? 0) === 0 : CLEAN_DAEMON_SIGNALS.has(exit.signal);
  return clean || matchesExitStatus(successStatuses, exit);
}
