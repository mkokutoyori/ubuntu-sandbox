export type GrammarItem =
  | { readonly kind: 'word'; readonly spellings: readonly string[] }
  | { readonly kind: 'slot'; readonly name: string; readonly quoted: boolean; readonly phrase: boolean }
  | { readonly kind: 'optional'; readonly sequence: readonly GrammarItem[] }
  | { readonly kind: 'repeat'; readonly sequence: readonly GrammarItem[] }
  | { readonly kind: 'choice'; readonly alternatives: readonly (readonly GrammarItem[])[] };

const TOKEN = /\]\*|[[\]{}|]|[^\s[\]{}|]+/g;

export function parseGrammarTemplate(template: string): readonly GrammarItem[] {
  const tokens = template.match(TOKEN) ?? [];
  let position = 0;

  const sequence = (closers: readonly string[]): GrammarItem[] => {
    const items: GrammarItem[] = [];
    while (position < tokens.length && !closers.includes(tokens[position])) items.push(item());
    return items;
  };

  const expect = (closer: string): void => {
    if (tokens[position] !== closer) throw new Error(`grammar template "${template}": expected ${closer} at token ${position}`);
    position++;
  };

  const item = (): GrammarItem => {
    const token = tokens[position++];
    if (token === '[') {
      const inner = sequence([']', ']*']);
      const closer = tokens[position];
      if (closer !== ']' && closer !== ']*') throw new Error(`grammar template "${template}": unclosed [`);
      position++;
      return closer === ']*' ? { kind: 'repeat', sequence: inner } : { kind: 'optional', sequence: inner };
    }
    if (token === '{') {
      const alternatives: GrammarItem[][] = [sequence(['|', '}'])];
      while (tokens[position] === '|') {
        position++;
        alternatives.push(sequence(['|', '}']));
      }
      expect('}');
      return { kind: 'choice', alternatives };
    }
    const slot = /^<([A-Za-z_][\w-]*)(?::(quoted|phrase))?>$/.exec(token);
    if (slot !== null) return { kind: 'slot', name: slot[1], quoted: slot[2] === 'quoted', phrase: slot[2] === 'phrase' };
    if (token === ']' || token === ']*' || token === '}' || token === '|') throw new Error(`grammar template "${template}": unexpected ${token}`);
    return { kind: 'word', spellings: token.split('/') };
  };

  const items = sequence([]);
  if (position !== tokens.length) throw new Error(`grammar template "${template}": unexpected ${tokens[position]}`);
  return items;
}
