export interface RegistryValueReader {
  getItemPropertyValues(path: string): Record<string, unknown> | null | undefined;
}

export function readRegistryValue(registry: RegistryValueReader, path: string, name: string): unknown {
  const wanted = name.toLowerCase();
  return Object.entries(registry.getItemPropertyValues(path) ?? {}).find(([key]) => key.toLowerCase() === wanted)?.[1];
}
