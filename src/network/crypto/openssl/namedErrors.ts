import { COMMON_REASONS, LIBRARY_NAMES, LIBRARY_REASONS } from './errorReasons';
import type { QueuedError } from './OpenSslErrorQueue';

const LIBRARY_SHIFT = 23;

export const LIBRARY = { evp: 6, pem: 9, asn1: 13, pkcs7: 33, x509v3: 34, pkcs12: 35, cms: 46, ts: 47, ess: 54, provider: 57 } as const;

function reasonNumber(library: number, reason: string): number {
  for (const reasons of [LIBRARY_REASONS.get(library), COMMON_REASONS]) {
    for (const [number, text] of reasons ?? []) if (text === reason) return number;
  }
  return 0;
}

export function namedError(library: number, reason: string, routine: string, file: string, line: number, data?: string): QueuedError {
  return {
    code: library * 2 ** LIBRARY_SHIFT + reasonNumber(library, reason), library: LIBRARY_NAMES.get(library) ?? '', routine, reason, file, line,
    ...(data === undefined ? {} : { data }),
  };
}

export const unsupportedCommand = (name: string, value: string): QueuedError => namedError(
  LIBRARY.evp, 'command not supported', 'default_fixup_args', '../crypto/evp/ctrl_params_translate.c', 580, `[action:2, state:4] name=${name}, value=${value}`,
);
