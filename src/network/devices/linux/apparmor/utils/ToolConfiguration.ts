export interface ToolConfiguration {
  value(section: string, key: string): string | null;
  entries(section: string): readonly (readonly [key: string, value: string])[];
}

export function toolConfigurationOf(text: string): ToolConfiguration {
  const sections = new Map<string, Map<string, string>>();
  let current = new Map<string, string>();
  for (const line of text.split('\n').map((raw) => raw.trim())) {
    if (line === '' || line.startsWith('#')) continue;
    const heading = /^\[(.+)\]$/.exec(line);
    if (heading !== null) {
      current = new Map();
      sections.set(heading[1], current);
      continue;
    }
    const equals = line.indexOf('=');
    if (equals > 0) current.set(line.slice(0, equals).trim(), line.slice(equals + 1).trim());
  }
  return {
    value: (section, key) => sections.get(section)?.get(key) ?? null,
    entries: (section) => [...(sections.get(section) ?? [])],
  };
}
