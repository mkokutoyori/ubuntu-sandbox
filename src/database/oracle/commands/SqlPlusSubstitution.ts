import { ORACLE_ERRORS } from '../OracleConfig';

export interface SubstitutionCharacters {
  readonly define: string;
  readonly concat: string;
  readonly escape: string;
  readonly scan: boolean;
}

export interface SubstitutionReference {
  readonly name: string;
  readonly persist: boolean;
}

export interface ScannedLine {
  readonly typed: string;
  readonly text: string;
  readonly substituted: boolean;
}

export interface ScannedText {
  readonly text: string;
  readonly lines: readonly ScannedLine[];
  readonly undefinedReferences: readonly SubstitutionReference[];
  readonly warnings: readonly string[];
}

const SYMBOL_NAME = /^\w+/;

function isBlank(character: string | undefined): boolean {
  return character === ' ' || character === '\t';
}

export function scanSubstitutions(text: string, characters: SubstitutionCharacters, lookup: (name: string) => string | undefined): ScannedText {
  const references: SubstitutionReference[] = [];
  const warnings: string[] = [];
  const lines = text.split('\n').map((typed): ScannedLine => {
    if (!characters.scan) return { typed, text: typed, substituted: false };
    let out = '';
    let substituted = false;
    for (let index = 0; index < typed.length;) {
      const character = typed[index];
      if (characters.escape !== '' && character === characters.escape) {
        out += typed[index + 1] ?? '';
        index += 2;
        continue;
      }
      if (characters.define === '' || character !== characters.define) {
        out += character;
        index++;
        continue;
      }
      const persist = typed[index + 1] === characters.define;
      const afterMarks = index + (persist ? 2 : 1);
      let nameStart = afterMarks;
      while (isBlank(typed[nameStart])) nameStart++;
      const name = SYMBOL_NAME.exec(typed.slice(nameStart))?.[0];
      if (name === undefined) {
        if (nameStart >= typed.length) warnings.push(ORACLE_ERRORS.SP2_0317);
        out += typed.slice(index, afterMarks);
        index = afterMarks;
        continue;
      }
      const nameEnd = nameStart + name.length;
      const end = nameEnd + (characters.concat !== '' && typed.startsWith(characters.concat, nameEnd) ? characters.concat.length : 0);
      const symbol = name.toUpperCase();
      const value = lookup(symbol);
      if (value === undefined) {
        if (!references.some(reference => reference.name === symbol)) references.push({ name: symbol, persist });
        out += typed.slice(index, end);
      } else {
        out += value;
        substituted = true;
      }
      index = end;
    }
    return { typed, text: out, substituted };
  });
  return { text: lines.map(line => line.text).join('\n'), lines, undefinedReferences: references, warnings };
}

export function verifyListing(scanned: ScannedText): string[] {
  return scanned.lines.flatMap((line, index) => (line.substituted ? [`old   ${index + 1}: ${line.typed}`, `new   ${index + 1}: ${line.text}`] : []));
}
