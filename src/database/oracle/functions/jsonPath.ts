export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

const STEP = /\.\*|\.[A-Za-z_][\w$]*|\."[^"]+"|\["[^"]+"\]|\[\d+\]|\[\*\]/g;

export function parseJson(text: string): JsonValue | undefined {
  try { return JSON.parse(text) as JsonValue; } catch { return undefined; }
}

export function jsonPathMatches(root: JsonValue, path: string): JsonValue[] {
  const steps = path.trim().replace(/^\$/, '').match(STEP) ?? [];
  let current: JsonValue[] = [root];
  for (const step of steps) {
    const next: JsonValue[] = [];
    for (const value of current) {
      if (value === null || typeof value !== 'object') continue;
      if (step === '[*]') { if (Array.isArray(value)) next.push(...value); else next.push(value); continue; }
      if (step === '.*') { if (!Array.isArray(value)) next.push(...Object.values(value)); continue; }
      if (/^\[\d+\]$/.test(step)) { if (Array.isArray(value) && value[Number(step.slice(1, -1))] !== undefined) next.push(value[Number(step.slice(1, -1))]); continue; }
      const key = step.replace(/^\.|^\["|"\]$|^"|"$/g, '').replace(/^"|"$/g, '');
      const members = Array.isArray(value) ? value : [value];
      for (const member of members) {
        if (member !== null && typeof member === 'object' && !Array.isArray(member) && (member as { [key: string]: JsonValue })[key] !== undefined) next.push((member as { [key: string]: JsonValue })[key]);
      }
    }
    current = next;
  }
  return current;
}
