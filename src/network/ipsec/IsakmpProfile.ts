import { IPAddress, SubnetMask } from '../core/types';
import { addressMatch, remoteMatches } from './Ikev2Identity';
import type { ISAKMPProfile } from './IPSecTypes';

export function isakmpProfileMatches({ matchAddress, matchAddressMask, matchHostname }: ISAKMPProfile, candidates: readonly string[]): boolean {
  if (matchAddress === undefined && matchHostname === undefined) return true;
  const network = IPAddress.tryParse(matchAddress ?? '');
  const criterion = network === null ? null : addressMatch(network, matchAddressMask === undefined ? undefined : new SubnetMask(matchAddressMask));
  return candidates.some((candidate) => candidate.toLowerCase() === matchHostname?.toLowerCase()
    || (criterion !== null && remoteMatches(criterion, { kind: 'address', value: candidate })));
}

export function isakmpProfileLines(profile: ISAKMPProfile): string[] {
  return [
    `crypto isakmp profile ${profile.name}`,
    ...(profile.vrf ? [` vrf ${profile.vrf}`] : []),
    ...(profile.keyring ? [` keyring ${profile.keyring}`] : []),
    ...(profile.selfIdentity ? [` self-identity ${profile.selfIdentity}`] : []),
    ...(profile.matchAddress ? [` match identity address ${profile.matchAddress}${profile.matchAddressMask ? ` ${profile.matchAddressMask}` : ''}`] : []),
    ...(profile.matchHostname ? [` match identity host ${profile.matchHostname}`] : []),
  ];
}
