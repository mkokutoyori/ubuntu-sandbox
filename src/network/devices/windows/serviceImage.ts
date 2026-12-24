const withExtension = (path: string): string => (/\.[^\\.]+$/.test(path) ? path : `${path}.exe`);

export function launchCandidates(commandLine: string): string[] {
  const line = commandLine.trim();
  if (line.startsWith('"')) return [withExtension(line.slice(1).split('"')[0])];
  const words = line.split(' ');
  return words.map((_, index) => withExtension(words.slice(0, index + 1).join(' ')));
}

export function launchedImage(commandLine: string, isFile: (path: string) => boolean): string | null {
  return launchCandidates(commandLine).find(isFile) ?? null;
}
