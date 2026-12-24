import { LongjmpTruncated, Truncated } from './TcpdumpTruncated';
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

const TRUNCATED = ' [|syslog]';

export function syslogText(bytes: readonly number[], length: number, verbose: number): string {
  const at = (index: number): number => {
    if (index >= bytes.length) throw new LongjmpTruncated();
    return bytes[index];
  };
  const printed = { text: '' };
  try {
    return syslogBody(bytes, length, verbose, at, printed);
  } catch (error) {
    if (error instanceof Truncated) return printed.text + TRUNCATED;
    throw error;
  }
}

function syslogBody(bytes: readonly number[], length: number, verbose: number, at: (index: number) => number, printed: { text: string }): string {
  if (at(0) !== 0x3c) return INVALID;
  let offset = 1;
  let priority = 0;
  while (offset <= MAXIMUM_DIGITS && at(offset) >= 0x30 && at(offset) <= 0x39) {
    priority = priority * 10 + (at(offset) - 0x30);
    offset += 1;
  }
  if (at(offset) !== 0x3e) return INVALID;
  offset += 1;
  const facility = (priority & 0x03f8) >> 3;
  const severity = priority & 0x0007;
  const facilityName = FACILITIES[facility] ?? `unknown (${facility})`;
  const severityName = SEVERITIES[severity];
  if (verbose < 1) return `SYSLOG ${facilityName}.${severityName}, length: ${length}`;
  printed.text = `SYSLOG, length: ${length}\n\tFacility ${facilityName} (${facility}), Severity ${severityName} (${severity})\n\tMsg: `;
  if (length > offset) {
    printed.text += bytes.slice(offset, length).map(printableByte).join('');
    if (bytes.length < length) throw new LongjmpTruncated();
  }
  if (verbose > 1) printed.text += hexPrintLines(bytes.slice(0, length), '\n\t');
  return printed.text;
}
