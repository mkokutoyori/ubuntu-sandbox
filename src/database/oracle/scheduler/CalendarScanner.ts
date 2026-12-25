const DAYS_PER_WEEK = 7;

export class CalendarScanner {
  position = 0;

  constructor(private readonly text: string) {}

  word(): string | null {
    return this.match(/[A-Za-z][\w$#]*|"[^"]+"/y)?.toUpperCase() ?? null;
  }

  name(): string | null {
    const found = this.match(/[A-Za-z][\w$#]*|"[^"]+"/y);
    if (found === null) return null;
    return found.startsWith('"') ? found.slice(1, -1) : found.toUpperCase();
  }

  digits(): string | null {
    return this.match(/\d+/y);
  }

  unsigned(): number | null {
    const digits = this.digits();
    return digits === null ? null : Number(digits);
  }

  signed(): number | null {
    const written = this.match(/[+-]?\s*\d+/y);
    return written === null ? null : Number(written.replace(/\s+/g, ''));
  }

  durationDays(): number | null {
    const count = this.unsigned();
    if (count === null) return null;
    const unit = this.match(/[A-Za-z]/y)?.toUpperCase();
    if (unit === 'W') return count * DAYS_PER_WEEK;
    return unit === 'D' ? count : 0;
  }

  keyword(word: string): boolean {
    this.skipSpaces();
    if (this.text.slice(this.position, this.position + word.length).toUpperCase() !== word) return false;
    this.position += word.length;
    return true;
  }

  take(character: string): boolean {
    return this.keyword(character);
  }

  atEnd(): boolean {
    this.skipSpaces();
    return this.position >= this.text.length;
  }

  private match(pattern: RegExp): string | null {
    this.skipSpaces();
    pattern.lastIndex = this.position;
    const found = pattern.exec(this.text);
    if (found === null) return null;
    this.position = pattern.lastIndex;
    return found[0];
  }

  private skipSpaces(): void {
    while (/\s/.test(this.text[this.position] ?? '')) this.position++;
  }
}
