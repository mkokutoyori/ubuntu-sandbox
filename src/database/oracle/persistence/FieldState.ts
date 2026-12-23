export type SavedValue =
  | string | number | boolean | null
  | readonly SavedValue[]
  | { readonly [field: string]: SavedValue };

const DATE = '$date';
const MAP = '$map';
const SET = '$set';

export type SavedFields = Readonly<Record<string, SavedValue>>;

export function saved(value: unknown): SavedValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return { [DATE]: value.toISOString() };
  if (value instanceof Map) return { [MAP]: [...value].map(([key, held]) => [saved(key), saved(held)]) };
  if (value instanceof Set) return { [SET]: [...value].map(saved) };
  if (Array.isArray(value)) return value.map(saved);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, held]) => held !== undefined).map(([name, held]) => [name, saved(held)]));
  }
  return value as string | number | boolean;
}

export function revived(value: SavedValue): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(revived);
  const fields = value as { readonly [field: string]: SavedValue };
  if (DATE in fields) return new Date(fields[DATE] as string);
  if (MAP in fields) return new Map((fields[MAP] as readonly (readonly SavedValue[])[]).map(([key, held]) => [revived(key), revived(held)]));
  if (SET in fields) return new Set((fields[SET] as readonly SavedValue[]).map(revived));
  return Object.fromEntries(Object.entries(fields).map(([name, held]) => [name, revived(held)]));
}

function signature(value: unknown, provisionedAt: Date): string {
  return JSON.stringify(saved(value), (name, held) => (name === DATE && Date.parse(held) - provisionedAt.getTime() < PROVISIONING_MS ? 'PROVISIONED' : held));
}

const PROVISIONING_MS = 2_000;

export interface ProvisionedHost {
  readonly host: object;
  readonly provisionedAt: Date;
}

export function changedFields(live: ProvisionedHost, factory: ProvisionedHost, names: readonly string[]): SavedFields {
  const current = live.host as Record<string, unknown>;
  const original = factory.host as Record<string, unknown>;
  return Object.fromEntries(names
    .filter((name) => signature(current[name], live.provisionedAt) !== signature(original[name], factory.provisionedAt))
    .map((name) => [name, saved(current[name])]));
}

export function adoptFields(host: object, state: SavedFields, names: readonly string[]): void {
  const fields = host as Record<string, unknown>;
  for (const name of names) if (state[name] !== undefined) fields[name] = revived(state[name]);
}
