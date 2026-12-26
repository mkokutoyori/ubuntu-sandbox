const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_CODE = 128;
const ACE_PREFIX = 'xn--';

function digitValue(letter: string): number {
  if (/[0-9]/.test(letter)) return letter.charCodeAt(0) - 48 + 26;
  return /[a-z]/i.test(letter) ? letter.toLowerCase().charCodeAt(0) - 97 : BASE;
}

function adaptedBias(delta: number, points: number, first: boolean): number {
  let rest = first ? Math.floor(delta / DAMP) : delta >> 1;
  rest += Math.floor(rest / points);
  let steps = 0;
  for (; rest > ((BASE - T_MIN) * T_MAX) >> 1; steps += BASE) rest = Math.floor(rest / (BASE - T_MIN));
  return steps + Math.floor(((BASE - T_MIN + 1) * rest) / (rest + SKEW));
}

export function punycodeDecoded(encoded: string): string | null {
  const delimiter = encoded.lastIndexOf('-');
  const output = Array.from(delimiter > 0 ? encoded.slice(0, delimiter) : '', (letter) => letter.codePointAt(0)!);
  let [code, index, bias] = [INITIAL_CODE, 0, INITIAL_BIAS];
  for (let cursor = delimiter > 0 ? delimiter + 1 : 0; cursor < encoded.length;) {
    const before = index;
    let weight = 1;
    for (let step = BASE; ; step += BASE) {
      const digit = cursor < encoded.length ? digitValue(encoded[cursor++]) : BASE;
      if (digit >= BASE) return null;
      index += digit * weight;
      const threshold = Math.min(T_MAX, Math.max(T_MIN, step - bias));
      if (digit < threshold) break;
      weight *= BASE - threshold;
    }
    bias = adaptedBias(index - before, output.length + 1, before === 0);
    code += Math.floor(index / (output.length + 1));
    index %= output.length + 1;
    if (code > 0x10ffff) return null;
    output.splice(index++, 0, code);
  }
  return String.fromCodePoint(...output);
}

export function unicodeHostName(host: string): string | null {
  const labels = host.split('.').map((label) => (label.startsWith(ACE_PREFIX) ? punycodeDecoded(label.slice(ACE_PREFIX.length)) : label));
  return labels.includes(null) ? null : labels.join('.');
}
