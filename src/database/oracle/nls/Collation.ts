export interface Collation {
  compare(left: string, right: string): number;
  key(text: string): string;
  sortKeyHex(text: string): string;
}

interface Linguistic {
  readonly locale: string;
  readonly upperFirst: boolean;
}

const LINGUISTIC_LOCALES: Readonly<Record<string, Linguistic>> = {
  FRENCH: { locale: 'fr', upperFirst: true },
  SPANISH: { locale: 'es', upperFirst: true },
  GERMAN: { locale: 'de', upperFirst: false },
  SWEDISH: { locale: 'sv', upperFirst: true },
  DANISH: { locale: 'da', upperFirst: false },
  NORWEGIAN: { locale: 'nb', upperFirst: false },
  FINNISH: { locale: 'fi', upperFirst: false },
  ITALIAN: { locale: 'it', upperFirst: false },
  DUTCH: { locale: 'nl', upperFirst: false },
  POLISH: { locale: 'pl', upperFirst: false },
  CZECH: { locale: 'cs', upperFirst: false },
  RUSSIAN: { locale: 'ru', upperFirst: false },
  GREEK: { locale: 'el', upperFirst: false },
  TURKISH: { locale: 'tr', upperFirst: false },
  GENERIC_M: { locale: 'und', upperFirst: false },
};

const encoder = new TextEncoder();

function hexOf(text: string): string {
  return [...encoder.encode(text)].map(byte => byte.toString(16).toUpperCase().padStart(2, '0')).join('') + '00';
}

export function binarySortKeyHex(text: string): string {
  return hexOf(text);
}

const lowered = (text: string): string => text.toLowerCase();
const unaccented = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function codeUnitOrder(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function folding(fold: (text: string) => string): Collation {
  return {
    compare: (left, right) => codeUnitOrder(fold(left), fold(right)),
    key: fold,
    sortKeyHex: text => hexOf(fold(text)),
  };
}

const CACHE = new Map<string, Collation | null>();

export function collationFor(sortName: string): Collation | null {
  const name = sortName.toUpperCase();
  if (CACHE.has(name)) return CACHE.get(name) ?? null;
  const sensitivity = /_(CI|AI)$/.exec(name)?.[1];
  const base = sensitivity === undefined ? name : name.slice(0, -3);
  let found: Collation | null;
  if (base === 'BINARY') {
    found = sensitivity === 'CI' ? folding(lowered) : sensitivity === 'AI' ? folding(unaccented) : null;
  } else {
    const linguistic = LINGUISTIC_LOCALES[base.replace(/_M\d?$/, '')] ?? LINGUISTIC_LOCALES.GENERIC_M;
    const collator = new Intl.Collator(linguistic.locale === 'und' ? undefined : linguistic.locale, {
      sensitivity: sensitivity === 'AI' ? 'base' : sensitivity === 'CI' ? 'accent' : 'variant',
      caseFirst: linguistic.upperFirst ? 'upper' : 'lower',
    });
    found = {
      compare: (left, right) => collator.compare(left, right),
      key: sensitivity === 'AI' ? unaccented : sensitivity === 'CI' ? lowered : text => text,
      sortKeyHex: text => hexOf(unaccented(text)),
    };
  }
  CACHE.set(name, found);
  return found;
}
