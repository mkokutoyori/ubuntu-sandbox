export interface AddressLayout {
  readonly exeBase: number;
  readonly brkOffset: number;
  readonly mmapBase: number;
  readonly stackTop: number;
}

export type RegionKind = 'exe' | 'heap' | 'anon' | 'lib' | 'stack';

export interface AddressRegion {
  readonly start: number;
  readonly kib: number;
  readonly mode: string;
  readonly kind: RegionKind;
  readonly share: number;
}

const PAGE_BYTES = 4096;
const PIE_BASE = 0x5555_5555_4000;
const TASK_SIZE = 0x7fff_ffff_f000;
const MMAP_RANDOM_BITS = 28;
const STACK_RANDOM_PAGES = 0x40_0000;
const BRK_RANDOM_BYTES = 0x0200_0000;
const STACK_RLIMIT_BYTES = 8 * 1024 * 1024;
const STACK_GUARD_GAP_BYTES = 256 * PAGE_BYTES;
const MMAP_GAP_MINIMUM_BYTES = 128 * 1024 * 1024;

const LAYOUT: ReadonlyArray<{ share: number; mode: string; kind: RegionKind }> = [
  { share: 0.03, mode: 'r--', kind: 'exe' },
  { share: 0.13, mode: 'r-x', kind: 'exe' },
  { share: 0.03, mode: 'r--', kind: 'exe' },
  { share: 0.01, mode: 'rw-', kind: 'exe' },
  { share: 0.30, mode: 'rw-', kind: 'heap' },
  { share: 0.22, mode: 'r-x', kind: 'lib' },
  { share: 0.08, mode: 'r--', kind: 'lib' },
  { share: 0.18, mode: 'rw-', kind: 'anon' },
  { share: 0.02, mode: 'rw-', kind: 'stack' },
];

function randomPages(random: () => number, count: number): number {
  return Math.floor(random() * count) * PAGE_BYTES;
}

export function chooseAddressLayout(randomizeVaSpace: number, random: () => number = Math.random): AddressLayout {
  const randomized = randomizeVaSpace !== 0;
  const stackRandom = randomized ? STACK_RANDOM_PAGES * PAGE_BYTES : 0;
  const gap = Math.max(STACK_RLIMIT_BYTES + stackRandom + STACK_GUARD_GAP_BYTES, MMAP_GAP_MINIMUM_BYTES);
  return {
    exeBase: PIE_BASE + (randomized ? randomPages(random, 2 ** MMAP_RANDOM_BITS) : 0),
    brkOffset: randomizeVaSpace > 1 ? randomPages(random, BRK_RANDOM_BYTES / PAGE_BYTES) : 0,
    mmapBase: TASK_SIZE - gap - (randomized ? randomPages(random, 2 ** MMAP_RANDOM_BITS) : 0),
    stackTop: TASK_SIZE - (randomized ? randomPages(random, STACK_RANDOM_PAGES) : 0),
  };
}

function pageKib(kib: number): number {
  return Math.max(4, Math.round(kib / 4) * 4);
}

export function addressRegions(vsizeKib: number, layout: AddressLayout): AddressRegion[] {
  let allocated = 0;
  const sized = LAYOUT.map((region, index) => {
    const kib = index === LAYOUT.length - 1 ? Math.max(4, vsizeKib - allocated) : pageKib(vsizeKib * region.share);
    allocated += kib;
    return { ...region, kib };
  });
  const regions: AddressRegion[] = [];
  let cursor = layout.exeBase;
  for (const region of sized.filter((candidate) => candidate.kind === 'exe')) {
    regions.push({ ...region, start: cursor });
    cursor += region.kib * 1024;
  }
  const heap = sized.find((candidate) => candidate.kind === 'heap')!;
  regions.push({ ...heap, start: cursor + layout.brkOffset });
  let top = layout.mmapBase;
  const mapped: AddressRegion[] = [];
  for (const region of sized.filter((candidate) => candidate.kind === 'lib' || candidate.kind === 'anon').reverse()) {
    top -= region.kib * 1024;
    mapped.unshift({ ...region, start: top });
  }
  regions.push(...mapped);
  const stack = sized.find((candidate) => candidate.kind === 'stack')!;
  regions.push({ ...stack, start: layout.stackTop - stack.kib * 1024 });
  return regions;
}

export interface MapsNames {
  readonly exe: string;
  readonly exeInode: number;
  readonly lib: string;
  readonly libInode: number;
}

const ROOT_DEVICE = '08:01';
const NAME_COLUMN = 73;

export function renderMaps(regions: readonly AddressRegion[], names: MapsNames): string {
  const lines: string[] = [];
  let exeOffset = 0;
  let libOffset = 0;
  for (const region of regions) {
    const end = region.start + region.kib * 1024;
    const mapped = region.kind === 'exe' ? { name: names.exe, inode: names.exeInode, offset: exeOffset }
      : region.kind === 'lib' ? { name: names.lib, inode: names.libInode, offset: libOffset } : null;
    if (region.kind === 'exe') exeOffset += region.kib * 1024;
    if (region.kind === 'lib') libOffset += region.kib * 1024;
    const prefix = `${region.start.toString(16)}-${end.toString(16)} ${region.mode}p `
      + `${(mapped?.offset ?? 0).toString(16).padStart(8, '0')} ${mapped === null ? '00:00' : ROOT_DEVICE} ${mapped?.inode ?? 0} `;
    const name = mapped?.name ?? (region.kind === 'heap' ? '[heap]' : region.kind === 'stack' ? '[stack]' : null);
    lines.push(name === null ? prefix : `${prefix.padEnd(NAME_COLUMN)}${name}`);
  }
  return `${lines.join('\n')}\n`;
}

export const LIBC_PATH = '/usr/lib/x86_64-linux-gnu/libc.so.6';
export const LIBC_BYTES = 2_220_400;
