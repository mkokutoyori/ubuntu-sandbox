export class BlockChangeLedger {
  private readonly blockScnsBySegment = new Map<string, Map<number, number>>();
  private clock: () => number = () => 0;

  useClock(clock: () => number): void {
    this.clock = clock;
  }

  note(segment: string, firstBlock: number, lastBlock: number): void {
    const scn = this.clock();
    let blocks = this.blockScnsBySegment.get(segment);
    if (blocks === undefined) {
      blocks = new Map<number, number>();
      this.blockScnsBySegment.set(segment, blocks);
    }
    for (let block = firstBlock; block <= lastBlock; block++) blocks.set(block, scn);
  }

  changedSince(segment: string, incrementalStartScn: number): number {
    const blocks = this.blockScnsBySegment.get(segment);
    if (blocks === undefined) return 0;
    let changed = 0;
    for (const scn of blocks.values()) if (scn >= incrementalStartScn) changed++;
    return changed;
  }

  forget(segment: string): void {
    this.blockScnsBySegment.delete(segment);
  }
}
