import { rmanErrorMessage, type RmanError } from '../core/RmanError';
import { RMAN_ERRORS } from '../core/RmanMessages';
import type { RmanStatusKey } from '@/database/oracle/events';

export type RmanObjectType =
  'DB Full' | 'DB Incr' | 'DF Full' | 'DF Incr' | 'Archivelog' | 'Controlfile' | 'SP File' | 'Rcv Area' | 'Backupset' | 'None';

export type RmanDeviceType = 'Disk' | 'None';

export interface RmanAuditClass {
  operation: string;
  objectType: RmanObjectType;
  deviceType: RmanDeviceType;
}

export interface RmanAuditRecord extends RmanAuditClass {
  session: RmanStatusKey | null;
  user: string;
  returncode: number;
}

function objectTypeOf(upper: string): RmanObjectType {
  const incremental = /\bINCREMENTAL\b/.test(upper);
  if (/\bDATABASE\b/.test(upper)) return incremental ? 'DB Incr' : 'DB Full';
  if (/\bRECOVERY\s+AREA\b/.test(upper)) return 'Rcv Area';
  if (/\b(DATAFILE|TABLESPACE)\b/.test(upper)) return incremental ? 'DF Incr' : 'DF Full';
  if (/\bARCHIVELOG\b/.test(upper)) return 'Archivelog';
  if (/\bCONTROLFILE\b/.test(upper)) return 'Controlfile';
  if (/\bSPFILE\b/.test(upper)) return 'SP File';
  return incremental ? 'DB Incr' : 'DB Full';
}

function classOf(operation: string, objectType: RmanObjectType, readOnly = false): RmanAuditClass {
  return { operation, objectType, deviceType: readOnly ? 'None' : 'Disk' };
}

export function classifyRmanCommand(command: string): RmanAuditClass[] | null {
  const upper = command.trim().toUpperCase();
  const verb = /^([A-Z]+)/.exec(upper)?.[1];
  switch (verb) {
    case 'LIST':
      return [classOf('List', /^LIST\s+INCARNATION\b/.test(upper) ? 'None' : objectTypeOf(upper), true)];
    case 'REPORT':
      if (/^REPORT\s+SCHEMA\b/.test(upper)) return [classOf('Report Schema', 'None', true)];
      if (/\bOBSOLETE\b/.test(upper)) return [classOf('Report Obsolete', 'None', true)];
      return [classOf('Report', objectTypeOf(upper), true)];
    case 'VALIDATE':
      return /^VALIDATE\s+(BACKUPSET|BACKUPPIECE)\b/.test(upper) ? [classOf('validate', 'None')] : [classOf('validate', objectTypeOf(upper))];
    case 'BACKUP': {
      if (/^BACKUP\s+VALIDATE\b/.test(upper)) return [classOf('Backup Validate', objectTypeOf(upper))];
      if (/^BACKUP\s+BACKUPSET\b/.test(upper)) return [classOf('Backup', 'Backupset')];
      const main = classOf('Backup', objectTypeOf(upper));
      return /\bPLUS\s+ARCHIVELOG\b/.test(upper) ? [main, classOf('Backup', 'Archivelog')] : [main];
    }
    case 'RESTORE':
      if (/\bPREVIEW\b/.test(upper)) return [classOf('Restore Preview', objectTypeOf(upper))];
      return [classOf(/\bVALIDATE\b/.test(upper) ? 'Restore Validate' : 'Restore', objectTypeOf(upper))];
    case 'RECOVER':
      if (/^RECOVER\s+COPY\b/.test(upper)) return [classOf('BACKUP COPYROLLFORW', /\bDATABASE\b/.test(upper) ? 'DB Incr' : 'DF Incr')];
      return [classOf('Recover', objectTypeOf(upper))];
    case 'CHANGE': {
      if (/\bCROSSCHECK\b/.test(upper)) return [classOf('Crosscheck', objectTypeOf(upper))];
      const status = /\b(UNAVAILABLE|AVAILABLE)\s*$/.exec(upper)?.[1];
      if (status === undefined) return null;
      const operation = status === 'AVAILABLE' ? 'Change Available' : 'Change Unavailable';
      return [classOf(operation, /^CHANGE\s+(BACKUPSET|BACKUPPIECE)\b/.test(upper) ? 'None' : objectTypeOf(upper))];
    }
    case 'DELETE':
      return /\bOBSOLETE\b/.test(upper) ? [classOf('Delete Obsolete', 'None')] : [classOf('Delete', objectTypeOf(upper))];
    case 'CROSSCHECK':
      return [classOf('Crosscheck', objectTypeOf(upper))];
    case 'DUPLICATE':
      return [{ operation: 'Duplicate Db', objectType: 'None', deviceType: 'None' }];
    case 'RESYNC':
      return [{ operation: 'resync', objectType: 'None', deviceType: 'None' }];
    default:
      return null;
  }
}

export function isRmanParseRefusal(outcome: { ok: true; value: readonly string[] } | { ok: false; error: RmanError }): boolean {
  return outcome.ok === false && (outcome.error.code === 'RMAN_01009' || rmanErrorMessage(outcome.error).includes(RMAN_ERRORS.RMAN_00558));
}

export function matchedNothing(outcome: { ok: true; value: readonly string[] } | { ok: false; error: RmanError }): boolean {
  return outcome.ok === true && outcome.value.some(line => /does not match any/.test(line));
}
