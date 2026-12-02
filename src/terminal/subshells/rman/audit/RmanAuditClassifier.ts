import { rmanErrorMessage, type RmanError } from '../core/RmanError';
import { RMAN_ERRORS } from '../core/RmanMessages';

export const RMAN_AUDITED_OPERATIONS = ['BACKUP', 'RESTORE', 'RECOVER', 'CHANGE', 'DELETE', 'CROSSCHECK'] as const;

export type RmanAuditedOperation = typeof RMAN_AUDITED_OPERATIONS[number];

export type RmanObjectType =
  'DB FULL' | 'RECVR AREA' | 'DB INCR' | 'DATAFILE FULL' | 'DATAFILE INCR' | 'ARCHIVELOG' | 'CONTROLFILE' | 'SPFILE';

export type RmanDeviceType = 'DISK' | 'SBT_TAPE';

export interface RmanAuditClass {
  operation: RmanAuditedOperation;
  objectType: RmanObjectType | null;
  deviceType: RmanDeviceType;
}

export interface RmanAuditRecord extends RmanAuditClass {
  sessionKey: string;
  user: string;
  returncode: number;
  commandText: string;
}

function objectTypeOf(upper: string): RmanObjectType | null {
  const incremental = /\bINCREMENTAL\b/.test(upper);
  if (/\bDATABASE\b/.test(upper)) return incremental ? 'DB INCR' : 'DB FULL';
  if (/\bRECOVERY\s+AREA\b/.test(upper)) return 'RECVR AREA';
  if (/\b(DATAFILE|TABLESPACE)\b/.test(upper)) return incremental ? 'DATAFILE INCR' : 'DATAFILE FULL';
  if (/\bARCHIVELOG\b/.test(upper)) return 'ARCHIVELOG';
  if (/\bCONTROLFILE\b/.test(upper)) return 'CONTROLFILE';
  if (/\bSPFILE\b/.test(upper)) return 'SPFILE';
  return null;
}

export function classifyRmanCommand(command: string): RmanAuditClass | null {
  const upper = command.trim().toUpperCase();
  const verb = /^([A-Z]+)/.exec(upper)?.[1];
  const operation = RMAN_AUDITED_OPERATIONS.find((candidate) => candidate === verb);
  if (!operation) return null;
  const objectType = objectTypeOf(upper);
  const wholeDatabaseWithRecoveryArea = operation === 'BACKUP' && /\bRECOVERY\s+AREA\b/.test(upper) && !/\bDATABASE\b/.test(upper);
  return {
    operation,
    objectType: wholeDatabaseWithRecoveryArea ? 'RECVR AREA' : objectType,
    deviceType: /DEVICE\s+TYPE\s+'?SBT/.test(upper) ? 'SBT_TAPE' : 'DISK',
  };
}

const STACK_FRAMING = new Set([569, 571, 3002, 3009, 3014]);

export function rmanReturnCode(text: string): number {
  const numbers = [...text.matchAll(/RMAN-(\d{5})/g)].map((m) => Number(m[1]));
  return numbers.find((n) => !STACK_FRAMING.has(n)) ?? (numbers.length > 0 ? numbers[0] : 1);
}

export function rmanOutcomeCode(outcome: { ok: true; value: readonly string[] } | { ok: false; error: RmanError }): number {
  if (outcome.ok === false) return rmanReturnCode(rmanErrorMessage(outcome.error));
  const text = outcome.value.join('\n');
  return text.includes(RMAN_ERRORS.RMAN_00569) ? rmanReturnCode(text) : 0;
}
