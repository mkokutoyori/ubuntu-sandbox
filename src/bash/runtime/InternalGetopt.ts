export interface ParsedOption {
  readonly letter: string;
  readonly sign: '-' | '+';
  readonly argument: string | null;
}

export type GetoptOutcome =
  | { readonly kind: 'options'; readonly options: readonly ParsedOption[]; readonly operands: readonly string[] }
  | { readonly kind: 'help' }
  | { readonly kind: 'error'; readonly message: string };

function isOperand(word: string, plus: boolean): boolean {
  return (word[0] !== '-' && (!plus || word[0] !== '+')) || word.length === 1;
}

export function internalGetopt(words: readonly string[], optstring: string): GetoptOutcome {
  const plus = optstring.startsWith('+');
  const spec = plus ? optstring.slice(1) : optstring;
  const options: ParsedOption[] = [];
  let index = 0;
  words: while (index < words.length) {
    const word = words[index];
    if (isOperand(word, plus)) break;
    if (word === '--help') return { kind: 'help' };
    if (word === '--') { index++; break; }
    const sign = word[0] === '+' ? '+' : '-';
    for (let at = 1; at < word.length; at++) {
      const letter = word[at];
      const found = letter === ':' ? -1 : spec.indexOf(letter);
      if (found < 0) return { kind: 'error', message: `${sign}${letter}: invalid option` };
      const argumentKind = spec[found + 1];
      if (argumentKind !== ':' && argumentKind !== ';') {
        options.push({ letter, sign, argument: null });
        continue;
      }
      if (at + 1 < word.length) {
        options.push({ letter, sign, argument: word.slice(at + 1) });
        index++;
        continue words;
      }
      const next = words[index + 1];
      if (next !== undefined && (argumentKind === ':' || isOperand(next, plus))) {
        options.push({ letter, sign, argument: next });
        index += 2;
        continue words;
      }
      if (argumentKind === ';') {
        options.push({ letter, sign, argument: null });
        index++;
        continue words;
      }
      return { kind: 'error', message: `${sign}${letter}: option requires an argument` };
    }
    index++;
  }
  return { kind: 'options', options, operands: words.slice(index) };
}
