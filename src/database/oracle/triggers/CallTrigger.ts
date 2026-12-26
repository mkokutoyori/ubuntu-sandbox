import type { TriggerMeta } from '../../engine/storage/BaseStorage';

const OPENING = 'BEGIN ';
const CLOSING = '; END;';

export const CALL_COLUMN_SHIFT = OPENING.length;

export function calledRoutine(action: string): string | null {
  return /^\s*CALL\s+([\s\S]*?)\s*$/i.exec(action)?.[1] ?? null;
}

export const blockCalling = (call: string): string => `${OPENING}${call}${CLOSING}`;

export const cataloguedAction = (trigger: TriggerMeta): string =>
  (trigger.callsRoutine === true ? `${trigger.body.slice(OPENING.length, -CLOSING.length)};` : trigger.body);
