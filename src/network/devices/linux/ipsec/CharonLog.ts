import { SYSLOG_FACILITY, SYSLOG_SEVERITY, priValue } from '@/network/syslog/types';

export type CharonGroup =
  | 'DMN' | 'MGR' | 'IKE' | 'CHD' | 'JOB' | 'CFG' | 'KNL' | 'NET' | 'ASN'
  | 'ENC' | 'TNC' | 'IMC' | 'IMV' | 'PTS' | 'TLS' | 'APP' | 'ESP' | 'LIB';

export const LEVEL_AUDIT = 0;
export const LEVEL_CTRL = 1;
export type CharonLevel = typeof LEVEL_AUDIT | typeof LEVEL_CTRL;

export const CHARON_WORKER_THREADS = 16;

export interface CharonLine {
  readonly text: string;
  readonly group: CharonGroup | null;
  readonly level: CharonLevel;
  readonly heardByStroke: boolean;
}

export const dbg0 = (group: CharonGroup, text: string): CharonLine => ({ text, group, level: LEVEL_AUDIT, heardByStroke: true });
export const dbg1 = (group: CharonGroup, text: string): CharonLine => ({ text, group, level: LEVEL_CTRL, heardByStroke: true });
export const strokeReply = (text: string): CharonLine => ({ text, group: null, level: LEVEL_CTRL, heardByStroke: true });
export const beforeStrokeListens = (line: CharonLine): CharonLine => ({ ...line, heardByStroke: false });

export interface CharonSyslogRecord {
  readonly priority: number;
  readonly message: string;
}

const LEGACY_SYS_LOGGERS: readonly { readonly facility: number; readonly level: CharonLevel }[] = [
  { facility: SYSLOG_FACILITY.daemon, level: LEVEL_CTRL },
  { facility: SYSLOG_FACILITY.authpriv, level: LEVEL_AUDIT },
];

export function legacySyslogRecords(thread: number, line: CharonLine): CharonSyslogRecord[] {
  if (line.group === null) return [];
  const group = line.group;
  const prefix = `${String(thread).padStart(2, '0')}[${group}] `;
  return LEGACY_SYS_LOGGERS
    .filter(logger => line.level <= logger.level)
    .flatMap(logger => line.text.split('\n').map(part => ({
      priority: priValue(logger.facility, SYSLOG_SEVERITY.informational),
      message: `${prefix}${part}`,
    })));
}
