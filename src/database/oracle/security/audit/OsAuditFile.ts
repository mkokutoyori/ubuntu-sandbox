import { ORACLE_BUILD_LABEL } from '../../commands/OracleRelease';
import type { AuditEntry } from '../../OracleCatalog';
import { SYSTEM_PRIVILEGE_MAP } from '../systemPrivileges';
import { auditActionNumber } from './classic/AuditActionCatalog';

export interface AuditKernelIdentity {
  readonly sysname: string;
  readonly release: string;
  readonly version: string;
  readonly machine: string;
}

export interface AuditProcessIdentity {
  readonly instanceName: string;
  readonly versionBanner: readonly string[];
  readonly oracleHome: string;
  readonly nodeName: string;
  readonly kernel: AuditKernelIdentity;
  readonly redoThread: number | null;
  readonly orapid: number;
  readonly spid: number;
  readonly image: string;
}

export interface SysAuditFields {
  readonly action: string;
  readonly databaseUser: string;
  readonly privilege: string;
  readonly clientUser: string;
  readonly clientTerminal: string;
  readonly status: number;
  readonly dbid: number | null;
  readonly sessionId: number | null;
  readonly userhost: string;
  readonly clientAddress: string;
  readonly actionNumber: number;
}

export type StandardAuditField = readonly [name: string, value: string | number | null];

const pad = (value: number, width: number): string => String(value).padStart(width, '0');

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

export function osAuditFileName(instanceName: string, spid: number, wall: Date, random: () => number, extension = 'aud'): string {
  const stamp = `${wall.getUTCFullYear()}${pad(wall.getUTCMonth() + 1, 2)}${pad(wall.getUTCDate(), 2)}`
    + `${pad(wall.getUTCHours(), 2)}${pad(wall.getUTCMinutes(), 2)}${pad(wall.getUTCSeconds(), 2)}`
    + `${pad(wall.getUTCMilliseconds() * 1000 + Math.floor(random() * 1000), 6)}${pad(Math.floor(random() * 1_000_000), 6)}`;
  return `${instanceName}_ora_${spid}_${stamp}.${extension}`;
}

export function osAuditFileHeader(path: string, identity: AuditProcessIdentity): string {
  return [
    `Audit file ${path}`,
    ...identity.versionBanner,
    `Build label:    ${ORACLE_BUILD_LABEL}`,
    `ORACLE_HOME:    ${identity.oracleHome}`,
    `System name:\t${identity.kernel.sysname}`,
    `Node name:\t${identity.nodeName}`,
    `Release:\t${identity.kernel.release}`,
    `Version:\t${identity.kernel.version}`,
    `Machine:\t${identity.kernel.machine}`,
    `Instance name: ${identity.instanceName}`,
    `Redo thread mounted by this instance: ${identity.redoThread === null ? '0 <none>' : identity.redoThread}`,
    `Oracle process number: ${identity.orapid}`,
    `Unix process pid: ${identity.spid}, image: ${identity.image}`,
    '',
    '',
  ].join('\n');
}

function recordWithLength(timestamp: string, lengthLine: (length: number) => string, body: readonly string[]): string {
  const length = body.reduce((sum, line) => sum + byteLength(line) + 1, 0) + 1;
  return [timestamp, lengthLine(length), ...body, '', ''].join('\n');
}

export interface OsAuditRecord {
  fileText(timestamp: string): string;
  syslogMessages(): string[];
}

const SYSLOG_BODY_LIMIT = 494;
const SPLIT_LENGTH_DIGITS = 3;
const STANDARD_SYSLOG_LENGTH_EXCESS = 2;

const sysField = (label: string, value: string | number): string => `${label}[${byteLength(String(value))}] '${value}'`;

const splitActionField = (piece: string): string => `ACTION :[${pad(byteLength(piece), SPLIT_LENGTH_DIGITS)}] '${piece}'`;

function piecesOf(text: string, limit: number): string[] {
  const pieces = [''];
  let used = 0;
  for (const character of text) {
    const size = byteLength(character);
    if (used + size > limit) { pieces.push(''); used = 0; }
    pieces[pieces.length - 1] += character;
    used += size;
  }
  return pieces;
}

export function sysAuditRecord(fields: SysAuditFields): OsAuditRecord {
  const action = sysField('ACTION :', fields.action);
  const origin = [
    sysField('DATABASE USER:', fields.databaseUser),
    sysField('PRIVILEGE :', fields.privilege),
    sysField('CLIENT USER:', fields.clientUser),
    sysField('CLIENT TERMINAL:', fields.clientTerminal),
    sysField('STATUS:', fields.status),
    sysField('DBID:', fields.dbid ?? ''),
    sysField('SESSIONID:', fields.sessionId ?? ''),
    sysField('USERHOST:', fields.userhost),
    sysField('CLIENT ADDRESS:', fields.clientAddress),
    sysField('ACTION NUMBER:', fields.actionNumber),
  ];
  const syslogBody = (actionField: string): string => `${[actionField, ...origin].join(' ')} `;
  const syslogMessage = (body: string): string => `LENGTH : '${byteLength(body)}' ${body}`;
  return {
    fileText: timestamp => recordWithLength(timestamp, length => `LENGTH : '${length}'`, [action, ...origin]),
    syslogMessages: () => {
      const whole = syslogBody(action);
      if (byteLength(whole) <= SYSLOG_BODY_LIMIT) return [syslogMessage(whole)];
      return piecesOf(fields.action, SYSLOG_BODY_LIMIT - byteLength(syslogBody(splitActionField(''))))
        .map(piece => syslogMessage(syslogBody(splitActionField(piece))));
    },
  };
}

export interface UnifiedSyslogFields {
  readonly type: number;
  readonly dbid: number;
  readonly sessionId: number;
  readonly clientId: string | null;
  readonly entryId: number;
  readonly statementId: number;
  readonly databaseUser: string;
  readonly currentUser: string;
  readonly action: number;
  readonly returncode: number;
  readonly schema: string | null;
  readonly objectName: string | null;
}

export function unifiedSyslogMessage(fields: UnifiedSyslogFields): string {
  const body = ([
    ['TYPE', fields.type], ['DBID', fields.dbid], ['SESID', fields.sessionId], ['CLIENTID', fields.clientId], ['ENTRYID', fields.entryId],
    ['STMTID', fields.statementId], ['DBUSER', fields.databaseUser], ['CURUSER', fields.currentUser], ['ACTION', fields.action],
    ['RETCODE', fields.returncode], ['SCHEMA', fields.schema], ['OBJNAME', fields.objectName],
  ] as const).map(([name, value]) => `${name}:"${value ?? ''}" `).join('');
  return `LENGTH: '${byteLength(body)}' ${body}`;
}

export function standardAuditRecord(fields: readonly StandardAuditField[]): OsAuditRecord {
  const line = fields
    .filter(([, value]) => value !== null)
    .map(([name, value]) => `${name}:[${byteLength(String(value))}] "${value}"`)
    .join(' ');
  return {
    fileText: timestamp => recordWithLength(timestamp, length => `LENGTH: "${length}"`, [line]),
    syslogMessages: () => [`LENGTH: "${byteLength(line) + STANDARD_SYSLOG_LENGTH_EXCESS}" ${line}`],
  };
}

const PRIVILEGE_NUMBER: ReadonlyMap<string, number> = new Map(SYSTEM_PRIVILEGE_MAP.map(([number, name]) => [name, -number]));

export function standardAuditFields(entry: AuditEntry, dbid: number): StandardAuditField[] {
  if (entry.logoff) {
    return [
      ['SESSIONID', entry.sessionId], ['ENTRYID', 1], ['USERID', entry.username],
      ['ACTION', auditActionNumber(entry.actionName)], ['RETURNCODE', entry.returncode],
      ['LOGOFF$PREAD', entry.logoff.physicalReads], ['LOGOFF$LREAD', entry.logoff.logicalReads],
      ['LOGOFF$LWRITE', entry.logoff.logicalWrites], ['LOGOFF$DEAD', entry.logoff.deadlocks],
      ['DBID', dbid], ['SESSIONCPU', entry.logoff.cpuCentiseconds],
    ];
  }
  const privilege = entry.returncode === 0 && entry.privUsed !== null ? PRIVILEGE_NUMBER.get(entry.privUsed) ?? null : null;
  return [
    ['SESSIONID', entry.sessionId], ['ENTRYID', entry.entryId], ['STATEMENT', entry.statementId],
    ['USERID', entry.username], ['USERHOST', entry.userhost], ['TERMINAL', entry.terminal],
    ['ACTION', auditActionNumber(entry.actionName)], ['RETURNCODE', entry.returncode],
    ['OBJ$CREATOR', entry.objOwner], ['OBJ$NAME', entry.objName], ['COMMENT$TEXT', entry.commentText ?? null],
    ['OS$USERID', entry.osUsername], ['DBID', dbid], ['PRIV$USED', privilege], ['CURRENT_USER', entry.username],
  ];
}
