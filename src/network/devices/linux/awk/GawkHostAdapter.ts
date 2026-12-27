import type { VirtualFileSystem } from '../VirtualFileSystem';
import { LocalCalendar } from '../logrotate/CalendarTime';
import { gnuStrftime } from '../time/GnuStrftime';
import type { CommandResult, GawkHost } from './gawk/GawkStreams';

export interface GawkPorts {
  readonly name: string;
  readonly standardInput: string;
  readonly environment: Readonly<Record<string, string>>;
  readonly process: GawkHost['process'];
  readonly vfs: VirtualFileSystem;
  readonly cwd: string;
  readonly zone: string;
  readonly umask: number;
  nowMs(): number;
  readRefusal(path: string): string | null;
  writeRefusal(path: string, append: boolean): string | null;
  run(argv: string[], input: string | null): CommandResult;
}

const GROUPING_LOCALES = /^(en|he|ja|ko|th|zh)_/;

const numericLocale = (environment: Readonly<Record<string, string>>): string => environment.LC_ALL || environment.LC_NUMERIC || environment.LANG || 'C';

export function gawkHost(ports: GawkPorts): GawkHost {
  const { vfs, process } = ports;
  const absolute = (path: string): string => vfs.normalizePath(path, ports.cwd);
  const calendar = new LocalCalendar(ports.zone);
  const write = (path: string, content: string, append: boolean): string | null => {
    const target = absolute(path);
    const refusal = ports.writeRefusal(target, append);
    if (refusal !== null) return refusal;
    vfs.writeFile(target, content, process.euid, process.egid, ports.umask, append);
    return null;
  };
  return {
    name: ports.name,
    environment: ports.environment,
    process,
    standardInput: ports.standardInput,
    thousands: GROUPING_LOCALES.test(numericLocale(ports.environment)) ? ',' : '',
    read: (path) => {
      const target = absolute(path);
      if (vfs.getType(target) === 'directory') return { problem: 'Is a directory' };
      const refusal = vfs.exists(target) ? ports.readRefusal(target) : 'No such file or directory';
      return refusal === null ? { text: vfs.readFile(target) ?? '' } : { problem: refusal };
    },
    write,
    replace: (path, content, backup) => {
      const target = absolute(path);
      if (backup !== null) {
        const kept = write(backup, vfs.readFile(target) ?? '', false);
        if (kept !== null) return kept;
      }
      return write(path, content, false);
    },
    run: (command, input) => ports.run(['sh', '-c', command], input),
    nowMs: () => ports.nowMs(),
    formatTime: (format, epochSeconds, utc) => (utc
      ? gnuStrftime(format, { epochMs: epochSeconds * 1000, offsetSeconds: 0, abbreviation: 'GMT', nanoseconds: null })
      : calendar.strftime(format, calendar.localtime(epochSeconds))),
    localEpoch: (year, month, day, hour, minute, second, _daylight, utc) => (utc
      ? Date.UTC(year, month - 1, day, hour, minute, second) / 1000
      : calendar.mktime({ year, month: month - 1, day, hour, minute, second })),
  };
}
