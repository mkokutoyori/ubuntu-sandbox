export type IdKind = 'UID' | 'GID';

export interface IdWindow {
  readonly min: number;
  readonly max: number;
  readonly preferredMin: number;
}

export type NumberDefinition = (key: string, fallback: number) => number;

export function idWindow(kind: IdKind, system: boolean, define: NumberDefinition): IdWindow {
  const regularMin = define(`${kind}_MIN`, 1000);
  if (!system) return { min: regularMin, max: define(`${kind}_MAX`, 60000), preferredMin: regularMin };
  return { min: define(`SYS_${kind}_MIN`, 101), max: define(`SYS_${kind}_MAX`, regularMin - 1), preferredMin: 1 };
}

export function windowRefusal(kind: IdKind, system: boolean, window: IdWindow, define: NumberDefinition): string | null {
  if (window.max >= window.min) return null;
  return system
    ? `Invalid configuration: SYS_${kind}_MIN (${window.min}), ${kind}_MIN (${define(`${kind}_MIN`, 1000)}), SYS_${kind}_MAX (${window.max})`
    : `Invalid configuration: ${kind}_MIN (${window.min}), ${kind}_MAX (${window.max})`;
}

function firstFree(used: ReadonlySet<number>, from: number, to: number): number | null {
  const step = from <= to ? 1 : -1;
  for (let id = from; step * id <= step * to; id += step) if (!used.has(id)) return id;
  return null;
}

export function nextFreeId(taken: Iterable<number>, window: IdWindow, system: boolean, preferred?: number): number | null {
  const used = new Set(taken);
  const { min, max } = window;
  if (preferred !== undefined && preferred >= window.preferredMin && preferred <= max && !used.has(preferred)) return preferred;
  const inside = [...used].filter((id) => id >= min && id <= max);
  if (system) {
    const below = inside.reduce((lowest, id) => Math.min(lowest, id - 1), max);
    return (below >= min ? firstFree(used, below, min) : null) ?? firstFree(used, max, min);
  }
  const above = inside.reduce((highest, id) => Math.max(highest, id + 1), min);
  return (above <= max ? firstFree(used, above, max) : null) ?? firstFree(used, min, max);
}
