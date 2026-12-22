const FALLBACK_MEMORY_BYTES = 4 * 1024 * 1024 * 1024;

export function physicalMemoryBytes(files: { readFile(path: string): string | null }): number {
  const meminfo = files.readFile('/proc/meminfo') ?? '';
  const match = /^MemTotal:\s+(\d+)\s+kB/m.exec(meminfo);
  return match === null ? FALLBACK_MEMORY_BYTES : Number(match[1]) * 1024;
}
