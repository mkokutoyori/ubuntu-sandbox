import type { ArgumentSpec, EnumValue } from '../../ArgumentTypes';
import type { CommandSpec, CommandStep } from '../../CommandTable';
import type { OptionSpec } from '../../OptionBag';

export type AsaArgs = Readonly<Record<string, string | undefined>>;

export const rest = (name: string, description: string, alternatives: readonly EnumValue[] = [], optional = false): ArgumentSpec => ({
  name, type: 'REST', description, ...(alternatives.length > 0 ? { alternatives, leadingOnly: true } : {}), ...(optional ? { optional: true } : {}),
});

export const word = (name: string, description: string, optional = false): ArgumentSpec => ({ name, type: 'WORD', description, ...(optional ? { optional: true } : {}) });

export const choice = (values: readonly (readonly [string, string])[], name = 'value'): ArgumentSpec => ({
  name, type: 'ENUM', description: 'Value', values: values.map(([keyword, description]) => ({ keyword, description })),
});

export const number = (name: string, description: string, range: readonly [number, number], optional = false): ArgumentSpec => ({
  name, type: 'INT', description, range, ...(optional ? { optional: true } : {}),
});

export const address = (name: string, description: string, optional = false): ArgumentSpec => ({
  name, type: 'IP_ADDR', description, ...(optional ? { optional: true } : {}),
});

export const mask = (name: string, description: string, optional = false): ArgumentSpec => ({
  name, type: 'SUBNET_MASK', description, ...(optional ? { optional: true } : {}),
});

export const ROUTE_MAP: OptionSpec = { keyword: 'route-map', description: 'Route map reference', argument: word('route-map', 'Name of the route map') };

export function asaSpec(
  id: string, path: readonly CommandStep[], description: string, modes: readonly string[],
  run: (args: AsaArgs) => string, undo?: (args: AsaArgs) => string, options?: readonly OptionSpec[],
): CommandSpec {
  return {
    id, path, description, modes, minPrivilege: 15,
    run: (_session: unknown, args: AsaArgs) => run(args),
    ...(options ? { options } : {}),
    ...(undo ? { undo: (_session: unknown, args: AsaArgs) => undo(args), undoOmitsArguments: true } : {}),
  } as unknown as CommandSpec;
}
