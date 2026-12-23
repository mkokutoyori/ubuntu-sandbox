const BUCKETS = 39;
const INITIAL_VARIABLES = ['ATTY', 'IFS', 'MAIL', 'MAILPATH', 'PATH', 'PS1', 'PS2', 'PS4', 'OPTIND', 'LINENO', 'TERM', 'HISTSIZE'];

function bucketOf(name: string): number {
  const bytes = new TextEncoder().encode(name);
  return bytes.reduce((hash, byte) => hash + byte, (bytes[0] ?? 0) << 4) % BUCKETS;
}

export function inDashTableOrder(environment: Readonly<Record<string, string>>): Record<string, string> {
  const inserted = (name: string): number => (INITIAL_VARIABLES.includes(name) ? 0 : 1);
  return Object.fromEntries(
    Object.entries(environment).sort(([a], [b]) => bucketOf(a) - bucketOf(b) || inserted(a) - inserted(b)),
  );
}
