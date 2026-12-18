const isAscii = (text: string): boolean => [...text].every((char) => char.charCodeAt(0) < 128);

function afterPrefix(url: string, prefixes: readonly string[]): string | null {
  const prefix = prefixes.find((candidate) => url.startsWith(candidate));
  return prefix === undefined ? null : url.slice(prefix.length);
}

export function httpUrlIsValid(url: string): boolean {
  const rest = afterPrefix(url, ['http://', 'https://']);
  return rest !== null && rest !== '' && isAscii(rest);
}

export function documentationUrlIsValid(url: string): boolean {
  if (url === '') return false;
  if (httpUrlIsValid(url)) return true;
  const rest = afterPrefix(url, ['file:/', 'info:', 'man:']);
  return rest !== null && rest !== '' && isAscii(rest);
}
