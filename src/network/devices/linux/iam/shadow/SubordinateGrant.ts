import { firstFreeRange, type IdRange } from '../fs/SubordinateIds';
import { idWindow, type IdKind, type NumberDefinition } from './IdAllocation';

export interface SubordinateGrant {
  readonly range?: IdRange;
  readonly refusal?: string;
  readonly exhausted?: boolean;
}

export function delegatesSubordinates(uid: number, define: NumberDefinition): boolean {
  const { min, max } = idWindow('UID', false, define);
  return uid === 0 || (uid >= min && uid <= max);
}

export function nextSubordinateRange(text: string, kind: IdKind, define: NumberDefinition): SubordinateGrant {
  const min = define(`SUB_${kind}_MIN`, 100000);
  const max = define(`SUB_${kind}_MAX`, 600100000);
  const count = define(`SUB_${kind}_COUNT`, 65536);
  if (min > max || count >= max || min + count - 1 > max) {
    return { refusal: `Invalid configuration: SUB_${kind}_MIN (${min}), SUB_${kind}_MAX (${max}), SUB_${kind}_COUNT (${count})` };
  }
  const range = firstFreeRange(text, min, max, count);
  return range === null ? { refusal: `Can't get unique subordinate ${kind} range`, exhausted: true } : { range };
}
