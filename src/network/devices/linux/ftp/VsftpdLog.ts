import type { FtpActivity, FtpActivityKind } from '@/network/ftp/FtpActivity';

const ACTIONS: Readonly<Record<FtpActivityKind, string>> = {
  download: 'DOWNLOAD', upload: 'UPLOAD', mkdir: 'MKDIR', login: 'LOGIN', command: 'FTP command', response: 'FTP response',
  connect: 'CONNECT', delete: 'DELETE', rename: 'RENAME', rmdir: 'RMDIR',
};
const WITHOUT_VERDICT: ReadonlySet<FtpActivityKind> = new Set(['command', 'response', 'connect']);
const PROTOCOL_LINES: ReadonlySet<FtpActivityKind> = new Set(['command', 'response']);
const TRANSFERS: ReadonlySet<FtpActivityKind> = new Set(['download', 'upload']);

const PRIVILEGED_PARENT_PID = 1;
const PRELOGIN_CHILD_PID = 2;
const SESSION_CHILD_PID = 3;
const SHORTEST_TRANSFER_SECONDS = 0.1;

export interface VsftpdLogEntry extends FtpActivity {
  readonly shownUser: string | null;
  readonly anonymous: boolean;
}

function pidIn(entry: VsftpdLogEntry): number {
  if (entry.kind === 'login') return PRIVILEGED_PARENT_PID;
  return entry.authenticated ? SESSION_CHILD_PID : PRELOGIN_CHILD_PID;
}

const printable = (line: string): string => [...line].map((char) => (char < ' ' || (char >= '\x7f' && char <= '\x9f') ? '?' : char)).join('');

export function vsftpdFormat(entry: VsftpdLogEntry, date: string | null): string {
  const stamp = date === null ? '' : `${date} [pid ${pidIn(entry)}] `;
  const user = entry.shownUser === null || entry.shownUser === '' ? '' : `[${entry.shownUser}] `;
  const verdict = WITHOUT_VERDICT.has(entry.kind) ? '' : entry.succeeded ? 'OK ' : 'FAIL ';
  const password = entry.kind === 'login' && entry.anonymous && entry.password ? `, anon password "${entry.password}"` : '';
  const subject = entry.subject ? `, "${entry.subject}"` : '';
  const size = !PROTOCOL_LINES.has(entry.kind) && entry.bytes ? `, ${entry.bytes} bytes` : '';
  const rate = TRANSFERS.has(entry.kind) ? `, ${((entry.bytes ?? 0) / SHORTEST_TRANSFER_SECONDS / 1024).toFixed(2)}Kbyte/sec` : '';
  return printable(`${stamp}${user}${verdict}${ACTIONS[entry.kind]}: Client "${entry.peer}"${password}${subject}${size}${rate}`);
}

export function xferlogFormat(entry: VsftpdLogEntry, date: string): string {
  const identity = entry.anonymous ? `a ${entry.password ?? ''}` : `r ${entry.shownUser ?? ''}`;
  return printable([
    date, 1, entry.peer, entry.bytes ?? 0, (entry.subject ?? '').replace(/ /g, '_'), entry.ascii ? 'a' : 'b', '_',
    entry.kind === 'upload' ? 'i' : 'o', identity, 'ftp 0 *', entry.succeeded ? 'c' : 'i',
  ].join(' '));
}

export const isTransfer = (kind: FtpActivityKind): boolean => TRANSFERS.has(kind);
export const isProtocolLine = (kind: FtpActivityKind): boolean => PROTOCOL_LINES.has(kind);
