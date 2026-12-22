const PCRE2_MESSAGES: readonly (readonly [string, string])[] = [
  ['Unterminated group', 'missing closing parenthesis'],
  ['Unterminated character class', 'missing terminating ] for character class'],
];

export function compileNginxRegex(pattern: string, caseless: boolean): RegExp | string {
  try {
    return new RegExp(pattern, caseless ? 'i' : '');
  } catch (error) {
    const known = PCRE2_MESSAGES.find(([words]) => error instanceof Error && error.message.includes(words));
    return `pcre2_compile() failed: ${known?.[1] ?? 'invalid regular expression'} in "${pattern}"`;
  }
}
