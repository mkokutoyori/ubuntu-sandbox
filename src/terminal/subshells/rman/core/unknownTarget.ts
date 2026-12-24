import type { RmanError } from './RmanError';
import { RMAN_ERRORS, rmanMessage, rmanStack } from './RmanMessages';

interface KnownDatafile {
  readonly fileNo: number;
  readonly tablespace: string;
}

interface TargetScope {
  readonly fileNo?: string;
  readonly tablespace?: string;
}

export function unknownTargetFailure(known: readonly KnownDatafile[], scope: TargetScope, leading: readonly string[] = []): RmanError | null {
  const lines = unknownTargetLines(known, scope);
  return lines === null ? null : rmanStack(...leading, ...lines);
}

export function unknownTargetLines(known: readonly KnownDatafile[], scope: TargetScope): readonly string[] | null {
  for (const text of (scope.fileNo ?? '').split(',').map(part => part.trim()).filter(Boolean)) {
    if (!known.some(file => file.fileNo === Number(text))) {
      return [RMAN_ERRORS.RMAN_20201, rmanMessage(RMAN_ERRORS.RMAN_06010, text)];
    }
  }
  for (const name of (scope.tablespace ?? '').split(',').map(part => part.trim().toUpperCase()).filter(Boolean)) {
    if (!known.some(file => file.tablespace.toUpperCase() === name)) {
      return [RMAN_ERRORS.RMAN_20202, rmanMessage(RMAN_ERRORS.RMAN_06019, name)];
    }
  }
  return null;
}
