import { parameterDefinition } from './parameterDefinitions';

const STATIC_OUTSIDE_A_PDB: ReadonlySet<string> = new Set(['sessions']);

const SESSION_SLOT_GRANULE = 8;

export function derivedSessions(processes: number): number {
  return Math.ceil((1.5 * processes + 22) / SESSION_SLOT_GRANULE) * SESSION_SLOT_GRANULE;
}

export function isStaticParameter(name: string): boolean {
  const key = name.trim().replace(/"/g, '').toLowerCase();
  return STATIC_OUTSIDE_A_PDB.has(key) || parameterDefinition(key)?.systemModifiable === 'FALSE';
}
