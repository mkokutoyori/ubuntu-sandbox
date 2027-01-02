import type { NDPOptionPrefixInfo, NDPRouterAdvertisement } from '../core/types';

const differs = (own: number, other: number): boolean => own !== 0 && other !== 0 && own !== other;

const prefixesOf = ({ options }: NDPRouterAdvertisement): NDPOptionPrefixInfo[] =>
  options.filter((option): option is NDPOptionPrefixInfo => option.optionType === 'prefix-info');

export function advertisementsConflict(own: NDPRouterAdvertisement, other: NDPRouterAdvertisement): boolean {
  return differs(own.curHopLimit, other.curHopLimit)
    || own.managedFlag !== other.managedFlag
    || own.otherConfigFlag !== other.otherConfigFlag
    || differs(own.reachableTime, other.reachableTime)
    || differs(own.retransTimer, other.retransTimer)
    || prefixesOf(own).some((mine) => prefixesOf(other).some((theirs) => theirs.prefixLength === mine.prefixLength && theirs.prefix.equals(mine.prefix)
      && (theirs.validLifetime !== mine.validLifetime || theirs.preferredLifetime !== mine.preferredLifetime)));
}
