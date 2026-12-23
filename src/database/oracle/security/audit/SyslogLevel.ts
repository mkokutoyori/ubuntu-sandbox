const FACILITIES: ReadonlySet<string> = new Set([
  'USER', 'SYSLOG', 'DAEMON', 'KERN', 'MAIL', 'AUTH', 'LPR', 'NEWS', 'UUCP', 'CRON',
  'LOCAL0', 'LOCAL1', 'LOCAL2', 'LOCAL3', 'LOCAL4', 'LOCAL5', 'LOCAL6', 'LOCAL7',
]);

const LEVELS: ReadonlySet<string> = new Set(['EMERG', 'ALERT', 'CRIT', 'ERR', 'WARNING', 'NOTICE', 'INFO', 'DEBUG']);

export const SYSLOG_LEVEL_PARAMETERS: readonly string[] = ['audit_syslog_level', 'unified_audit_systemlog', 'unified_audit_common_systemlog'];

export class SyslogLevel {
  private constructor(readonly facility: string, readonly level: string) {}

  static parse(text: string): SyslogLevel | null {
    const [facility, level] = text.toUpperCase().split('.');
    return FACILITIES.has(facility) && LEVELS.has(level) ? new SyslogLevel(facility, level) : null;
  }

  withFacilityOf(other: SyslogLevel): SyslogLevel {
    return new SyslogLevel(other.facility, this.level);
  }

  toString(): string {
    return `${this.facility}.${this.level}`.toLowerCase();
  }
}
