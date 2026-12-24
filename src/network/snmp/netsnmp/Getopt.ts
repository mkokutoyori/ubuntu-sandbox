export type GetoptOutcome<T> = { readonly stopped: T } | { readonly operands: string[] };

export function runGetopt<T>(
  program: string, argv: readonly string[], letters: string,
  apply: (letter: string, value: string | undefined, take: () => string | undefined) => T | null,
  invalid: (diagnostic: string) => T,
): GetoptOutcome<T> {
  const operands: string[] = [];
  let index = 0;
  const take = (): string | undefined => {
    const next = argv[index];
    index++;
    return next;
  };
  while (index < argv.length) {
    const word = argv[index];
    index++;
    if (word === '--') {
      operands.push(...argv.slice(index));
      break;
    }
    if (!word.startsWith('-') || word === '-') {
      operands.push(word);
      continue;
    }
    for (let at = 1; at < word.length; at++) {
      const letter = word[at];
      const spec = letters.indexOf(letter);
      if (spec < 0 || letter === ':') return { stopped: invalid(`${program}: invalid option -- '${letter}'`) };
      const optional = letters.startsWith('::', spec + 1);
      const required = !optional && letters[spec + 1] === ':';
      let value: string | undefined;
      if (required || optional) {
        const attached = word.slice(at + 1);
        if (attached !== '') value = attached;
        else if (required) {
          if (index >= argv.length) return { stopped: invalid(`${program}: option requires an argument -- '${letter}'`) };
          value = take();
        }
      }
      const outcome = apply(letter, value, take);
      if (outcome !== null) return { stopped: outcome };
      if (required || optional) break;
    }
  }
  return { operands };
}
