import { IPAddress, IPv6Address } from '../core/types';

export const ANY_FVRF = 'any';

export type Ikev2LocalMatch =
  | { readonly kind: 'address'; readonly address: IPAddress | IPv6Address }
  | { readonly kind: 'interface'; readonly name: string };

export interface Ikev2LocalCriteria {
  fvrf?: string;
  localMatches?: Ikev2LocalMatch[];
}

export interface Ikev2LocalEnd {
  readonly address: string;
  readonly interfaceName: string | null;
  readonly fvrf: string | null;
}

export const describeLocalMatch = (match: Ikev2LocalMatch): string =>
  (match.kind === 'interface' ? `interface ${match.name}` : match.address.toString());

export const localCriteriaLines = ({ fvrf, localMatches }: Ikev2LocalCriteria): string[] => [
  ...(fvrf === undefined ? [] : [` match fvrf ${fvrf}`]),
  ...(localMatches ?? []).map((match) => ` match address local ${describeLocalMatch(match)}`),
];

const covers = (match: Ikev2LocalMatch, end: Ikev2LocalEnd): boolean =>
  (match.kind === 'interface' ? match.name === end.interfaceName : match.address.toString() === end.address);

export function localEndMatches({ fvrf, localMatches }: Ikev2LocalCriteria, end: Ikev2LocalEnd): boolean {
  if (fvrf !== ANY_FVRF && (fvrf ?? null) !== end.fvrf) return false;
  return !localMatches?.length || localMatches.some((match) => covers(match, end));
}

const precision = ({ fvrf, localMatches }: Ikev2LocalCriteria): number =>
  (fvrf !== undefined && fvrf !== ANY_FVRF ? 1 : 0) + (localMatches?.length ? 1 : 0);

export function bestLocalMatch<T extends Ikev2LocalCriteria>(candidates: readonly T[], end: Ikev2LocalEnd): T | undefined {
  return candidates.filter((candidate) => localEndMatches(candidate, end))
    .reduce<T | undefined>((best, candidate) => (best === undefined || precision(candidate) > precision(best) ? candidate : best), undefined);
}
