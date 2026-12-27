import { RSYNC_VERSION } from './RsyncUsage';

export const RERR = {
  SYNTAX: 1, PROTOCOL: 2, FILESELECT: 3, UNSUPPORTED: 4, STARTCLIENT: 5, SOCKETIO: 10, FILEIO: 11, STREAMIO: 12, MESSAGEIO: 13, PARTIAL: 23, VANISHED: 24,
  DEL_LIMIT: 25, TIMEOUT: 30, CONTIMEOUT: 35, CMD_NOTFOUND: 127, UNEXPLAINED: 255,
} as const;

const NAMES: Readonly<Record<number, string>> = {
  1: 'syntax or usage error', 2: 'protocol incompatibility', 3: 'errors selecting input/output files, dirs', 4: 'requested action not supported',
  5: 'error starting client-server protocol', 10: 'error in socket IO', 11: 'error in file IO', 12: 'error in rsync protocol data stream',
  13: 'errors with program diagnostics', 23: 'some files/attrs were not transferred (see previous errors)',
  24: 'some files vanished before they could be transferred', 25: 'the --max-delete limit stopped deletions', 30: 'timeout in data send/receive',
  35: 'timeout waiting for daemon connection', 127: 'remote command not found',
};

export type RsyncRole = 'client' | 'server' | 'sender' | 'receiver' | 'generator' | 'Receiver';

export function exitLine(code: number, place: string, role: RsyncRole): string {
  const kind = code === RERR.VANISHED ? 'warning' : 'error';
  return `rsync ${kind}: ${NAMES[code] ?? 'unexplained error'} (code ${code}) at ${place} [${role}=${RSYNC_VERSION}]`;
}

const ERRNO: Readonly<Record<string, number>> = {
  'Operation not permitted': 1, 'No such file or directory': 2, 'Permission denied': 13, 'File exists': 17, 'Not a directory': 20, 'Is a directory': 21,
  'Read-only file system': 30, 'No space left on device': 28, 'Directory not empty': 39, 'Connection refused': 111, 'No route to host': 113,
  'Network is unreachable': 101, 'Connection timed out': 110, 'Connection reset by peer': 104,
};

export function systemError(role: RsyncRole, message: string, reason: string): string {
  return `rsync: [${role}] ${message}: ${reason} (${ERRNO[reason] ?? 5})`;
}

export class RsyncExit extends Error {
  constructor(readonly code: number, readonly place: string, readonly lines: readonly string[] = []) {
    super(lines.join('\n'));
  }
}
