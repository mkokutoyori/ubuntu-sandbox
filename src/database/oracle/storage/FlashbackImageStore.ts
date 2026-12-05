const BLOCK = 4096;
const FROM_START = 1;
const FROM_END = 2;

type Block = string | typeof FROM_START | typeof FROM_END;

interface ReverseDelta {
  length: number;
  blocks: Block[];
}

interface ChainEntry {
  file: string;
  full?: string;
  delta?: ReverseDelta;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function detached(text: string): string {
  return decoder.decode(encoder.encode(text));
}

function deltaOf(older: string, newer: string): ReverseDelta {
  const blocks: Block[] = [];
  for (let offset = 0; offset < older.length; offset += BLOCK) {
    const text = older.slice(offset, offset + BLOCK);
    const fromEnd = newer.length - (older.length - offset);
    if (newer.startsWith(text, offset)) blocks.push(FROM_START);
    else if (fromEnd >= 0 && newer.startsWith(text, fromEnd)) blocks.push(FROM_END);
    else blocks.push(detached(text));
  }
  return { length: older.length, blocks };
}

function applyDelta(delta: ReverseDelta, newer: string): string {
  const parts: string[] = [];
  delta.blocks.forEach((block, index) => {
    const offset = index * BLOCK;
    const size = Math.min(BLOCK, delta.length - offset);
    if (block === FROM_START) parts.push(newer.slice(offset, offset + size));
    else if (block === FROM_END) {
      const start = newer.length - (delta.length - offset);
      parts.push(newer.slice(start, start + size));
    } else parts.push(block);
  });
  return parts.join('');
}

export class FlashbackImageStore {
  private readonly chains = new Map<string, ChainEntry[]>();

  push(file: string, images: Record<string, string>): void {
    for (const [path, image] of Object.entries(images)) {
      const chain = this.chains.get(path) ?? [];
      const head = chain[chain.length - 1];
      if (head?.full !== undefined) {
        head.delta = deltaOf(head.full, image);
        delete head.full;
      }
      chain.push({ file, full: image });
      this.chains.set(path, chain);
    }
  }

  restore(file: string): Record<string, string> | null {
    const out: Record<string, string> = {};
    let found = false;
    for (const [path, chain] of this.chains) {
      const index = chain.findIndex(entry => entry.file === file);
      if (index < 0) continue;
      found = true;
      out[path] = this.imageAt(chain, index);
    }
    return found ? out : null;
  }

  dropOldest(file: string): void {
    for (const [path, chain] of this.chains) {
      if (chain[0]?.file !== file) continue;
      if (chain.length === 1) this.chains.delete(path);
      else chain.shift();
    }
  }

  truncateAfter(file: string): void {
    for (const [path, chain] of this.chains) {
      const index = chain.findIndex(entry => entry.file === file);
      if (index < 0) { this.chains.delete(path); continue; }
      const image = this.imageAt(chain, index);
      chain.length = index + 1;
      chain[index] = { file, full: image };
    }
  }

  clear(): void {
    this.chains.clear();
  }

  retainedCharacters(): number {
    let total = 0;
    for (const chain of this.chains.values()) for (const entry of chain) total += (entry.full?.length ?? 0) + (entry.delta?.blocks.reduce((sum: number, block) => sum + (typeof block === 'string' ? block.length : 0), 0) ?? 0);
    return total;
  }

  private imageAt(chain: ChainEntry[], index: number): string {
    let image = chain[chain.length - 1].full!;
    for (let i = chain.length - 2; i >= index; i--) {
      image = applyDelta(chain[i].delta!, image);
    }
    return image;
  }
}
