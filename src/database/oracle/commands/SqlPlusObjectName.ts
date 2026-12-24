import { exactName } from '../naming/QuotedNames';

export const objectNameParts = (typed: string): string[] => {
  const parts = [''];
  let quoted = false;
  for (const character of typed) {
    if (character === '"') quoted = !quoted;
    if (character === '.' && !quoted) parts.push('');
    else parts[parts.length - 1] += character;
  }
  return parts;
};

export const identifierNamed = (part: string): string =>
  part.length > 1 && part.startsWith('"') && part.endsWith('"') ? exactName(part.slice(1, -1)) : part.toUpperCase();

export const objectNameAsTyped = (typed: string): string => {
  const quote = typed.indexOf('"');
  return quote < 0 ? typed.toUpperCase() : typed.slice(0, quote).toUpperCase() + typed.slice(quote);
};
