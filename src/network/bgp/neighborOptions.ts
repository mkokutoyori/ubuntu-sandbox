import type { BgpPathTest } from './BGPEngine';
import type { BgpAggregatedPath } from './aggregation';

export interface BgpConditionalAdvertisement {
  readonly selects: BgpPathTest;
  readonly watches: BgpPathTest;
  readonly whenMissing: boolean;
  readonly everyPath: boolean;
}

export interface BgpLocalAs {
  readonly asn: number;
  readonly prependsInbound: boolean;
  readonly replacesOwn: boolean;
  readonly alsoOwn: boolean;
}

export type BgpConnectionMode = 'active' | 'passive';

const matches = (test: BgpPathTest, { network, prefixLength, asPath, communities }: BgpAggregatedPath): boolean => test(network, prefixLength, asPath, communities);

export function withheldBy(
  conditional: BgpConditionalAdvertisement | undefined, best: () => readonly BgpAggregatedPath[], every: () => readonly BgpAggregatedPath[],
): (path: BgpAggregatedPath) => boolean {
  if (conditional === undefined) return () => false;
  const { selects, watches, whenMissing, everyPath } = conditional;
  const present = (everyPath ? every() : best()).some((path) => matches(watches, path));
  return present === whenMissing ? (path) => matches(selects, path) : () => false;
}
