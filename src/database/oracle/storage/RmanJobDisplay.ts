const DISPLAY_UNITS: ReadonlyArray<readonly [number, string]> = [
  [1024 ** 5, 'P'],
  [1024 ** 4, 'T'],
  [1024 ** 3, 'G'],
  [1024 ** 2, 'M'],
  [1024, 'K'],
];

export function displaySize(bytes: number): string {
  const [size, name] = DISPLAY_UNITS.find(([threshold]) => bytes >= threshold) ?? DISPLAY_UNITS[DISPLAY_UNITS.length - 1];
  return `${(bytes / size).toFixed(2)}${name}`;
}

export function displayDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor((seconds % 3600) / 60))}:${pad(seconds % 60)}`;
}
