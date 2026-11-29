import { hexPrintLines, printableByte } from './TcpdumpHex';

const SYSLOG_PORT = 514;
const MAXIMUM_DIGITS = 3;
const INVALID = ' (invalid)';

const SEVERITIES: readonly string[] = ['emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];
const FACILITIES: Readonly<Record<number, string>> = {
  0: 'kernel', 1: 'user', 2: 'mail', 3: 'daemon', 4: 'auth', 5: 'syslog', 6: 'lpr', 7: 'news', 8: 'uucp', 9: 'cron', 10: 'authpriv', 11: 'ftp',
  12: 'ntp', 13: 'security', 14: 'console', 15: 'cron', 16: 'local0', 17: 'local1', 18: 'local2', 19: 'local3', 20: 'local4', 21: 'local5',
  22: 'local6', 23: 'local7',
};

export function isSyslogPort(port: number): boolean {
  return port === SYSLOG_PORT;
}

export function syslogText(bytes: readonly number[], length: number, verbose: number): string {
  if (bytes[0] !== 0x3c) return INVALID.trimStart();
  let offset = 1;
  let priority = 0;
  while (offset <= MAXIMUM_DIGITS && bytes[offset] >= 0x30 && bytes[offset] <= 0x39) {
    priority = priority * 10 + (bytes[offset] - 0x30);
    offset += 1;
  }
  if (bytes[offset] !== 0x3e) return INVALID.trimStart();
  offset += 1;
  const facility = (priority & 0x03f8) >> 3;
  const severity = priority & 0x0007;
  const facilityName = FACILITIES[facility] ?? `unknown (${facility})`;
  const severityName = SEVERITIES[severity];
  if (verbose < 1) return `SYSLOG ${facilityName}.${severityName}, length: ${length}`;
  let text = `SYSLOG, length: ${length}\n\tFacility ${facilityName} (${facility}), Severity ${severityName} (${severity})\n\tMsg: `;
  if (length > offset) text += bytes.slice(offset, length).map(printableByte).join('');
  if (verbose > 1) text += hexPrintLines(bytes.slice(0, length), '\n\t');
  return text;
}
