import { TCP_INITIAL_RTO_MS } from './RttEstimator';

export async function retransmitSilentSyn<T>(
  attempt: (previous: T | null, last: boolean) => T,
  isSilent: (outcome: T) => boolean,
  wait: (ms: number) => Promise<void>,
  connectTimeoutMs?: number,
): Promise<T> {
  const once = connectTimeoutMs !== undefined && connectTimeoutMs <= TCP_INITIAL_RTO_MS;
  const first = attempt(null, once);
  if (once || !isSilent(first)) return first;
  await wait(TCP_INITIAL_RTO_MS);
  return attempt(first, true);
}
