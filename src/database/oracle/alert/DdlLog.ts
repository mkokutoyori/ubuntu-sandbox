import type { OracleHostClock } from '../time/OracleHostClock';
import { hostOffsetLabel, hostWallDate } from '../time/OracleHostClock';
import { ORACLE_CONFIG } from '../OracleConfig';
import { ALERT_ORGANIZATION, NORMAL_MESSAGE_LEVEL, escapeXml, type DiagnosticHost } from './AlertLog';

export const DDL_LOGGING_PARAMETER = 'enable_ddl_logging';

const DDL_GROUP = 'diag_adl';
const DDL_MESSAGE_ID = 'opiexe:4850:2946163730';
const STAMP_SILENCE_MS = 1000;

const MAY_BE_DDL = /^\s*(?:CREATE|ALTER|DROP|TRUNCATE|RENAME|\/\*|--)/i;
const COMMENTS = /\/\*[\s\S]*?\*\/|--[^\n]*/g;
const CODE_MODIFIERS = String.raw`(?:OR\s+REPLACE\s+)?(?:(?:NO)?FORCE\s+)?(?:(?:NON)?EDITION(?:ABLE|ING)\s+)?`;
const LOGGED_KINDS = String.raw`(?:(?:GLOBAL|PRIVATE)\s+TEMPORARY\s+TABLE|TABLE|(?:UNIQUE\s+|BITMAP\s+)?INDEX|VIEW|PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE|SEQUENCE|(?:PUBLIC\s+)?SYNONYM|(?:BIGFILE\s+|SMALLFILE\s+)?(?:TEMPORARY\s+|UNDO\s+)?TABLESPACE|PROFILE|CLUSTER|OUTLINE)`;
const LOGGED_DDL = new RegExp(
  String.raw`^(?:CREATE\s+${CODE_MODIFIERS}${LOGGED_KINDS}|(?:ALTER|DROP)\s+${LOGGED_KINDS}|DROP\s+USER|ALTER\s+DATABASE(?!\s+(?:LINK|MOUNT)\b)|TRUNCATE|RENAME)\b`, 'i',
);
const CODE_UNIT = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:(?:NON)?EDITIONABLE\s+)?(?:PROCEDURE|FUNCTION|PACKAGE|TRIGGER|TYPE)\b/i;

export interface DdlLogEntry {
  readonly text: string;
  readonly wallIso: string;
  readonly offset: string;
  readonly pid: number | null;
  readonly stamped: boolean;
}

export function ddlLogPath(sid: string): string {
  return `${ORACLE_CONFIG.DIAG_HOME}/log/ddl_${sid}.log`;
}

export function ddlXmlPath(): string {
  return `${ORACLE_CONFIG.DIAG_HOME}/log/ddl/log.xml`;
}

export function loggedDdlText(sql: string): string | null {
  if (!MAY_BE_DDL.test(sql)) return null;
  const statement = sql.replace(COMMENTS, ' ').trimStart();
  if (!LOGGED_DDL.test(statement)) return null;
  return (CODE_UNIT.test(statement) ? sql : sql.replace(/;\s*$/, '')).replace(/\n+$/, '');
}

export function ddlLogLines(entry: DdlLogEntry): string {
  return `${entry.stamped ? `${entry.wallIso}000${entry.offset}\n` : ''}${DDL_GROUP}:${entry.text}\n`;
}

export function ddlXmlMessage(entry: DdlLogEntry, host: DiagnosticHost, opensFile: boolean): string {
  return [
    `<msg time='${entry.wallIso}${entry.offset}' org_id='${ALERT_ORGANIZATION}' comp_id='rdbms'`,
    ` msg_id='${DDL_MESSAGE_ID}' type='UNKNOWN' group='${DDL_GROUP}'`,
    ` level='${NORMAL_MESSAGE_LEVEL}' host_id='${host.name}' host_addr='${host.address}'`,
    ` pid='${entry.pid ?? ''}'${opensFile ? " version='2'" : ''}>`,
    ` <txt>${escapeXml(entry.text)}`,
    ' </txt>',
    '</msg>',
    '',
  ].join('\n');
}

export class DdlLog {
  private readonly lastMessageAt = new Map<number, number>();

  constructor(private readonly clock: () => OracleHostClock) {}

  noteMessage(sessionSid: number): void {
    this.lastMessageAt.set(sessionSid, this.clock().nowMs());
  }

  entry(sessionSid: number, pid: number | null, text: string): DdlLogEntry {
    const clock = this.clock();
    const now = clock.nowMs();
    const last = this.lastMessageAt.get(sessionSid);
    this.lastMessageAt.set(sessionSid, now);
    return {
      text, pid, wallIso: hostWallDate(clock, now).toISOString().slice(0, -1), offset: hostOffsetLabel(clock),
      stamped: last === undefined || now - last >= STAMP_SILENCE_MS,
    };
  }

  forget(sessionSid: number): void {
    this.lastMessageAt.delete(sessionSid);
  }
}
