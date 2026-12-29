export interface InfEntry {
  readonly key: string;
  readonly value: string;
}

const unquoted = (value: string): string => value.trim().replace(/^"([^"]*)"$/, '$1');

export function sectionsOfInf(text: string): ReadonlyMap<string, readonly InfEntry[]> {
  const sections = new Map<string, InfEntry[]>();
  let current: InfEntry[] | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;(?=(?:[^"]*"[^"]*")*[^"]*$).*$/, '').trim();
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header !== null) {
      const name = header[1].trim().toLowerCase();
      current = sections.get(name) ?? [];
      sections.set(name, current);
      continue;
    }
    const at = line.indexOf('=');
    if (at > 0) current?.push({ key: line.slice(0, at).trim(), value: unquoted(line.slice(at + 1)) });
  }
  return sections;
}
