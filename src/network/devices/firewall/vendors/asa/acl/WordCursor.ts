import { CliIncomplete, CliInvalidInput } from '../../../../shells/cli/CliDiagnostic';

export class WordCursor {
  private at = 0;

  constructor(private readonly words: readonly string[]) {}

  static of(text: string | undefined): WordCursor {
    return new WordCursor((text ?? '').trim().split(/\s+/).filter(Boolean));
  }

  peek(): string | undefined { return this.words[this.at]; }

  after(count: number): string | undefined { return this.words[this.at + count]; }

  done(): boolean { return this.at >= this.words.length; }

  take(): string {
    const word = this.words[this.at];
    if (word === undefined) throw new CliIncomplete();
    this.at++;
    return word;
  }

  accept(keyword: string): boolean {
    if (this.peek() !== keyword) return false;
    this.at++;
    return true;
  }

  expect(keyword: string): void {
    if (this.take() !== keyword) this.refuse();
  }

  require<T>(read: (word: string) => T | undefined): T {
    const value = read(this.take());
    if (value === undefined) this.refuse();
    return value as T;
  }

  demand<T>(read: () => T | undefined): T {
    if (this.done()) throw new CliIncomplete();
    const value = read();
    if (value === undefined) { this.at++; this.refuse(); }
    return value as T;
  }

  rest(): string {
    const text = this.words.slice(this.at).join(' ');
    this.at = this.words.length;
    return text;
  }

  finish(): void {
    if (this.done()) return;
    this.at++;
    this.refuse();
  }

  refuse(): never { throw new CliInvalidInput({ token: this.words[this.at - 1] }); }
}
