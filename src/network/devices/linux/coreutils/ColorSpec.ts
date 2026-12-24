export interface ColorExtension {
  readonly suffix: string;
  readonly sequence: string;
}

export interface ParsedColorSpec {
  readonly indicators: ReadonlyMap<string, string>;
  readonly extensions: readonly ColorExtension[];
  readonly unknownPrefix: string | null;
  readonly parsable: boolean;
}

const ESCAPED_CHARACTERS: Readonly<Record<string, string>> = {
  a: '\x07', b: '\b', e: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '?': '\x7f', _: ' ',
};

interface FunkyString {
  readonly text: string;
  readonly next: number;
  readonly valid: boolean;
}

function readFunkyString(spec: string, from: number, endsAtEquals: boolean): FunkyString {
  let at = from;
  let text = '';
  while (at < spec.length && spec[at] !== ':' && !(endsAtEquals && spec[at] === '=')) {
    if (spec[at] === '\\') {
      const numeric = /^\\(?:([0-7]+)|[xX]([0-9a-fA-F]*))/.exec(spec.slice(at));
      if (numeric !== null) {
        text += String.fromCharCode((numeric[1] !== undefined ? parseInt(numeric[1], 8) : parseInt(numeric[2] || '0', 16)) & 0xff);
        at += numeric[0].length;
        continue;
      }
      if (at + 1 >= spec.length) return { text, next: at + 1, valid: false };
      text += ESCAPED_CHARACTERS[spec[at + 1]] ?? spec[at + 1];
      at += 2;
      continue;
    }
    if (spec[at] === '^') {
      const control = spec[at + 1] ?? '';
      if (control === '?') text += '\x7f';
      else if (control >= '@' && control <= '~') text += String.fromCharCode(control.charCodeAt(0) & 0o37);
      else return { text, next: at + 1, valid: false };
      at += 2;
      continue;
    }
    text += spec[at++];
  }
  return { text, next: at, valid: true };
}

export function parseColorSpec(spec: string, defaults: Readonly<Record<string, string>>): ParsedColorSpec {
  const indicators = new Map(Object.entries(defaults));
  const extensions: ColorExtension[] = [];
  const failed = (unknownPrefix: string | null): ParsedColorSpec => ({ indicators, extensions: [], unknownPrefix, parsable: false });
  let at = 0;
  while (at < spec.length) {
    if (spec[at] === ':') { at++; continue; }
    if (spec[at] === '*') {
      const suffix = readFunkyString(spec, at + 1, true);
      if (!suffix.valid || spec[suffix.next] !== '=') return failed(null);
      const sequence = readFunkyString(spec, suffix.next + 1, false);
      if (!sequence.valid) return failed(null);
      extensions.unshift({ suffix: suffix.text, sequence: sequence.text });
      at = sequence.next;
      continue;
    }
    const label = spec.slice(at, at + 2);
    if (label.length < 2 || spec[at + 2] !== '=') return failed(null);
    if (!indicators.has(label)) return failed(label);
    const sequence = readFunkyString(spec, at + 3, false);
    indicators.set(label, sequence.text);
    if (!sequence.valid) return failed(null);
    at = sequence.next;
  }
  return { indicators, extensions, unknownPrefix: null, parsable: true };
}
