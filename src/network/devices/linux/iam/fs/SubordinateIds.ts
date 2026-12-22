export interface IdRange {
  readonly first: number;
  readonly last: number;
}

interface Delegation extends IdRange {
  readonly owner: string;
}

type Line = Delegation | string;

const DELEGATION = /^([^:]+):(\d+):(\d+)$/;

function parse(text: string): Line[] {
  return text.split('\n').filter((line) => line !== '').map((line) => {
    const [, owner, start, count] = DELEGATION.exec(line) ?? [];
    return owner === undefined ? line : { owner, first: Number(start), last: Number(start) + Number(count) - 1 };
  });
}

function render(lines: readonly Line[]): string {
  return lines.map((line) => `${typeof line === 'string' ? line : `${line.owner}:${line.first}:${line.last - line.first + 1}`}\n`).join('');
}

const isDelegation = (line: Line): line is Delegation => typeof line !== 'string';

export function parseIdRange(text: string): IdRange | null {
  const match = /^\s*\+?(\d+)-\s*\+?(\d+)$/.exec(text);
  if (match === null) return null;
  const range = { first: Number(match[1]), last: Number(match[2]) };
  return Number.isSafeInteger(range.first) && Number.isSafeInteger(range.last) && range.first <= range.last ? range : null;
}

export function firstFreeRange(text: string, min: number, max: number, count: number): IdRange | null {
  if (count === 0 || max < min) return null;
  let low = min;
  for (const taken of parse(text).filter(isDelegation).sort((a, b) => a.first - b.first)) {
    const high = Math.min(taken.first, max + 1);
    if (high > low && high - low >= count) break;
    low = Math.max(low, taken.last + 1);
    if (low > max) return null;
  }
  return max - low + 1 >= count ? { first: low, last: low + count - 1 } : null;
}

export function holdsRange(text: string, owner: string, wanted: IdRange): boolean {
  const own = parse(text).filter(isDelegation).filter((line) => line.owner === owner);
  let next = wanted.first;
  for (;;) {
    const covering = own.find((line) => next >= line.first && next <= line.last);
    if (covering === undefined) return false;
    if (covering.last >= wanted.last) return true;
    next = covering.last + 1;
  }
}

export function withRange(text: string, owner: string, added: IdRange): string {
  return holdsRange(text, owner, added) ? text : render([...parse(text), { owner, ...added }]);
}

export function withoutRange(text: string, owner: string, removed: IdRange): string {
  const tails: Delegation[] = [];
  const kept = parse(text).flatMap((line): Line[] => {
    if (!isDelegation(line) || line.owner !== owner || removed.last < line.first || removed.first > line.last) return [line];
    if (removed.first <= line.first) return removed.last >= line.last ? [] : [{ ...line, first: removed.last + 1 }];
    if (removed.last < line.last) tails.push({ ...line, first: removed.last + 1 });
    return [{ ...line, last: removed.first - 1 }];
  });
  return render([...kept, ...tails]);
}

export function withoutOwner(text: string, owner: string): string {
  return render(parse(text).filter((line) => !isDelegation(line) || line.owner !== owner));
}
