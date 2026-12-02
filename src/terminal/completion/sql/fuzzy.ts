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
