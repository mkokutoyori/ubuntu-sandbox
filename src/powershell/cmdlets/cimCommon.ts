import type { CmdletContext } from './CmdletContext';
import type { PSValue } from '@/powershell/runtime/PSEnvironment';
import { psValueToString } from '@/powershell/runtime/PSExpansion';
import { missingMandatoryMessage } from '@/powershell/runtime/semantics/ParameterBindingMessages';

export function remoteCimRefusal(ctx: CmdletContext, cmdlet: string): string | null {
  const session = ctx.named['cimsession'];
  if (session === undefined) return null;
  const named = psValueToString(session);
  return `${cmdlet} : A CimSession to '${named}' cannot be opened: remote CIM is not `
    + 'available in this simulator. Run the command on that computer instead.';
}

export function notInSet(parameter: string, given: string, values: readonly string[]): string {
  return `Cannot validate argument on parameter '${parameter}'. The argument "${given}" does not belong to the set "${values.join(',')}" specified by the ValidateSet attribute. Supply an argument that is in the set and then try the command again.`;
}

export const AMBIGUOUS_PARAMETER_SET = 'Parameter set cannot be resolved using the specified named parameters. '
  + 'One or more parameters issued cannot be used together or an insufficient number of parameters were provided.';

export function fail(ctx: CmdletContext, cmdlet: string, message: string | null): null {
  if (message !== null) ctx.emitError(`${cmdlet} : ${message}`);
  return null;
}

export function missingParameter(ctx: CmdletContext, cmdlet: string, parameter: string): null {
  return fail(ctx, cmdlet, missingMandatoryMessage([parameter]));
}

export function asList(raw: PSValue | undefined): string[] | undefined {
  if (raw === undefined || raw === null) return undefined;
  return (Array.isArray(raw) ? raw : [raw]).map(psValueToString);
}

export function asBoolean(raw: PSValue | undefined): boolean | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'boolean') return raw;
  const text = psValueToString(raw).trim().toLowerCase();
  if (text === 'true' || text === '1') return true;
  if (text === 'false' || text === '0') return false;
  return undefined;
}

export function isSwitch(raw: PSValue | undefined): boolean {
  return raw === true || (raw !== undefined && raw !== null && raw !== false && asBoolean(raw) === true);
}

export function choiceOf<T extends string>(
  ctx: CmdletContext, cmdlet: string, parameter: string, allowed: readonly T[],
): T | undefined | null {
  const raw = ctx.named[parameter.toLowerCase()];
  if (raw === undefined || raw === null) return undefined;
  const given = psValueToString(raw);
  const found = allowed.find(value => value.toLowerCase() === given.toLowerCase());
  if (found !== undefined) return found;
  fail(ctx, cmdlet, notInSet(parameter, given, allowed));
  return null;
}
