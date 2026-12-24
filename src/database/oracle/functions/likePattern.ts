import { escapeRegExp } from './stringFunctions';

export function likeRegExp(pattern: string, escape?: null, flags?: string): RegExp;
export function likeRegExp(pattern: string, escape: string | null, flags?: string): RegExp | null;
export function likeRegExp(pattern: string, escape: string | null = null, flags = ''): RegExp | null {
  const characters = Array.from(pattern);
  let source = '';
  for (let index = 0; index < characters.length; index++) {
    const character = characters[index];
    if (escape !== null && character === escape) {
      const escaped = characters[index + 1];
      if (escaped !== '%' && escaped !== '_' && escaped !== escape) return null;
      source += escapeRegExp(escaped);
      index++;
    } else if (character === '%') source += '[\\s\\S]*';
    else if (character === '_') source += '[\\s\\S]';
    else source += escapeRegExp(character);
  }
  return new RegExp(`^${source}$`, `u${flags}`);
}
