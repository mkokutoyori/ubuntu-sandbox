import { unitSuffix } from './DependencyGraph';

type JobMessage = 'starting' | 'started' | 'stopping' | 'stopped' | 'startFailed';

const GENERIC: Readonly<Partial<Record<JobMessage, string>>> = {
  started: 'Started %s.',
  stopped: 'Stopped %s.',
  startFailed: 'Failed to start %s.',
};

const BY_SUFFIX: Readonly<Record<string, Readonly<Partial<Record<JobMessage, string>>>>> = {
  service: { ...GENERIC, starting: 'Starting %s...', stopping: 'Stopping %s...' },
  socket: { ...GENERIC, started: 'Listening on %s.', stopped: 'Closed %s.', startFailed: 'Failed to listen on %s.' },
  timer: GENERIC,
};

export function jobMessageFormat(unit: string, message: JobMessage): string | null {
  return (BY_SUFFIX[unitSuffix(unit)] ?? GENERIC)[message] ?? null;
}
