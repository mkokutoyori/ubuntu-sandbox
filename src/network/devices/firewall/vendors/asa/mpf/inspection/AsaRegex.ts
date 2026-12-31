export const REGEX_LIMIT = 100;

const HEXADECIMAL = /^\\x([0-9a-fA-F]{2})/;
const OCTAL = /^\\([0-3][0-7]{2})/;
const REPEAT = /^\{(\d{1,3})(,?)\}/;
const CONTROL = 'rntf';
const LITERAL = /[\\^$.*+?()[\]{}|/]/;

const literally = (character: string): string => (LITERAL.test(character) ? `\\${character}` : character);
const coded = (code: number): string => `\\x${code.toString(16).padStart(2, '0')}`;

function escaped(rest: string): { readonly source: string; readonly length: number } | undefined {
  const hexadecimal = HEXADECIMAL.exec(rest);
  if (hexadecimal !== null) return { source: coded(parseInt(hexadecimal[1], 16)), length: hexadecimal[0].length };
  const octal = OCTAL.exec(rest);
  if (octal !== null) return { source: coded(parseInt(octal[1], 8)), length: octal[0].length };
  const next = rest[1];
  if (next === undefined) return undefined;
  return { source: CONTROL.includes(next) ? `\\${next}` : literally(next), length: 2 };
}

function characterClass(rest: string): { readonly source: string; readonly length: number } | undefined {
  let source = rest.startsWith('[^') ? '[^' : '[';
  let at = source.length;
  const opening = at;
  while (at < rest.length && (rest[at] !== ']' || at === opening)) {
    if (rest[at] === '\\') {
      const each = escaped(rest.slice(at));
      if (each === undefined) return undefined;
      source += each.source;
      at += each.length;
    } else {
      source += '[]^'.includes(rest[at]) ? `\\${rest[at]}` : rest[at];
      at++;
    }
  }
  return at < rest.length ? { source: `${source}]`, length: at + 1 } : undefined;
}

export function compileAsaRegex(text: string): RegExp | undefined {
  if (text === '' || text.length > REGEX_LIMIT) return undefined;
  let source = '';
  for (let at = 0; at < text.length;) {
    const rest = text.slice(at);
    const character = text[at];
    const repeat = character === '{' ? REPEAT.exec(rest) : null;
    const taken = character === '\\' ? escaped(rest)
      : character === '[' ? characterClass(rest)
        : repeat !== null ? { source: `{${repeat[1]},}`, length: repeat[0].length }
          : character === '"' ? { source: '', length: 1 }
            : character === '.' ? { source: '[^]', length: 1 }
              : { source: '^()|?*+'.includes(character) ? character : literally(character), length: 1 };
    if (taken === undefined) return undefined;
    source += taken.source;
    at += taken.length;
  }
  if (source === '') return undefined;
  try { return new RegExp(source, 'm'); } catch { return undefined; }
}
