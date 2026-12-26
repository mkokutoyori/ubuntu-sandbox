import { ORACLE_ERRORS, oracleError, oracleErrorCode } from '../OracleConfig';
import { OracleError } from '../../engine/types/DatabaseError';
import { sameWhateverTheOrder } from './IndexedExpression';
import type { IndexMeta } from '../../engine/storage/BaseStorage';

export function refuseIndex(template: string, ...values: string[]): never {
  const message = oracleError(template, ...values);
  throw new OracleError(oracleErrorCode(message), message.replace(/^ORA-\d+: /, ''));
}

export function columnListSignature(index: Pick<IndexMeta, 'columns' | 'expressions' | 'descending'>): string {
  return index.columns.map((c, i) => `${index.expressions?.[i] == null ? c : sameWhateverTheOrder(index.expressions[i] as string)}${index.descending?.[i] ? ' DESC' : ''}`).join(',');
}

export function isVisible(index: IndexMeta): boolean {
  return index.visible !== false;
}

function sameKind(a: IndexMeta, b: IndexMeta): boolean {
  return a.unique === b.unique && !!a.bitmap === !!b.bitmap && !!a.reverse === !!b.reverse && !!a.local === !!b.local;
}

export function assertColumnListAvailable(candidate: IndexMeta, siblings: IndexMeta[]): void {
  const signature = columnListSignature(candidate);
  for (const other of siblings) {
    if (other.name === candidate.name || columnListSignature(other) !== signature) continue;
    if (sameKind(candidate, other) || (isVisible(candidate) && isVisible(other))) refuseIndex(ORACLE_ERRORS.ORA_01408);
  }
}

export function assertCanBecomeVisible(target: IndexMeta, siblings: IndexMeta[]): void {
  const signature = columnListSignature(target);
  if (siblings.some(o => o.name !== target.name && isVisible(o) && columnListSignature(o) === signature)) refuseIndex(ORACLE_ERRORS.ORA_14147);
}

export function resolveCompressPrefix(requested: number | 'ALL' | undefined, columnCount: number, unique: boolean): number | undefined {
  if (requested === undefined) return undefined;
  const ceiling = unique ? columnCount - 1 : columnCount;
  if (requested === 'ALL') {
    if (ceiling < 1) refuseIndex(ORACLE_ERRORS.ORA_25194);
    return ceiling;
  }
  if (requested < 1 || requested > ceiling) refuseIndex(ORACLE_ERRORS.ORA_25194);
  return requested;
}
