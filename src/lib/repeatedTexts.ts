const REPEATS_WORTH_KNOWING = 2;

export class RepeatedTexts {
  private known: Map<string, string> | null = new Map();
  private seen = 0;

  constructor(private readonly judgedAfter = Number.POSITIVE_INFINITY) {}

  once(text: string): string {
    if (this.known === null) return text;
    const first = this.known.get(text);
    this.seen += 1;
    if (first !== undefined) return first;
    this.known.set(text, text);
    if (this.seen >= this.judgedAfter && this.known.size * REPEATS_WORTH_KNOWING > this.seen) this.known = null;
    return text;
  }
}
