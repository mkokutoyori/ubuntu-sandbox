import type { Command } from '@/bash/parser/ASTNode';
import { builtinCall } from './BuiltinOptions';
import type { BuiltinResult } from './Builtins';
import type { Environment } from './Environment';
import { evaluateArithmetic } from './Expansion';
import { unexportFunction } from './ExportedFunctions';

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ELEMENT = /^([A-Za-z_][A-Za-z0-9_]*)\[(.+)\]$/s;

export function runUnset(args: readonly string[], env: Environment, functions: Map<string, Command>): BuiltinResult {
  const { operands, letters } = builtinCall('unset', args);
  if (letters.has('f') && letters.has('v')) {
    return { output: '', stderr: 'bash: unset: cannot simultaneously unset a function and a variable\n', exitCode: 1 };
  }
  let errors = '';
  let failed = false;
  const refuse = (message: string): void => { errors += `bash: unset: ${message}\n`; failed = true; };
  const removeFunction = (name: string): void => {
    if (!functions.has(name)) return;
    if (env.isFunctionReadonly(name)) return refuse(`${name}: cannot unset: readonly function`);
    functions.delete(name);
    unexportFunction(env, name);
  };
  const removeElement = (name: string, subscript: string): void => {
    const variable = env.describe(name);
    if (variable === undefined) return;
    if (variable.attributes.readonly) return refuse(`${name}: cannot unset: readonly variable`);
    if (variable.kind === 'indexed' && (subscript === '@' || subscript === '*')) return env.emptyArray(name);
    if (variable.kind === 'associative') return env.unsetAssocElement(name, subscript);
    const index = Number(evaluateArithmetic(subscript, env));
    if (variable.kind === 'indexed') return env.unsetArrayElement(name, index);
    if (index !== 0) return refuse(`${name}: not an array variable`);
    env.unset(name);
  };
  const remove = (word: string): void => {
    if (letters.has('f')) return removeFunction(word);
    if (letters.has('n')) return IDENTIFIER.test(word) ? env.unsetReference(word) : refuse(`\`${word}': not a valid identifier`);
    const element = ELEMENT.exec(word);
    if (element !== null) return removeElement(env.resolveName(element[1]), element[2]);
    if (!IDENTIFIER.test(word)) return letters.has('v') ? refuse(`\`${word}': not a valid identifier`) : removeFunction(word);
    const name = env.resolveName(word);
    const variable = env.describe(name);
    if (variable === undefined) return letters.has('v') ? undefined : removeFunction(word);
    if (variable.attributes.readonly) return refuse(`${name}: cannot unset: readonly variable`);
    env.unset(name);
  };
  for (const word of operands) remove(word);
  return { output: '', exitCode: failed ? 1 : 0, ...(errors === '' ? {} : { stderr: errors }) };
}
