import type { SnmpWritable } from '../SnmpAgent';
import type { SnmpValue } from '../types';

const SYSTEM_STRING_MAX = 255;

export function octetString(value: SnmpValue): string {
  return value.value instanceof Uint8Array ? new TextDecoder().decode(value.value) : String(value.value ?? '');
}

export function systemString(apply: (text: string) => void): SnmpWritable {
  return {
    check: (value) => {
      if (value.type !== 'octet-string') return 'wrong-type';
      return octetString(value).length > SYSTEM_STRING_MAX ? 'wrong-length' : 'no-error';
    },
    commit: (value) => apply(octetString(value)),
  };
}
