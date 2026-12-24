import type { SATrafficSelector } from './IPSecTypes';

export function selectorPairs(selector: SATrafficSelector): readonly SATrafficSelector[] {
  return selector.furtherPairs === undefined ? [selector] : [{ ...selector, furtherPairs: undefined }, ...selector.furtherPairs];
}

export function selectorOfPairs(pairs: readonly SATrafficSelector[]): SATrafficSelector | null {
  const [first, ...furtherPairs] = pairs;
  return first === undefined ? null : { ...first, furtherPairs };
}
