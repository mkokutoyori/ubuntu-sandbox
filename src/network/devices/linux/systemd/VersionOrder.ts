const isDigit = (character: string | undefined): boolean => character !== undefined && character >= '0' && character <= '9';
const isLetter = (character: string | undefined): boolean => character !== undefined && /[A-Za-z]/.test(character);
const isValid = (character: string): boolean => isDigit(character) || isLetter(character) || '~-^.'.includes(character);

function run(text: string, at: number, accepts: (character: string | undefined) => boolean): string {
  let end = at;
  while (accepts(text[end])) end++;
  return text.slice(at, end);
}

const compared = (a: number | string, b: number | string): number => (a < b ? -1 : a > b ? 1 : 0);

export function compareVersionStrings(left: string, right: string): number {
  let a = 0;
  let b = 0;
  const skip = (text: string, at: number): number => {
    let next = at;
    while (next < text.length && !isValid(text[next])) next++;
    return next;
  };
  for (;;) {
    a = skip(left, a);
    b = skip(right, b);
    if (left[a] === '~' || right[b] === '~') {
      if (left[a] !== right[b]) return left[a] === '~' ? -1 : 1;
      a++; b++;
      continue;
    }
    if (a >= left.length || b >= right.length) return compared(left.length - a, right.length - b);
    let separated = false;
    for (const separator of ['-', '^', '.']) {
      if (left[a] !== separator && right[b] !== separator) continue;
      if (left[a] !== right[b]) return left[a] === separator ? -1 : 1;
      a++; b++;
      separated = true;
      break;
    }
    if (separated) continue;
    const numeric = isDigit(left[a]) || isDigit(right[b]);
    const accepts = numeric ? isDigit : isLetter;
    const first = run(left, a, accepts);
    const second = run(right, b, accepts);
    a += first.length;
    b += second.length;
    if (numeric && (first === '' || second === '')) return compared(first.length, second.length);
    const order = numeric ? compared(Number(first), Number(second)) : compared(first, second);
    if (order !== 0) return order;
  }
}
