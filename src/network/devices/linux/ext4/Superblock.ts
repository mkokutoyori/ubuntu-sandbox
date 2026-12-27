import { uuidFromSeed } from '@/network/devices/host/hardware/HardwareIdentity';
import { featuresInOrder, JAMMY_FEATURES } from './Ext4Features';
import { crc32c } from '@/network/rsyslog/engine/segdisk/Crc32c';

export const LONGEST_LABEL = 16;
export const BLOCK = 4096;
const BLOCKS_PER_GROUP = 32768;
export const INODE_SIZE = 256;
const INODE_RATIO = 16384;
const DESCRIPTOR_SIZE = 64;
const GROUPS_PER_FLEX = 16;
const ADDRESSES_PER_BLOCK = 1024;
export const RESERVED_INODES = 11;
const LARGEST_32_BIT = 0xffffffff;

export type ErrorsBehavior = 1 | 2 | 3;

export interface TunableSettings {
  maximumMountCount: number;
  mountCount: number;
  intervalSeconds: number;
  errors: ErrorsBehavior;
  reservedBlocks: number | null;
  reservedUid: number;
  reservedGid: number;
  lastCheckedMs: number;
  features: readonly string[];
  mountOptions: readonly string[];
  extendedMountOptions: string;
  lastMountedOn: string | null;
  hashAlgorithm: string;
  stride: number;
  stripeWidth: number;
  isTestFilesystem: boolean;
  needsCheck: boolean;
  hasErrors: boolean;
  journalBlocks: number | null;
  mountedMs: number | null;
  staleResizeInode: boolean;
  mmpInterval: number;
  quotaTypes: readonly QuotaType[];
  checksumSeed: string | null;
}

export const NULL_UUID = '00000000-0000-0000-0000-000000000000';

export type QuotaType = 'usr' | 'grp' | 'prj';

const QUOTA_INODES: Readonly<Record<QuotaType, readonly [label: string, inode: number]>> = {
  usr: ['User quota inode', 3], grp: ['Group quota inode', 4], prj: ['Project quota inode', 12],
};

export const DEFAULT_MMP_INTERVAL = 5;

export interface SuperblockFacts {
  readonly sizeBytes: number;
  readonly freeBytes: number;
  readonly usedInodes: number;
  readonly uuid: string;
  readonly label: string;
  readonly lastMountedOn: string;
  readonly isMounted: boolean;
  readonly createdMs: number;
  readonly mountedMs: number;
  readonly writtenMs: number;
  readonly settings: TunableSettings;
}

export interface Geometry {
  readonly blocks: number;
  readonly groups: number;
  readonly inodes: number;
  readonly inodesPerGroup: number;
  readonly inodeBlocksPerGroup: number;
  readonly descriptorBlocks: number;
  readonly reservedDescriptorBlocks: number;
  readonly journalBlocks: number;
}

const JOURNAL_SIZES: readonly (readonly [number, number])[] = [
  [32768, 1024], [256 * 1024, 4096], [512 * 1024, 8192], [4096 * 1024, 16384], [8192 * 1024, 32768], [16384 * 1024, 65536], [32768 * 1024, 131072],
];

export function geometryOf(sizeBytes: number): Geometry {
  const blocks = Math.floor(sizeBytes / BLOCK);
  const groups = Math.ceil(blocks / BLOCKS_PER_GROUP);
  const inodesPerBlock = BLOCK / INODE_SIZE;
  const inodeBlocksPerGroup = Math.ceil(Math.ceil((blocks * BLOCK) / INODE_RATIO / groups) / inodesPerBlock);
  const inodesPerGroup = inodeBlocksPerGroup * inodesPerBlock;
  const descriptorsPerBlock = BLOCK / DESCRIPTOR_SIZE;
  const descriptorBlocks = Math.ceil(groups / descriptorsPerBlock);
  const growth = blocks < LARGEST_32_BIT / 1024 ? blocks * 1024 : LARGEST_32_BIT;
  const reserved = Math.ceil(Math.ceil(growth / BLOCKS_PER_GROUP) / descriptorsPerBlock) - descriptorBlocks;
  return {
    blocks, groups, inodes: inodesPerGroup * groups, inodesPerGroup, inodeBlocksPerGroup, descriptorBlocks,
    reservedDescriptorBlocks: Math.min(ADDRESSES_PER_BLOCK, reserved),
    journalBlocks: JOURNAL_SIZES.find(([limit]) => blocks < limit)?.[1] ?? 262144,
  };
}

export function defaultSettings(createdMs: number): TunableSettings {
  return {
    maximumMountCount: -1, mountCount: 1, intervalSeconds: 0, errors: 1, reservedBlocks: null, reservedUid: 0, reservedGid: 0, lastCheckedMs: createdMs,
    features: JAMMY_FEATURES, mountOptions: ['user_xattr', 'acl'], extendedMountOptions: '', lastMountedOn: null, hashAlgorithm: 'half_md4', stride: 0, stripeWidth: 0,
    isTestFilesystem: false, needsCheck: false, hasErrors: false, journalBlocks: null, mountedMs: null, staleResizeInode: false, mmpInterval: 0, quotaTypes: [], checksumSeed: null,
  };
}

export function reservedBlocksOf(blocks: number, settings: TunableSettings): number {
  return settings.reservedBlocks ?? Math.floor(blocks * 0.05);
}

export function intervalText(seconds: number): string {
  if (seconds === 0) return '<none>';
  let left = seconds;
  const parts: string[] = [];
  for (const [unit, name] of [[86400 * 30, 'month'], [86400 * 7, 'week'], [86400, 'day']] as const) {
    const count = Math.floor(left / unit);
    left -= count * unit;
    if (count > 0) parts.push(`${count} ${name}${count > 1 ? 's' : ''}`);
  }
  const two = (value: number): string => String(value).padStart(2, '0');
  if (left > 0) parts.push(`${Math.floor(left / 3600)}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}`);
  return parts.join(', ');
}

const ERRORS_TEXT: Readonly<Record<ErrorsBehavior, string>> = { 1: 'Continue', 2: 'Remount read-only', 3: 'Panic' };

export interface SuperblockNames {
  user(uid: number): string | null;
  group(gid: number): string | null;
  ctime(ms: number): string;
}

const hex = (value: number): string => `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
const field = (name: string, value: string | number): string => `${`${name}:`.padEnd(26)}${value}`;

export function superblockLines(facts: SuperblockFacts, names: SuperblockNames): string[] {
  const { settings } = facts;
  const shape = geometryOf(facts.sizeBytes);
  const features = new Set([...settings.features, ...(facts.isMounted && settings.features.includes('has_journal') ? ['needs_recovery'] : [])]);
  const state = `${settings.needsCheck ? 'not clean' : 'clean'}${settings.hasErrors ? ' with errors' : ''}`;
  const owner = (id: number, kind: 'user' | 'group', name: string | null): string => `${id} (${kind} ${name ?? 'unknown'})`;
  return [
    field('Filesystem volume name', facts.label === '' ? '<none>' : facts.label),
    field('Last mounted on', facts.lastMountedOn === '' ? '<not available>' : facts.lastMountedOn),
    field('Filesystem UUID', facts.uuid === NULL_UUID ? '<none>' : facts.uuid),
    field('Filesystem magic number', '0xEF53'),
    field('Filesystem revision #', '1 (dynamic)'),
    field('Filesystem features', featuresInOrder(features).join(' ') || '(none)'),
    field('Filesystem flags', `signed_directory_hash ${settings.isTestFilesystem ? 'test_filesystem ' : ''}`),
    field('Default mount options', settings.mountOptions.join(' ') || '(none)'),
    ...(settings.extendedMountOptions === '' ? [] : [field('Mount options', settings.extendedMountOptions)]),
    field('Filesystem state', state),
    field('Errors behavior', ERRORS_TEXT[settings.errors]),
    field('Filesystem OS type', 'Linux'),
    field('Inode count', shape.inodes),
    field('Block count', shape.blocks),
    field('Reserved block count', reservedBlocksOf(shape.blocks, settings)),
    field('Free blocks', freeBlocksOf(facts, shape)),
    field('Free inodes', Math.max(0, shape.inodes - facts.usedInodes)),
    field('First block', 0),
    field('Block size', BLOCK),
    field('Fragment size', BLOCK),
    ...(features.has('64bit') ? [field('Group descriptor size', DESCRIPTOR_SIZE)] : []),
    ...(shape.reservedDescriptorBlocks === 0 || !features.has('resize_inode') ? [] : [field('Reserved GDT blocks', shape.reservedDescriptorBlocks)]),
    field('Blocks per group', BLOCKS_PER_GROUP),
    field('Fragments per group', BLOCKS_PER_GROUP),
    field('Inodes per group', shape.inodesPerGroup),
    field('Inode blocks per group', shape.inodeBlocksPerGroup),
    ...(settings.stride === 0 ? [] : [field('RAID stride', settings.stride)]),
    ...(settings.stripeWidth === 0 ? [] : [field('RAID stripe width', settings.stripeWidth)]),
    field('Flex block group size', GROUPS_PER_FLEX),
    field('Filesystem created', names.ctime(facts.createdMs)),
    field('Last mount time', facts.lastMountedOn === '' ? 'n/a' : names.ctime(facts.mountedMs)),
    field('Last write time', names.ctime(facts.writtenMs)),
    field('Mount count', settings.mountCount),
    field('Maximum mount count', settings.maximumMountCount),
    field('Last checked', names.ctime(settings.lastCheckedMs)),
    field('Check interval', `${settings.intervalSeconds} (${intervalText(settings.intervalSeconds)})`),
    ...(settings.intervalSeconds === 0 ? [] : [field('Next check after', names.ctime(settings.lastCheckedMs + settings.intervalSeconds * 1000))]),
    field('Reserved blocks uid', owner(settings.reservedUid, 'user', names.user(settings.reservedUid))),
    field('Reserved blocks gid', owner(settings.reservedGid, 'group', names.group(settings.reservedGid))),
    field('First inode', RESERVED_INODES),
    `Inode size:\t          ${INODE_SIZE}`,
    field('Required extra isize', 32),
    field('Desired extra isize', 32),
    ...(features.has('has_journal') ? [field('Journal inode', 8)] : []),
    field('Default directory hash', settings.hashAlgorithm),
    field('Directory Hash Seed', uuidFromSeed(`hash-seed:${facts.uuid}`)),
    ...(features.has('has_journal') ? [field('Journal backup', 'inode blocks')] : []),
    ...(features.has('mmp') ? [field('MMP block number', shape.blocks - 1), field('MMP update interval', settings.mmpInterval)] : []),
    ...settings.quotaTypes.map((type) => field(...QUOTA_INODES[type])),
    ...(features.has('metadata_csum') ? [field('Checksum type', 'crc32c'), field('Checksum', hex(crc32c(`superblock:${facts.uuid}:${JSON.stringify(settings)}`)))] : []),
    ...(settings.checksumSeed === null ? [] : [field('Checksum seed', hex(crc32c(settings.checksumSeed)))]),
    ...(features.has('casefold') ? [field('Character encoding', 'utf8-12.1')] : []),
  ];
}

export function journalLines(facts: SuperblockFacts): string[] {
  if (!facts.settings.features.includes('has_journal')) return [];
  const journalBlocks = facts.settings.journalBlocks ?? geometryOf(facts.sizeBytes).journalBlocks;
  const kilobytes = (journalBlocks * BLOCK) / 1024;
  return [
    field('Journal features', 'journal_incompat_revoke journal_64bit journal_checksum_v3'),
    field('Total journal size', kilobytes < 8192 ? `${kilobytes}k` : `${Math.floor(kilobytes / 1024)}M`),
    field('Total journal blocks', journalBlocks),
    field('Max transaction length', journalBlocks),
    field('Fast commit length', 0),
    field('Journal sequence', hex(facts.settings.mountCount + 1)),
    field('Journal start', 1),
    field('Journal checksum type', 'crc32c'),
    field('Journal checksum', hex(crc32c(`journal:${facts.uuid}`))),
  ];
}

const isPowerOf = (value: number, base: number): boolean => {
  let power = base;
  while (power < value) power *= base;
  return power === value;
};

const holdsSuperblock = (group: number): boolean => group <= 1 || [3, 5, 7].some((base) => isPowerOf(group, base));

export function backupSuperblocks({ sizeBytes }: SuperblockFacts): number[] {
  return Array.from({ length: geometryOf(sizeBytes).groups }, (_, group) => group).filter(holdsSuperblock).map((group) => group * BLOCKS_PER_GROUP);
}

interface GroupLayout {
  readonly group: number;
  readonly first: number;
  readonly last: number;
  readonly superblock: number | null;
  readonly blockBitmap: number;
  readonly inodeBitmap: number;
  readonly inodeTable: number;
  readonly metadataBlocks: number;
}

function groupLayouts(shape: Geometry): GroupLayout[] {
  const heading = 1 + shape.descriptorBlocks + shape.reservedDescriptorBlocks;
  return Array.from({ length: shape.groups }, (_, group) => {
    const first = group * BLOCKS_PER_GROUP;
    const last = Math.min(first + BLOCKS_PER_GROUP, shape.blocks) - 1;
    const member = group % GROUPS_PER_FLEX;
    const leader = group - member;
    const base = leader * BLOCKS_PER_GROUP + (holdsSuperblock(leader) ? heading : 0);
    const members = Math.min(GROUPS_PER_FLEX, shape.groups - leader);
    return {
      group, first, last, superblock: holdsSuperblock(group) ? first : null,
      blockBitmap: base + member, inodeBitmap: base + GROUPS_PER_FLEX + member, inodeTable: base + 2 * GROUPS_PER_FLEX + member * shape.inodeBlocksPerGroup,
      metadataBlocks: (holdsSuperblock(group) ? heading : 0) + (member === 0 ? 2 * GROUPS_PER_FLEX + members * shape.inodeBlocksPerGroup : 0),
    };
  });
}

const range = (from: number, to: number): string => (from === to ? `${from}` : `${from}-${to}`);

const metadataBlocksOf = (layouts: readonly GroupLayout[]): number => layouts.reduce((sum, layout) => sum + layout.metadataBlocks, 0);

export function freeBlocksOf(facts: SuperblockFacts, shape: Geometry): number {
  return Math.max(0, Math.min(Math.floor(facts.freeBytes / BLOCK), shape.blocks - metadataBlocksOf(groupLayouts(shape)) - (facts.settings.features.includes('has_journal') ? facts.settings.journalBlocks ?? shape.journalBlocks : 0)));
}

export function groupTableLines(facts: SuperblockFacts): string[] {
  const shape = geometryOf(facts.sizeBytes);
  return ['group:block:super:gdt:bbitmap:ibitmap:itable', ...groupLayouts(shape).map(({ group, first, superblock, blockBitmap, inodeBitmap, inodeTable }) => [
    group, first, superblock ?? -1, superblock === null ? -1 : `${superblock + 1}-${superblock + shape.descriptorBlocks}`, blockBitmap, inodeBitmap, inodeTable,
  ].join(':'))];
}

export function groupLines(facts: SuperblockFacts): string[] {
  const shape = geometryOf(facts.sizeBytes);
  const layouts = groupLayouts(shape);
  const metadata = metadataBlocksOf(layouts);
  let data = shape.blocks - metadata - freeBlocksOf(facts, shape);
  let inodes = facts.usedInodes;
  const sum = (what: string, digits: number): string => `0x${crc32c(`${what}:${facts.uuid}`).toString(16).padStart(8, '0').slice(0, digits)}`;
  const lines: string[] = [''];
  for (const layout of layouts) {
    const { group, first, last, superblock } = layout;
    const relative = (block: number, silentAtStart = false): string => {
      if (block < first || block > last) {
        const holder = Math.floor(block / BLOCKS_PER_GROUP);
        return ` (bg #${holder} + ${block - holder * BLOCKS_PER_GROUP})`;
      }
      return silentAtStart && block === first ? '' : ` (+${block - first})`;
    };
    const room = last - first + 1 - layout.metadataBlocks;
    const filled = Math.min(room, data);
    data -= filled;
    const usedInodes = Math.min(shape.inodesPerGroup, inodes);
    inodes -= usedInodes;
    const freeInodes = shape.inodesPerGroup - usedInodes;
    const flags = [...(usedInodes === 0 ? ['INODE_UNINIT'] : []), ...(filled === 0 && layout.metadataBlocks === 0 && group !== shape.groups - 1 ? ['BLOCK_UNINIT'] : []), 'ITABLE_ZEROED'];
    lines.push(`Group ${group}: (Blocks ${first}-${last}) csum ${sum(`group${group}`, 4)} [${flags.join(', ')}]`);
    if (superblock !== null) {
      const descriptors = superblock + shape.descriptorBlocks;
      lines.push(`  ${group === 0 ? 'Primary' : 'Backup'} superblock at ${superblock}, Group descriptors at ${superblock + 1}-${descriptors}`);
      if (shape.reservedDescriptorBlocks > 0) lines.push(`  Reserved GDT blocks at ${descriptors + 1}-${descriptors + shape.reservedDescriptorBlocks}`);
    }
    const firstFree = first + layout.metadataBlocks + filled;
    lines.push(
      `  Block bitmap at ${layout.blockBitmap}${relative(layout.blockBitmap)}, csum ${sum(`blocks${group}`, 8)}`,
      `  Inode bitmap at ${layout.inodeBitmap}${relative(layout.inodeBitmap)}, csum ${sum(`inodes${group}`, 8)}`,
      `  Inode table at ${layout.inodeTable}-${layout.inodeTable + shape.inodeBlocksPerGroup - 1}${relative(layout.inodeTable, true)}`,
      `  ${room - filled} free blocks, ${freeInodes} free inodes, ${group === 0 ? 2 : 0} directories${freeInodes === 0 ? '' : `, ${freeInodes} unused inodes`}`,
      `  Free blocks: ${firstFree > last ? '' : range(firstFree, last)}`,
      `  Free inodes: ${freeInodes === 0 ? '' : range(group * shape.inodesPerGroup + usedInodes + 1, (group + 1) * shape.inodesPerGroup)}`,
    );
  }
  return lines;
}
