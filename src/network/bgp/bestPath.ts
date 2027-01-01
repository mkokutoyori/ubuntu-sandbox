/**
 * BGP best-path selection (RFC 4271 §9.1.1 + Cisco's weight step).
 *
 * Decision order implemented:
 *   1. Highest weight (Cisco-proprietary, local to the router)
 *   2. Highest LOCAL_PREF
 *   3. Locally originated (network/aggregate) over learned
 *   4. Shortest AS_PATH
 *   5. Lowest origin (IGP < EGP < incomplete)
 *   6. Lowest MED — only between paths from the same neighbouring AS
 *   7. eBGP over iBGP
 *   8. (IGP metric to next hop — not modelled, skipped)
 *   9. Lowest peer router-id, or ORIGINATOR_ID when the path carries one (RFC 4456 §9)
 *  10. Shortest CLUSTER_LIST (RFC 4456 §9)
 *  11. Lowest peer IP address
 *
 * SRP: pure comparison logic only — no engine/topology knowledge.
 */
import type { RibRoute } from '../routing/types';
import { compareIpv6Text } from '../core/Ipv6Arithmetic';
import { BGP_ORIGINS, type BgpOrigin } from './attributes';

export type { BgpOrigin };

/** Default LOCAL_PREF advertised within an AS (Cisco/Juniper default). */
export const BGP_DEFAULT_LOCAL_PREF = 100;
/** Cisco default weight for locally originated paths. */
export const BGP_WEIGHT_LOCAL = 32768;

const ORIGIN_RANK: Record<BgpOrigin, number> = Object.fromEntries(
  BGP_ORIGINS.map((o, rank) => [o, rank]),
) as Record<BgpOrigin, number>;

export interface BgpPathCandidate {
  readonly route: RibRoute;
  /** Cisco weight (0 default, 32768 locally originated). */
  readonly weight: number;
  readonly localPref: number;
  readonly locallyOriginated: boolean;
  /** AS_PATH as received (leftmost = neighbouring AS). */
  readonly asPath: readonly number[];
  readonly origin: BgpOrigin;
  readonly med: number;
  readonly isEbgp: boolean;
  readonly peerRouterId: string;
  readonly peerIp: string;
  readonly medIsSet?: boolean;
  readonly receivedRank?: number;
  readonly originatorId?: string;
  readonly clusterList?: readonly string[];
}

export type BgpRankedPath = Omit<BgpPathCandidate, 'route'>;

export interface BgpBestPathPolicy {
  readonly alwaysCompareMed?: boolean;
  readonly missingMedIsWorst?: boolean;
  readonly prefersOldestExternal?: boolean;
  readonly deterministicMed?: boolean;
}

const WORST_MED = 4294967294;

function compareIpStrings(a: string, b: string): number {
  const ao = a.split('.').map(Number);
  const bo = b.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    if ((ao[i] ?? 0) !== (bo[i] ?? 0)) return (ao[i] ?? 0) - (bo[i] ?? 0);
  }
  return 0;
}

/**
 * RFC 4271 ordering: negative when `a` is preferred over `b`.
 * MED is only compared when both paths enter via the same
 * neighbouring AS (first AS of the path), per §9.1.2.2 c).
 */
export function compareBgpPaths(
  a: BgpRankedPath, b: BgpRankedPath, policy: BgpBestPathPolicy = {},
): number {
  if (a.weight !== b.weight) return b.weight - a.weight;
  if (a.localPref !== b.localPref) return b.localPref - a.localPref;
  if (a.locallyOriginated !== b.locallyOriginated) {
    return a.locallyOriginated ? -1 : 1;
  }
  if (a.asPath.length !== b.asPath.length) {
    return a.asPath.length - b.asPath.length;
  }
  if (a.origin !== b.origin) {
    return ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin];
  }
  const sameNeighbouringAs = a.asPath[0] !== undefined
    && a.asPath[0] === b.asPath[0];
  const medOf = (path: BgpRankedPath): number => (policy.missingMedIsWorst === true && path.medIsSet === false ? WORST_MED : path.med);
  if ((sameNeighbouringAs || policy.alwaysCompareMed === true) && medOf(a) !== medOf(b)) return medOf(a) - medOf(b);
  if (a.isEbgp !== b.isEbgp) return a.isEbgp ? -1 : 1;
  if (policy.prefersOldestExternal === true && a.isEbgp && a.receivedRank !== b.receivedRank) return (a.receivedRank ?? 0) - (b.receivedRank ?? 0);
  const byRouterId = compareIpStrings(a.originatorId ?? a.peerRouterId, b.originatorId ?? b.peerRouterId);
  if (byRouterId !== 0) return byRouterId;
  const byReflections = (a.clusterList?.length ?? 0) - (b.clusterList?.length ?? 0);
  if (byReflections !== 0) return byReflections;
  return a.peerIp.includes(':') && b.peerIp.includes(':') ? compareIpv6Text(a.peerIp, b.peerIp) : compareIpStrings(a.peerIp, b.peerIp);
}

/** The single best path among candidates (null for an empty set). */
export function selectBestPath(
  candidates: readonly BgpPathCandidate[],
): BgpPathCandidate | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort(compareBgpPaths)[0];
}
