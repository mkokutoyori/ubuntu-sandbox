const UNSUPPORTED = /^[^0-9A-Za-z~\-^.]+/;
const compare = (a: number, b: number): number => (a > b ? 1 : 0) - (a < b ? 1 : 0);
const compareText = (a: string, b: string): number => (a > b ? 1 : 0) - (a < b ? 1 : 0);

function leading(text: string, segment: RegExp): string {
  return segment.exec(text)?.[0] ?? '';
}

export function compareVersions(left: string, right: string): number {
  if (left === '' || right === '') return compareText(left, right);
  let a = left;
  let b = right;
  const prefixed = (mark: string): number => {
    if (a[0] !== mark && b[0] !== mark) return 0;
    if (a[0] !== mark || b[0] !== mark) return a[0] === mark ? -1 : 1;
    a = a.slice(1);
    b = b.slice(1);
    return 0;
  };
  for (;;) {
    a = a.replace(UNSUPPORTED, '');
    b = b.replace(UNSUPPORTED, '');
    const preRelease = prefixed('~');
    if (preRelease !== 0) return preRelease;
    if (a === '' || b === '') return compare(a.length === 0 ? 0 : 1, b.length === 0 ? 0 : 1);
    for (const mark of ['-', '^', '.']) {
      const order = prefixed(mark);
      if (order !== 0) return order;
    }
    const numeric = /^\d/.test(a) || /^\d/.test(b);
    if (numeric) {
      a = a.replace(/^0+/, '');
      b = b.replace(/^0+/, '');
    }
    const segment = numeric ? /^\d*/ : /^[A-Za-z]*/;
    const mine = leading(a, segment);
    const theirs = leading(b, segment);
    const shared = Math.min(mine.length, theirs.length);
    const byLength = compare(mine.length, theirs.length);
    const byText = compareText(mine.slice(0, shared), theirs.slice(0, shared));
    const order = numeric ? byLength || byText : byText || byLength;
    if (order !== 0) return order;
    a = a.slice(mine.length);
    b = b.slice(theirs.length);
  }
}
