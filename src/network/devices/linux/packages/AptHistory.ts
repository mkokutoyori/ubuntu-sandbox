import { formatLocalTime } from '../system/SystemInfo';

export const APT_HISTORY_LOG = '/var/log/apt/history.log';
const APT_LOG_DIR = '/var/log/apt';

export interface AptHistoryEntry {
  readonly commandLine: string;
  readonly requestedBy?: string;
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly zone: string | undefined;
  readonly install?: readonly string[];
  readonly reinstall?: readonly string[];
  readonly upgrade?: readonly string[];
  readonly remove?: readonly string[];
  readonly purge?: readonly string[];
}

interface HistoryFiles {
  readFile(path: string): string | null;
  writeFile(path: string, content: string, uid: number, gid: number, umask: number): unknown;
  exists(path: string): boolean;
  chmod(path: string, mode: number): unknown;
  mkdirp(path: string, mode: number, uid: number, gid: number): unknown;
}

export function appendAptHistory(vfs: HistoryFiles, entry: AptHistoryEntry): void {
  const stamp = (ms: number): string => formatLocalTime('%F  %T', ms, entry.zone);
  const tags: Array<[string, readonly string[] | undefined]> = [
    ['Install', entry.install], ['Reinstall', entry.reinstall], ['Upgrade', entry.upgrade], ['Remove', entry.remove], ['Purge', entry.purge],
  ];
  const lines = ['', `Start-Date: ${stamp(entry.startedAtMs)}`, `Commandline: ${entry.commandLine}`, ...(entry.requestedBy === undefined ? [] : [`Requested-By: ${entry.requestedBy}`])];
  for (const [tag, values] of tags) if (values !== undefined && values.length > 0) lines.push(`${tag}: ${values.join(', ')}`);
  lines.push(`End-Date: ${stamp(entry.endedAtMs)}`);
  if (!vfs.exists(APT_LOG_DIR)) vfs.mkdirp(APT_LOG_DIR, 0o755, 0, 0);
  vfs.writeFile(APT_HISTORY_LOG, `${vfs.readFile(APT_HISTORY_LOG) ?? ''}${lines.join('\n')}\n`, 0, 0, 0o022);
}

const APT_TERMINAL_LOG = `${APT_LOG_DIR}/term.log`;

export interface TerminalSession {
  readonly startedAtMs: number;
  readonly endedAtMs: number;
  readonly zone: string | undefined;
  readonly shown: readonly string[];
  readonly group: number;
}

export function appendAptTerminal(vfs: HistoryFiles, { startedAtMs, endedAtMs, zone, shown, group }: TerminalSession): void {
  const stamp = (ms: number): string => formatLocalTime('%F  %T', ms, zone);
  const text = shown.flatMap((block) => block.split('\n')).map((line) => `${line}\r\n`).join('');
  if (!vfs.exists(APT_LOG_DIR)) vfs.mkdirp(APT_LOG_DIR, 0o755, 0, 0);
  const known = vfs.readFile(APT_TERMINAL_LOG) ?? '';
  vfs.writeFile(APT_TERMINAL_LOG, `${known}\nLog started: ${stamp(startedAtMs)}\n${text}Log ended: ${stamp(endedAtMs)}\n`, 0, group, 0o027);
  vfs.chmod(APT_TERMINAL_LOG, 0o640);
}
