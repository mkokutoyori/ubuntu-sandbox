export function editDistance(left: string, right: string): number {
  const row = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[right.length];
}

export function closestWord(word: string, candidates: readonly string[]): string | null {
  const needle = word.toUpperCase();
  let best: string | null = null;
  let bestDistance = Math.max(2, Math.floor(needle.length / 3)) + 1;
  for (const candidate of candidates) {
    const distance = editDistance(needle, candidate.toUpperCase());
    if (distance < bestDistance) { best = candidate; bestDistance = distance; }
  }
  return best;
}

export function matchScore(candidate: string, typed: string): number | null {
  if (typed === '') return 0;
  const name = candidate.toUpperCase();
  const needle = typed.toUpperCase();
  if (name === needle) return 100;
  if (name.startsWith(needle)) return 90 - Math.min(name.length - needle.length, 30) / 10;
  const initials = name.split(/[_$#]/).filter(Boolean).map((part) => part[0]).join('');
  if (initials.startsWith(needle)) return 70;
  const wordStart = name.split(/[_$#]/).some((part, index) => index > 0 && part.startsWith(needle));
  if (wordStart) return 60;
  if (name.includes(needle)) return 50;
  let at = 0;
  for (const letter of needle) {
    at = name.indexOf(letter, at);
    if (at < 0) return null;
    at++;
  }
  return 30;
}
