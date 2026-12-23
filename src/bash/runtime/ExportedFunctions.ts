import { functionEnvironmentValue } from '@/bash/interpreter/Unparse';
import type { Command } from '@/bash/parser/ASTNode';
import { parseScript } from '@/bash/parser/ParseScript';
import type { Environment } from './Environment';

const EXPORTED_FUNCTION = /^BASH_FUNC_(.+)%%$/;

const variableOf = (name: string): string => `BASH_FUNC_${name}%%`;

export function exportFunction(env: Environment, name: string, body: Command): void {
  env.export(variableOf(name), functionEnvironmentValue(body));
}

export function unexportFunction(env: Environment, name: string): void {
  env.unset(variableOf(name));
}

export function isFunctionExported(env: Environment, name: string): boolean {
  return env.describe(variableOf(name)) !== undefined;
}

export function importFunctions(variables: Readonly<Record<string, string>>, functions: Map<string, Command>): void {
  for (const [variable, value] of Object.entries(variables)) {
    const name = EXPORTED_FUNCTION.exec(variable)?.[1];
    if (name === undefined || functions.has(name) || name.includes('/') || !value.startsWith('() {')) continue;
    try {
      const [unit] = parseScript(`${name} ${value}`).body.commands;
      const command = unit?.first.commands[0];
      if (command?.type === 'FunctionDef') functions.set(name, command.body);
    } catch {
      continue;
    }
  }
}
