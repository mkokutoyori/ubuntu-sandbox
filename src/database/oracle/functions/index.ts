import { SqlFunctionRegistry } from './SqlFunctionRegistry';
import { stringFunctions } from './stringFunctions';
import { numericFunctions } from './numericFunctions';
import { dateFunctions } from './dateFunctions';
import { conversionFunctions } from './conversionFunctions';
import { nullFunctions } from './nullFunctions';
import { systemFunctions } from './systemFunctions';
import { packageFunctions } from './packageFunctions';
import { regexpFunctions } from './regexpFunctions';
import { extendedFunctions } from './extendedFunctions';

export { SqlFunctionRegistry } from './SqlFunctionRegistry';
export type { SqlFunctionContext, SqlFunctionImpl, SqlFunctionBundle } from './types';

export const EXTENDED_SQL_FUNCTION_NAMES: ReadonlySet<string> = new Set([...Object.keys(regexpFunctions), ...Object.keys(extendedFunctions)].map(name => name.toUpperCase()));

export function createDefaultSqlFunctionRegistry(): SqlFunctionRegistry {
  const registry = new SqlFunctionRegistry();
  registry.registerBundle(stringFunctions);
  registry.registerBundle(numericFunctions);
  registry.registerBundle(dateFunctions);
  registry.registerBundle(conversionFunctions);
  registry.registerBundle(nullFunctions);
  registry.registerBundle(systemFunctions);
  registry.registerBundle(packageFunctions);
  registry.registerBundle(regexpFunctions);
  registry.registerBundle(extendedFunctions);
  return registry;
}
