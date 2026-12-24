const NAME_DELIMITERS = /[,.\-_#\s\t]+/;
const SPECIAL_CHARACTERS = /[~!@#$%^&*_\-+=`|\\(){}[\]:;"'<>,.?/]/;
const MINIMUM_TOKEN_LENGTH = 3;
const REQUIRED_CATEGORIES = 3;

function characterCategories(password: string): number {
  const categories = new Set<string>();
  for (const character of password) {
    if (/\p{Lu}/u.test(character)) categories.add('upper');
    else if (/\p{Ll}/u.test(character)) categories.add('lower');
    else if (/[0-9]/.test(character)) categories.add('digit');
    else if (SPECIAL_CHARACTERS.test(character)) categories.add('special');
    else if (/\p{L}/u.test(character)) categories.add('other-letter');
  }
  return categories.size;
}

function containsAccountName(password: string, accountName: string): boolean {
  return accountName.length >= MINIMUM_TOKEN_LENGTH && password.toLowerCase().includes(accountName.toLowerCase());
}

function containsDisplayNameToken(password: string, displayName: string): boolean {
  const lower = password.toLowerCase();
  return displayName.split(NAME_DELIMITERS).some((token) => token.length >= MINIMUM_TOKEN_LENGTH && lower.includes(token.toLowerCase()));
}

export function meetsComplexityRequirements(password: string, account: { readonly name: string; readonly fullName?: string }): boolean {
  if (containsAccountName(password, account.name)) return false;
  if (account.fullName !== undefined && containsDisplayNameToken(password, account.fullName)) return false;
  return characterCategories(password) >= REQUIRED_CATEGORIES;
}
