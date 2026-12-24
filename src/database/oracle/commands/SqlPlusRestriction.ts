export type SqlPlusRestrictLevel = 0 | 1 | 2 | 3;

interface RestrictedForm {
  readonly pattern: RegExp;
  readonly label: string;
  readonly level: SqlPlusRestrictLevel;
}

const RESTRICTED_FORMS: readonly RestrictedForm[] = [
  { pattern: /^@@/, label: '@@ (START)', level: 3 },
  { pattern: /^@/, label: '@ (START)', level: 3 },
  { pattern: /^!/, label: '! (HOST)', level: 1 },
  { pattern: /^HO(?:S|ST)?(?:\s|;|$)/i, label: 'host', level: 1 },
  { pattern: /^ED(?:I|IT)?(?:\s|;|$)/i, label: 'edit', level: 1 },
  { pattern: /^SAV(?:E)?(?:\s|;|$)/i, label: 'save', level: 2 },
  { pattern: /^SPO(?:O|OL)?(?:\s|;|$)/i, label: 'spool', level: 2 },
  { pattern: /^STORE(?:\s|;|$)/i, label: 'store', level: 2 },
  { pattern: /^GET(?:\s|;|$)/i, label: 'get', level: 3 },
  { pattern: /^STA(?:R|RT)?(?:\s|;|$)/i, label: 'start', level: 3 },
];

export function restrictedCommandLabel(command: string, level: SqlPlusRestrictLevel): string | null {
  if (level === 0) return null;
  const form = RESTRICTED_FORMS.find((candidate) => candidate.pattern.test(command));
  return form !== undefined && form.level <= level ? form.label : null;
}

export function parseRestrictLevel(word: string | undefined): SqlPlusRestrictLevel | null {
  return word === '1' || word === '2' || word === '3' ? Number(word) as SqlPlusRestrictLevel : null;
}

export function readsUserProfile(level: SqlPlusRestrictLevel): boolean {
  return level < 3;
}
