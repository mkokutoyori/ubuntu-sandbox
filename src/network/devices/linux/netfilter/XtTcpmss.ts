export const TCPMSS_TARGET_OPTIONS = ['--set-mss', '--clamp-mss-to-pmtu'] as const;
export const TCPMSS_PMTU_CHAINS: readonly string[] = ['FORWARD', 'OUTPUT', 'POSTROUTING'];

const LARGEST_MSS = 65515;
const OUT_OF_RANGE = `TCPMSS: bad value for option "--set-mss", or out of range (0-${LARGEST_MSS}).\n`;

export type TcpMssDemand = number | 'path-mtu';

type Options = Readonly<Record<string, string>>;

const requestedMss = (typed: string): number => (/^(0x[0-9a-f]+|\d+)$/i.test(typed) ? Number(typed) : Infinity);

export function tcpmssTargetProblem(options: Options, occurrences: ReadonlyMap<string, number>): string | null {
  const repeated = TCPMSS_TARGET_OPTIONS.find((option) => (occurrences.get(option) ?? 0) > 1);
  if (repeated !== undefined) return `TCPMSS: option "${repeated}" can only be used once.\n`;
  const wanted = options['--set-mss'];
  if (wanted === undefined) return '--clamp-mss-to-pmtu' in options ? null : 'TCPMSS target: At least one parameter is required';
  if (wanted === '') return 'option "--set-mss" requires an argument';
  return requestedMss(wanted) <= LARGEST_MSS ? null : OUT_OF_RANGE;
}

export function settledTcpmssOptions(options: Options): Record<string, string> {
  const last = Object.keys(options).pop();
  return last === '--set-mss' ? { '--set-mss': String(requestedMss(options['--set-mss'])) } : { '--clamp-mss-to-pmtu': '' };
}

export function tcpmssDemand(options: Options): TcpMssDemand {
  return '--clamp-mss-to-pmtu' in options ? 'path-mtu' : Number(options['--set-mss']);
}

export function tcpmssListing(options: Options): string {
  const demand = tcpmssDemand(options);
  return demand === 'path-mtu' ? 'TCPMSS clamp to PMTU' : `TCPMSS set ${demand}`;
}
