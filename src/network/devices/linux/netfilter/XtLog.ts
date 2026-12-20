export const LOG_DEFAULT_LEVEL = 4;
export const LOG_PREFIX_MAX_LENGTH = 29;

export const IPT_LOG_TCPSEQ = 0x01;
export const IPT_LOG_TCPOPT = 0x02;
export const IPT_LOG_IPOPT = 0x04;
export const IPT_LOG_UID = 0x08;
export const IPT_LOG_MACDECODE = 0x20;
const IPT_LOG_MASK = 0x2f;

export interface XtLogInfo {
  readonly level: number;
  readonly prefix: string;
  readonly flags: number;
}

const FLAG_OPTIONS: ReadonlyArray<readonly [option: string, flag: number, word: string]> = [
  ['--log-tcp-sequence', IPT_LOG_TCPSEQ, 'tcp-sequence'],
  ['--log-tcp-options', IPT_LOG_TCPOPT, 'tcp-options'],
  ['--log-ip-options', IPT_LOG_IPOPT, 'ip-options'],
  ['--log-uid', IPT_LOG_UID, 'uid'],
  ['--log-macdecode', IPT_LOG_MACDECODE, 'macdecode'],
];

export const LOG_TARGET_OPTIONS: readonly string[] = ['--log-level', '--log-prefix', ...FLAG_OPTIONS.map(([option]) => option)];
export const LOG_FLAG_OPTIONS: readonly string[] = FLAG_OPTIONS.map(([option]) => option);

const SYSLOG_LEVEL_NAMES: ReadonlyArray<readonly [name: string, level: number]> = [
  ['alert', 1], ['crit', 2], ['debug', 7], ['emerg', 0], ['error', 3], ['info', 6], ['notice', 5], ['panic', 0], ['warning', 4],
];

export const SYSLOG_PRIORITY_NAMES: readonly string[] = ['emerg', 'alert', 'crit', 'err', 'warning', 'notice', 'info', 'debug'];

function parseUnsigned(text: string): number | null {
  if (/^0[xX][0-9a-fA-F]+$/.test(text)) return parseInt(text.slice(2), 16);
  if (/^0[0-7]*$/.test(text)) return parseInt(text, 8);
  if (/^[1-9][0-9]*$/.test(text)) return parseInt(text, 10);
  return null;
}

export function parseSyslogLevel(text: string): number | null {
  const numeric = parseUnsigned(text);
  if (numeric !== null) return numeric <= 7 ? numeric : null;
  return SYSLOG_LEVEL_NAMES.find(([name]) => name === text)?.[1] ?? null;
}

export function logTargetProblem(options: Readonly<Record<string, string>>): string | null {
  const level = options['--log-level'];
  if (level !== undefined && parseSyslogLevel(level) === null) return `log level "${level}" unknown\n`;
  const prefix = options['--log-prefix'];
  if (prefix !== undefined && prefix.length < 1) return 'Argument must have a minimum length of 1 characters\n';
  if (prefix?.includes('\n')) return 'Newlines not allowed in --log-prefix';
  return null;
}

export function xtLogInfo(options: Readonly<Record<string, string>>): XtLogInfo {
  const level = options['--log-level'] === undefined ? LOG_DEFAULT_LEVEL : parseSyslogLevel(options['--log-level']) ?? LOG_DEFAULT_LEVEL;
  let flags = 0;
  for (const [option, flag] of FLAG_OPTIONS) if (option in options) flags |= flag;
  return { level, prefix: (options['--log-prefix'] ?? '').slice(0, LOG_PREFIX_MAX_LENGTH), flags };
}

export function xtLogListing(info: XtLogInfo, numeric: boolean): string {
  const parts = ['LOG'];
  if (numeric) {
    parts.push(`flags ${info.flags} level ${info.level}`);
  } else {
    const named = SYSLOG_LEVEL_NAMES.find(([, level]) => level === info.level);
    parts.push(named === undefined ? `UNKNOWN level ${info.level}` : `level ${named[0]}`);
    for (const [, flag, word] of FLAG_OPTIONS) if (info.flags & flag) parts.push(word);
    if (info.flags & ~IPT_LOG_MASK) parts.push('unknown-flags');
  }
  if (info.prefix !== '') parts.push(`prefix "${info.prefix}"`);
  return parts.join(' ');
}

export function xtLogSave(info: XtLogInfo, quote: (value: string) => string): string[] {
  const parts: string[] = [];
  if (info.prefix !== '') parts.push(`--log-prefix ${quote(info.prefix)}`);
  if (info.level !== LOG_DEFAULT_LEVEL) parts.push(`--log-level ${info.level}`);
  for (const [option, flag] of FLAG_OPTIONS) if (info.flags & flag) parts.push(option);
  return parts;
}
