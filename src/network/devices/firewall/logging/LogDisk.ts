import type { FirewallLogType } from './FirewallLogStore';

export type LogFilePrefix = 'tlog' | 'elog';

const LOG_TYPES: readonly FirewallLogType[] = Object.freeze(['traffic', 'event', 'utm']);

export function logFilePrefix(type: FirewallLogType): LogFilePrefix {
  return type === 'event' ? 'elog' : 'tlog';
}

export function typesOfLogFile(prefix: LogFilePrefix): readonly FirewallLogType[] {
  return LOG_TYPES.filter(type => logFilePrefix(type) === prefix);
}

export interface RolledLogFile {
  readonly prefix: LogFilePrefix;
  readonly bytes: number;
  readonly at: number;
  readonly rolledAt?: number;
}

export interface LogDiskFile {
  readonly name: string;
  readonly bytes: number;
  readonly at: number;
}

export class LogDisk {
  private rolled = new Map<LogFilePrefix, RolledLogFile[]>();

  roll(prefix: LogFilePrefix, bytes: number, at: number, rolledAt = at): void {
    if (bytes <= 0) return;
    const existing = this.rolled.get(prefix) ?? [];
    this.rolled.set(prefix, [{ prefix, bytes, at, rolledAt }, ...existing]);
  }

  listing(prefix: LogFilePrefix, current?: RolledLogFile): readonly LogDiskFile[] {
    const files: LogDiskFile[] = [];
    if (current !== undefined && current.bytes > 0) {
      files.push({ name: prefix, bytes: current.bytes, at: current.at });
    }
    const older = this.rolled.get(prefix) ?? [];
    older.forEach((file, index) => {
      files.push({ name: `${prefix}.${index + 1}`, bytes: file.bytes, at: file.at });
    });
    return Object.freeze(files);
  }

  purgeOlderThan(cutoff: number): void {
    for (const [prefix, files] of this.rolled) {
      this.rolled.set(prefix, files.filter(file => (file.rolledAt ?? file.at) >= cutoff));
    }
  }

  rolledBytes(): number {
    let total = 0;
    for (const files of this.rolled.values()) {
      for (const file of files) total += file.bytes;
    }
    return total;
  }

  rolledCount(prefix: LogFilePrefix): number {
    return (this.rolled.get(prefix) ?? []).length;
  }

  format(): void {
    this.rolled.clear();
  }
}
