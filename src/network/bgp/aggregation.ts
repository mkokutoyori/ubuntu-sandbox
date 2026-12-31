import type { BgpOrigin } from './attributes';
import type { BgpPathTest, BgpRouteDecision } from './BGPEngine';
import type { BgpNlri } from './messages';

export interface BgpAggregationPolicy {
  readonly asSet: boolean;
  readonly summaryOnly: boolean;
  readonly suppresses?: BgpPathTest;
  readonly contributes?: BgpPathTest;
  readonly attributes?: BgpRouteDecision;
}

export interface BgpAggregate extends BgpAggregationPolicy {
  readonly network: string;
  readonly mask: string;
}

export interface BgpIpv6Aggregate extends BgpAggregationPolicy, BgpNlri {}

export interface BgpAggregatedPath extends BgpNlri {
  readonly asPath: readonly number[];
  readonly asSet?: readonly number[];
  readonly communities: readonly string[];
  readonly origin: BgpOrigin;
}

export interface BgpAggregateDescription {
  readonly origin: BgpOrigin;
  readonly asSet: readonly number[];
  readonly communities: readonly string[];
  readonly atomicAggregate?: true;
}

const passes = (test: BgpPathTest | undefined, { network, prefixLength, asPath, communities }: BgpAggregatedPath): boolean | undefined =>
  test?.(network, prefixLength, asPath, communities);

export function describeAggregate({ asSet, contributes, attributes }: BgpAggregationPolicy, components: readonly BgpAggregatedPath[]): BgpAggregateDescription {
  const described = asSet ? components.filter((path) => passes(contributes, path) !== false) : [];
  return {
    origin: attributes?.origin ?? (described.some((path) => path.origin === 'incomplete') ? 'incomplete' : 'igp'),
    asSet: [...new Set(described.flatMap((path) => [...path.asPath, ...path.asSet ?? []]))].sort((left, right) => left - right),
    communities: [...new Set(described.flatMap((path) => path.communities))],
    ...(asSet ? {} : { atomicAggregate: true as const }),
  };
}

export function hidesComponent({ summaryOnly, suppresses }: BgpAggregationPolicy, path: BgpAggregatedPath): boolean {
  return summaryOnly || passes(suppresses, path) === true;
}
