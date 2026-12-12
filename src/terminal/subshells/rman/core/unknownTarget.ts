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

function lookupLine(line: string, viaCatalog: boolean): string {
  return viaCatalog ? rmanMessage(RMAN_ERRORS.RMAN_06004_CATALOG_ERROR, line) : line;
}

export function unknownTargetFailure(known: readonly KnownDatafile[], scope: TargetScope, leading: readonly string[] = [], viaCatalog = false): RmanError | null {
  for (const text of (scope.fileNo ?? '').split(',').map(part => part.trim()).filter(Boolean)) {
    if (!known.some(file => file.fileNo === Number(text))) {
      return rmanStack(...leading, lookupLine(RMAN_ERRORS.RMAN_20201, viaCatalog), rmanMessage(RMAN_ERRORS.RMAN_06010, text));
    }
  }
  for (const name of (scope.tablespace ?? '').split(',').map(part => part.trim().toUpperCase()).filter(Boolean)) {
    if (!known.some(file => file.tablespace.toUpperCase() === name)) {
      return rmanStack(...leading, lookupLine(RMAN_ERRORS.RMAN_20202, viaCatalog), rmanMessage(RMAN_ERRORS.RMAN_06019, name));
    }
  }
  return null;
}

const COPY_CHANNEL = ['allocated channel: ORA_DISK_1', 'channel ORA_DISK_1: SID=100 device type=DISK'];

export function unknownCopyTargetFailure(
  specification: string, known: readonly KnownDatafile[], verb: string, failedAt: string, withChannel = true,
): RmanError | null {
  const fileNo = /\bOF DATAFILE (\d+)\b/i.exec(specification)?.[1];
  const tablespace = /\bOF TABLESPACE (\S+)/i.exec(specification)?.[1];
  const failure = unknownTargetFailure(known, { fileNo, tablespace }, [rmanMessage(RMAN_ERRORS.RMAN_03002_FAILURE_AT, verb, failedAt)]);
  return failure === null || !withChannel ? failure : { ...failure, preamble: COPY_CHANNEL };
}
