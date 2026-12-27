import { writtenName } from '../naming/QuotedNames';
import { hostOffsetLabel, hostWallDate, type OracleHostClock } from '../time/OracleHostClock';
import { ORACLE_CONFIG } from '../OracleConfig';

export interface AlertLogEntry {
  readonly recordId: number;
  readonly atMs: number;
  readonly wallIso: string;
  readonly offset: string;
  readonly text: string;
}

export interface DiagnosticHost {
  readonly name: string;
  readonly address: string;
}

export const ALERT_ORGANIZATION = 'oracle';
export const UNKNOWN_MESSAGE_TYPE = 1;
export const NORMAL_MESSAGE_LEVEL = 16;

export function databaseAlertXmlPath(): string {
  return `${ORACLE_CONFIG.DIAG_ALERT}/log.xml`;
}

const second = (entry: Pick<AlertLogEntry, 'wallIso'>): string => entry.wallIso.slice(0, 19);

export const escapeXml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&apos;').replace(/"/g, '&quot;');

export function alertXmlMessage(entry: Pick<AlertLogEntry, 'wallIso' | 'offset' | 'text'>, component: string, host: DiagnosticHost): string {
  return [
    `<msg time='${entry.wallIso}${entry.offset}' org_id='${ALERT_ORGANIZATION}' comp_id='${component}'`,
    ` type='UNKNOWN' level='${NORMAL_MESSAGE_LEVEL}' host_id='${host.name}'`,
    ` host_addr='${host.address}'>`,
    ` <txt>${escapeXml(entry.text)}`,
    ' </txt>',
    '</msg>',
    '',
  ].join('\n');
}

export function adrciAlertLines(shown: ReadonlyArray<Pick<AlertLogEntry, 'wallIso' | 'offset' | 'text'>>): string[] {
  return shown.flatMap((entry, index) => {
    const stamped = index > 0 && second(shown[index - 1]) === second(entry);
    return [...(stamped ? [] : [`${entry.wallIso.replace('T', ' ')}000 ${entry.offset}`]), ...entry.text.split('\n')];
  });
}

export class AlertLog {
  private readonly recorded: AlertLogEntry[] = [];
  private readonly lines: string[] = [];

  constructor(private readonly clock: () => OracleHostClock) {}

  append(message: string): string {
    const text = writtenName(message);
    const clock = this.clock();
    const atMs = clock.nowMs();
    return this.record({
      recordId: this.recorded.length + 1, atMs, wallIso: hostWallDate(clock, atMs).toISOString().slice(0, -1), offset: hostOffsetLabel(clock), text,
    });
  }

  adopt(entries: readonly AlertLogEntry[]): void {
    this.recorded.length = 0;
    this.lines.length = 0;
    for (const entry of entries) this.record({ ...entry });
  }

  private record(entry: AlertLogEntry): string {
    const previous = this.recorded[this.recorded.length - 1];
    this.recorded.push(entry);
    const written = entry.text.split('\n');
    if (previous === undefined || second(previous) !== second(entry)) written.unshift(`${entry.wallIso}000${entry.offset}`);
    this.lines.push(...written);
    return written.join('\n');
  }

  entries(): readonly AlertLogEntry[] {
    return this.recorded;
  }

  fileLines(): string[] {
    return [...this.lines];
  }
}
