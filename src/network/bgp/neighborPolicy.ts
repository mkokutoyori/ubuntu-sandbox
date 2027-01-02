import type { BgpNeighborCfg, BgpPathTest, BgpRouteDecision } from './BGPEngine';

export type BgpRouteJudge = (network: string, prefixLength: number, asPath: readonly number[], communities: readonly string[]) => BgpRouteDecision | null;

export interface BgpPolicyParts {
  readonly admits: readonly (BgpPathTest | undefined)[];
  readonly judge?: BgpRouteJudge;
}

export function composeBgpPolicy({ admits, judge }: BgpPolicyParts): BgpNeighborCfg['inboundPolicy'] {
  const tests = admits.filter((test): test is BgpPathTest => test !== undefined);
  if (tests.length === 0) return judge;
  return (network, prefixLength, asPath, communities) => {
    if (!tests.every((test) => test(network, prefixLength, asPath, communities))) return null;
    return judge === undefined ? {} : judge(network, prefixLength, asPath, communities);
  };
}
