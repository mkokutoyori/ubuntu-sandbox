import type { RemoteClient } from '../vpn/AsaRemoteAccess';

export interface TunnelFacts {
  readonly baseMtu: number;
  readonly idleSeconds: number;
  readonly remainingSeconds?: number;
  readonly networks: (accessList: string) => readonly string[];
}

const TLS_OVERHEAD = 94;
const DEFAULT_MASK = '255.255.255.255';
const HIGHEST_MTU = 1406;
const LOWEST_MTU = 576;

export function negotiatedMtu(policyMtu: number | null, baseMtu: number): number {
  const fitting = baseMtu > 0 ? baseMtu - TLS_OVERHEAD : HIGHEST_MTU;
  return Math.max(LOWEST_MTU, Math.min(policyMtu ?? HIGHEST_MTU, fitting));
}

export function tunnelHeaders({ address, netmask, policy }: RemoteClient, facts: TunnelFacts): readonly (readonly [string, string])[] {
  const split = policy.splitPolicy === 'tunnelall' || policy.splitList === null ? [] : facts.networks(policy.splitList);
  const direction = policy.splitPolicy === 'excludespecified' ? 'X-CSTP-Split-Exclude' : 'X-CSTP-Split-Include';
  const seconds = (value: number | 'none'): string => (value === 'none' ? '0' : String(value));
  return [
    ['X-CSTP-Version', '1'], ['X-CSTP-Address', address ?? ''], ['X-CSTP-Netmask', netmask ?? DEFAULT_MASK],
    ...(policy.dnsServers ?? []).map((server) => ['X-CSTP-DNS', server] as const), ...(policy.winsServers ?? []).map((server) => ['X-CSTP-NBNS', server] as const),
    ['X-CSTP-Session-Timeout', policy.sessionMinutes === 'none' ? 'none' : String(policy.sessionMinutes * 60)],
    ...(facts.remainingSeconds === undefined ? [] : [['X-CSTP-Session-Timeout-Remaining', String(facts.remainingSeconds)] as const]),
    ['X-CSTP-Idle-Timeout', String(facts.idleSeconds)],
    ...(policy.domain === null ? [] : [['X-CSTP-Default-Domain', policy.domain] as const]), ...split.map((network) => [direction, network] as const),
    ['X-CSTP-Keep', 'true'], ['X-CSTP-Tunnel-All-DNS', 'false'], ['X-CSTP-DPD', seconds(policy.clientDpd)], ['X-CSTP-Keepalive', seconds(policy.keepalive)],
    ['X-CSTP-MTU', String(negotiatedMtu(policy.mtu, facts.baseMtu))],
    ...(policy.banner === null ? [] : [['X-CSTP-Banner', encodeURIComponent(policy.banner.join('\n')).replace(/%20/g, ' ')] as const]),
  ];
}
