export class BufferCache {
  private readonly cachedBlocks = new Map<string, number>();
  private readonly heldSegments = new Set<string>();

  hold(segment: string): void { this.heldSegments.add(segment); }

  holds(segment: string): boolean { return this.heldSegments.has(segment); }

  read(segment: string, blocks: number): number {
    const cached = this.cachedBlocks.get(segment) ?? 0;
    if (blocks <= cached) return 0;
    this.cachedBlocks.set(segment, blocks);
    return blocks - cached;
  }

  cachedBlockCount(): number {
    let total = 0;
    for (const blocks of this.cachedBlocks.values()) total += blocks;
    return total;
  }

  flush(): void {
    this.cachedBlocks.clear();
    this.heldSegments.clear();
  }
}
