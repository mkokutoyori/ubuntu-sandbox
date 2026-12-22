/** Strips a `<hostname>\name` qualifier that refers to THIS server; leaves any other qualifier (a domain reference) or a bare name untouched. */
export function stripLocalQualifier(raw: string, hostname: string): string {
  const backslash = raw.indexOf('\\');
  if (backslash === -1) return raw;
  const prefix = raw.slice(0, backslash);
  return prefix.toLowerCase() === hostname.toLowerCase() ? raw.slice(backslash + 1) : raw;
}
