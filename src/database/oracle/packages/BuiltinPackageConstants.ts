import type { Scalar } from '../plsql/PlsqlValue';
import constants from './builtinPackageConstants.json';

const CAPTURED = constants as unknown as Record<string, Readonly<Record<string, Scalar>>>;

export function builtinPackageConstant(packageName: string, name: string): Scalar | undefined {
  const held = CAPTURED[packageName.toUpperCase().replace(/^SYS\./, '')];
  const constant = name.toUpperCase();
  return held !== undefined && Object.prototype.hasOwnProperty.call(held, constant) ? held[constant] : undefined;
}
