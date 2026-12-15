import { parameterDefinition } from './parameterDefinitions';

const STATIC_OUTSIDE_A_PDB: ReadonlySet<string> = new Set(['sessions']);

export function isStaticParameter(name: string): boolean {
  const key = name.trim().replace(/"/g, '').toLowerCase();
  return STATIC_OUTSIDE_A_PDB.has(key) || parameterDefinition(key)?.systemModifiable === 'FALSE';
}
