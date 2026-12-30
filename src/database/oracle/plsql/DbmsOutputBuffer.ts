export class DbmsOutputBuffer {
  readonly lines: string[] = [];
  private partialLine = '';
  private used = 0;

  reserve(length: number): number {
    this.used += length;
    return this.used;
  }

  putLine(text: string): void {
    this.lines.push(this.partialLine + text);
    this.partialLine = '';
  }

  put(text: string): void {
    this.partialLine += text;
  }

  clear(): void {
    this.lines.length = 0;
    this.partialLine = '';
    this.used = 0;
  }

  take(count: number): string[] {
    const taken = this.lines.splice(0, count);
    this.lines.length = 0;
    return taken;
  }
}

export function printedLinesOfFailure(failure: unknown): readonly string[] {
  return (failure as { printedBefore?: readonly string[] } | null)?.printedBefore ?? [];
}
