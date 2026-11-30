export const BEEP_PORT = 10288;

const KEYWORDS: readonly (readonly [string, string])[] = [
  ['MSG', ' BEEP MSG'], ['RPY ', ' BEEP RPY'], ['ERR ', ' BEEP ERR'], ['ANS ', ' BEEP ANS'], ['NUL ', ' BEEP NUL'], ['SEQ ', ' BEEP SEQ'], ['END', ' BEEP END'],
];

function startsWith(keyword: string, bytes: readonly number[], length: number): boolean {
  if (bytes.length < 4) return false;
  if (4 > length) return false;
  for (let i = 0; i < 4; i++) {
    const expected = i < keyword.length ? keyword.charCodeAt(i) : 0;
    if (bytes[i] !== expected) return false;
    if (expected === 0) return true;
  }
  return true;
}

export function beepText(bytes: readonly number[], length: number): string {
  for (const [keyword, text] of KEYWORDS) if (startsWith(keyword, bytes, length)) return text;
  return ' BEEP (payload or undecoded)';
}
