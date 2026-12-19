import type { PSValue } from '../PSEnvironment';
import { PSNumber } from './PSNumber';
import { truthiness } from './PSConvert';
import { describeScalarType } from './PSTypes';

export type BooleanArgument = { readonly ok: true; readonly value: boolean } | { readonly ok: false; readonly message: string };

export function booleanArgument(parameter: string, raw: PSValue): BooleanArgument {
  if (typeof raw === 'boolean' || typeof raw === 'number' || raw instanceof PSNumber) return { ok: true, value: truthiness(raw) };
  const typeName = describeScalarType(raw)?.fullName ?? '';
  return {
    ok: false,
    message: `Cannot process argument transformation on parameter '${parameter}'. `
      + `Cannot convert value "${typeName}" to type "System.Boolean". `
      + 'Boolean parameters accept only Boolean values and numbers, such as $True, $False, 1 or 0.',
  };
}
