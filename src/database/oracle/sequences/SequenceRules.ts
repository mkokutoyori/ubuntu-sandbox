import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { OracleError } from '../../engine/types/DatabaseError';
import type { SequenceMeta } from '../../engine/storage/BaseStorage';

export const SEQUENCE_CEILING = 1e28;
export const SEQUENCE_CEILING_TEXT = '9999999999999999999999999999';
export const DEFAULT_SEQUENCE_CACHE = 20;

export interface SequenceOptions {
  startWith?: number;
  incrementBy?: number;
  minValue?: number | 'NOMINVALUE';
  maxValue?: number | 'NOMAXVALUE';
  cache?: number | 'NOCACHE';
  cycle?: boolean;
  order?: boolean;
  keep?: boolean;
}

function refuse(template: string): never {
  const message = oracleError(template);
  throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

function validateBounds(spec: { incrementBy: number; minValue: number; maxValue: number; cache: number; cycle: boolean }, current?: number): void {
  if (spec.incrementBy === 0) refuse(ORACLE_ERRORS.ORA_04002);
  if (spec.minValue >= spec.maxValue) refuse(ORACLE_ERRORS.ORA_04004);
  if (Math.abs(spec.incrementBy) > spec.maxValue - spec.minValue) refuse(ORACLE_ERRORS.ORA_04005);
  if (current !== undefined && spec.minValue > current) refuse(ORACLE_ERRORS.ORA_04007);
  if (current !== undefined && spec.maxValue < current) refuse(ORACLE_ERRORS.ORA_04009);
  if (spec.cache === 1) refuse(ORACLE_ERRORS.ORA_04010);
  if (spec.cycle && spec.cache > Math.ceil((spec.maxValue - spec.minValue) / Math.abs(spec.incrementBy))) refuse(ORACLE_ERRORS.ORA_04013);
}

export function createSequenceMeta(name: string, options: SequenceOptions): SequenceMeta {
  const incrementBy = options.incrementBy ?? 1;
  const descending = incrementBy < 0;
  const minValue = typeof options.minValue === 'number' ? options.minValue : (descending ? -SEQUENCE_CEILING / 10 : 1);
  const maxValue = typeof options.maxValue === 'number' ? options.maxValue : (descending ? -1 : SEQUENCE_CEILING);
  const startWith = options.startWith ?? (descending ? maxValue : minValue);
  const cache = options.cache === 'NOCACHE' ? 0 : (options.cache ?? DEFAULT_SEQUENCE_CACHE);
  if (options.cycle === true && !descending && typeof options.maxValue !== 'number') refuse(ORACLE_ERRORS.ORA_04015);
  validateBounds({ incrementBy, minValue, maxValue, cache, cycle: options.cycle ?? false });
  if (startWith < minValue) refuse(ORACLE_ERRORS.ORA_04006);
  if (startWith > maxValue) refuse(ORACLE_ERRORS.ORA_04008);
  return { name: name.toUpperCase(), currentValue: startWith - incrementBy, startWith, incrementBy, minValue, maxValue, cache, cycle: options.cycle ?? false, order: options.order ?? false, keep: options.keep ?? false };
}

export function alterSequenceMeta(sequence: SequenceMeta, options: SequenceOptions): void {
  if (options.startWith !== undefined) refuse(ORACLE_ERRORS.ORA_02283);
  const incrementBy = options.incrementBy ?? sequence.incrementBy;
  const minValue = options.minValue === 'NOMINVALUE' ? (incrementBy < 0 ? -SEQUENCE_CEILING / 10 : 1) : (options.minValue ?? sequence.minValue);
  const maxValue = options.maxValue === 'NOMAXVALUE' ? (incrementBy < 0 ? -1 : SEQUENCE_CEILING) : (options.maxValue ?? sequence.maxValue);
  const cache = options.cache === 'NOCACHE' ? 0 : (options.cache ?? sequence.cache);
  validateBounds({ incrementBy, minValue, maxValue, cache, cycle: options.cycle ?? sequence.cycle }, (sequence.issued ?? 0) > 0 ? sequence.currentValue : undefined);
  sequence.cacheFlushedAt = { lastNumber: sequence.currentValue + incrementBy, issued: sequence.issued ?? 0 };
  sequence.incrementBy = incrementBy;
  sequence.minValue = minValue;
  sequence.maxValue = maxValue;
  sequence.cache = cache;
  if (options.cycle !== undefined) sequence.cycle = options.cycle;
  if (options.order !== undefined) sequence.order = options.order;
  if (options.keep !== undefined) sequence.keep = options.keep;
}

export function restartSequence(sequence: SequenceMeta, startWith?: number): void {
  const target = startWith ?? (sequence.incrementBy < 0 ? sequence.maxValue : sequence.minValue);
  if (target < sequence.minValue) refuse(ORACLE_ERRORS.ORA_04006);
  if (target > sequence.maxValue) refuse(ORACLE_ERRORS.ORA_04008);
  sequence.currentValue = target - sequence.incrementBy;
  sequence.cacheFlushedAt = { lastNumber: target, issued: sequence.issued ?? 0 };
}

export function sequenceLastNumber(s: SequenceMeta): number {
  const start = s.cacheFlushedAt?.lastNumber ?? s.startWith ?? s.currentValue + s.incrementBy;
  const issued = (s.issued ?? 0) - (s.cacheFlushedAt?.issued ?? 0);
  if (issued === 0) return start;
  const cache = s.cache > 1 ? s.cache : 1;
  const step = Math.abs(s.incrementBy);
  const room = s.incrementBy > 0 ? s.maxValue - start : start - s.minValue;
  const firstSegment = Math.floor(room / step) + 1;
  if (!s.cycle) return start + Math.min(Math.ceil(issued / cache) * cache, firstSegment) * s.incrementBy;
  const wrapValue = s.incrementBy > 0 ? s.minValue : s.maxValue;
  const perCycle = Math.floor((s.maxValue - s.minValue) / step) + 1;
  const nextAfter = (segmentStart: number, segmentLength: number, position: number): number => {
    const reserved = Math.min(Math.ceil(position / cache) * cache, segmentLength);
    return segmentStart + reserved * s.incrementBy;
  };
  if (issued <= firstSegment) return nextAfter(start, firstSegment, issued);
  return nextAfter(wrapValue, perCycle, ((issued - firstSegment - 1) % perCycle) + 1);
}

export function discardSequenceCache(sequence: SequenceMeta): void {
  const lastNumber = sequenceLastNumber(sequence);
  sequence.currentValue = lastNumber - sequence.incrementBy;
  sequence.cacheFlushedAt = { lastNumber, issued: sequence.issued ?? 0 };
}
