import type { PSValue } from '../PSEnvironment';
import { PSRuntimeError } from '../PSRuntimeError';
import { PSNumber } from './PSNumber';
import { truthiness } from './PSConvert';
import { describeScalarType } from './PSTypes';

export type BooleanArgument = { readonly ok: true; readonly value: boolean } | { readonly ok: false; readonly message: string };

const BINDING_TRANSFORMATION = 'System.Management.Automation.ParameterBindingArgumentTransformationException';

export function bindBooleanParameters(parameters: readonly string[], named: Record<string, PSValue>): void {
  for (const parameter of parameters) {
    const key = parameter.toLowerCase();
    if (named[key] === undefined) continue;
    const bound = booleanArgument(parameter, named[key]);
    if (bound.ok === false) {
      const error = new PSRuntimeError(bound.message, BINDING_TRANSFORMATION);
      error.errorId = 'ParameterArgumentTransformationError';
      throw error;
    }
    named[key] = bound.value;
  }
}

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
