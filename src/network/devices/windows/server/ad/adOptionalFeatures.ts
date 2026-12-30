import { AD_FUNCTIONAL_LEVELS, rankOfForestMode } from './adFunctionalLevels';

export interface AdOptionalFeatureSpec {
  readonly name: string;
  readonly guid: string;
  readonly requiredForestKeyword: string;
}

export const RECYCLE_BIN_FEATURE = 'Recycle Bin Feature';
export const PRIVILEGED_ACCESS_MANAGEMENT_FEATURE = 'Privileged Access Management Feature';

export const AD_OPTIONAL_FEATURES: readonly AdOptionalFeatureSpec[] = [
  { name: RECYCLE_BIN_FEATURE, guid: '766ddcd8-acd0-445e-f3b9-a7f9b6744f2a', requiredForestKeyword: 'Win2008R2' },
  { name: PRIVILEGED_ACCESS_MANAGEMENT_FEATURE, guid: 'ec43e873-cce8-4640-b4ab-07ffe4ab5bcd', requiredForestKeyword: 'WinThreshold' },
];

export function findOptionalFeature(name: string): AdOptionalFeatureSpec | null {
  const lower = name.trim().toLowerCase();
  return AD_OPTIONAL_FEATURES.find(f => f.name.toLowerCase() === lower) ?? null;
}

export function featureWithGuid(guid: string): AdOptionalFeatureSpec | null {
  return AD_OPTIONAL_FEATURES.find(f => f.guid === guid.trim().toLowerCase()) ?? null;
}

function rankOfKeyword(keyword: string): number {
  return AD_FUNCTIONAL_LEVELS.find(l => l.keyword === keyword)?.rank ?? 0;
}

export function requiredForestModeFor(feature: AdOptionalFeatureSpec): string {
  return AD_FUNCTIONAL_LEVELS.find(l => l.keyword === feature.requiredForestKeyword)?.forestMode
    ?? feature.requiredForestKeyword;
}

export const TTL_WITHOUT_PAM_FEATURE = 'The parameter is incorrect.';

export function forestModeAdmits(feature: AdOptionalFeatureSpec, forestMode: string): boolean {
  return rankOfForestMode(forestMode) >= rankOfKeyword(feature.requiredForestKeyword);
}
