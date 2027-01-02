import type { AsaSplitPolicy } from '../vpn/AsaGroupPolicies';
import type { RemoteClient } from '../vpn/AsaRemoteAccess';

export interface DatagramChannelOffer { readonly sessionId: string; readonly port: number; readonly suite: string }

export interface TunnelFacts {
  readonly datagrams?: DatagramChannelOffer;
  readonly baseMtu: number;
  readonly idleSeconds: number;
  readonly remainingSeconds?: number;
  readonly speaksIpv6: boolean;
  readonly ipv6Networks: (accessList: string) => readonly string[];
  readonly networks: (accessList: string) => readonly string[];
}

const TLS_OVERHEAD = 94;
const DTLS_OVERHEAD = 66;
const DEFAULT_MASK = '255.255.255.255';
const HIGHEST_MTU = 1406;
const LOWEST_MTU = 576;

export function negotiatedMtu(policyMtu: number | null, baseMtu: number, overDatagrams = false): number {
  const fitting = baseMtu > 0 ? baseMtu - (overDatagrams ? DTLS_OVERHEAD : TLS_OVERHEAD) : HIGHEST_MTU;
  return Math.max(LOWEST_MTU, Math.min(policyMtu ?? HIGHEST_MTU, fitting));
}

const directionOf = (policy: AsaSplitPolicy): string => (policy === 'excludespecified' ? 'X-CSTP-Split-Exclude' : 'X-CSTP-Split-Include');

export function tunnelHeaders({ address, netmask, ipv6, policy }: RemoteClient, facts: TunnelFacts): readonly (readonly [string, string])[] {
  const split = policy.splitPolicy === 'tunnelall' || policy.splitList === null ? [] : facts.networks(policy.splitList);
  const carriesIpv6 = ipv6 !== undefined && facts.speaksIpv6;
  const split6 = !carriesIpv6 || policy.ipv6SplitPolicy === 'tunnelall' || policy.splitList === null ? [] : facts.ipv6Networks(policy.splitList);
  const seconds = (value: number | 'none'): string => (value === 'none' ? '0' : String(value));
  return [
    ['X-CSTP-Version', '1'], ...(address === undefined ? [] : [['X-CSTP-Address', address], ['X-CSTP-Netmask', netmask ?? DEFAULT_MASK]] as const),
    ...(!carriesIpv6 ? [] : [['X-CSTP-Address-IP6', `${ipv6.address}/${ipv6.prefixLength}`] as const]),
    ...(policy.dnsServers ?? []).map((server) => ['X-CSTP-DNS', server] as const), ...(policy.winsServers ?? []).map((server) => ['X-CSTP-NBNS', server] as const),
    ['X-CSTP-Session-Timeout', policy.sessionMinutes === 'none' ? 'none' : String(policy.sessionMinutes * 60)],
    ...(facts.remainingSeconds === undefined ? [] : [['X-CSTP-Session-Timeout-Remaining', String(facts.remainingSeconds)] as const]),
    ['X-CSTP-Idle-Timeout', String(facts.idleSeconds)],
    ...(policy.domain === null ? [] : [['X-CSTP-Default-Domain', policy.domain] as const]), ...split.map((network) => [directionOf(policy.splitPolicy), network] as const),
    ...split6.map((network) => [`${directionOf(policy.ipv6SplitPolicy)}-IP6`, network] as const),
    ['X-CSTP-Keep', 'true'], ['X-CSTP-Tunnel-All-DNS', 'false'], ['X-CSTP-DPD', seconds(policy.clientDpd)], ['X-CSTP-Keepalive', seconds(policy.keepalive)],
    ['X-CSTP-MTU', String(negotiatedMtu(policy.mtu, facts.baseMtu))],
    ...(facts.datagrams === undefined ? [] : [
      ['X-DTLS-Session-ID', facts.datagrams.sessionId.toUpperCase()], ['X-DTLS-Port', String(facts.datagrams.port)], ['X-DTLS-DPD', seconds(policy.clientDpd)], ['X-DTLS-Keepalive', seconds(policy.keepalive)],
      ['X-DTLS-MTU', String(negotiatedMtu(policy.mtu, facts.baseMtu, true))], ['X-DTLS12-CipherSuite', facts.datagrams.suite],
    ] as const),
    ...(policy.banner === null ? [] : [['X-CSTP-Banner', encodeURIComponent(policy.banner.join('\n')).replace(/%20/g, ' ')] as const]),
  ];
}
