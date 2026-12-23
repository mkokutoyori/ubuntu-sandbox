import type { FileType } from '../VirtualFileSystem';

export const EXT4_SECRM_FL = 0x00000001;
export const EXT4_UNRM_FL = 0x00000002;
export const EXT4_COMPR_FL = 0x00000004;
export const EXT4_SYNC_FL = 0x00000008;
export const EXT4_IMMUTABLE_FL = 0x00000010;
export const EXT4_APPEND_FL = 0x00000020;
export const EXT4_NODUMP_FL = 0x00000040;
export const EXT4_NOATIME_FL = 0x00000080;
export const EXT4_DIRTY_FL = 0x00000100;
export const EXT4_COMPRBLK_FL = 0x00000200;
export const EXT4_NOCOMPR_FL = 0x00000400;
export const EXT4_ENCRYPT_FL = 0x00000800;
export const EXT4_INDEX_FL = 0x00001000;
export const EXT4_JOURNAL_DATA_FL = 0x00004000;
export const EXT4_NOTAIL_FL = 0x00008000;
export const EXT4_DIRSYNC_FL = 0x00010000;
export const EXT4_TOPDIR_FL = 0x00020000;
export const EXT4_HUGE_FILE_FL = 0x00040000;
export const EXT4_EXTENTS_FL = 0x00080000;
export const EXT4_VERITY_FL = 0x00100000;
export const EXT4_EOFBLOCKS_FL = 0x00400000;
export const FS_NOCOW_FL = 0x00800000;
export const EXT4_DAX_FL = 0x02000000;
export const EXT4_INLINE_DATA_FL = 0x10000000;
export const EXT4_PROJINHERIT_FL = 0x20000000;
export const EXT4_CASEFOLD_FL = 0x40000000;

export const EXT4_FL_USER_MODIFIABLE = EXT4_SECRM_FL | EXT4_UNRM_FL | EXT4_COMPR_FL | EXT4_SYNC_FL | EXT4_IMMUTABLE_FL
  | EXT4_APPEND_FL | EXT4_NODUMP_FL | EXT4_NOATIME_FL | EXT4_JOURNAL_DATA_FL | EXT4_NOTAIL_FL | EXT4_DIRSYNC_FL
  | EXT4_TOPDIR_FL | EXT4_EXTENTS_FL | EXT4_EOFBLOCKS_FL | EXT4_DAX_FL | EXT4_PROJINHERIT_FL | EXT4_CASEFOLD_FL;

export const EXT4_FL_USER_VISIBLE = EXT4_FL_USER_MODIFIABLE | EXT4_DIRTY_FL | EXT4_COMPRBLK_FL | EXT4_NOCOMPR_FL
  | EXT4_ENCRYPT_FL | EXT4_INDEX_FL | EXT4_VERITY_FL | EXT4_INLINE_DATA_FL;

export const EXT4_FL_INHERITED = EXT4_SECRM_FL | EXT4_UNRM_FL | EXT4_COMPR_FL | EXT4_SYNC_FL | EXT4_NODUMP_FL
  | EXT4_NOATIME_FL | EXT4_NOCOMPR_FL | EXT4_JOURNAL_DATA_FL | EXT4_NOTAIL_FL | EXT4_DIRSYNC_FL
  | EXT4_PROJINHERIT_FL | EXT4_CASEFOLD_FL | EXT4_DAX_FL;

const EXT4_REG_FLMASK = ~(EXT4_DIRSYNC_FL | EXT4_TOPDIR_FL | EXT4_CASEFOLD_FL | EXT4_PROJINHERIT_FL);
const EXT4_OTHER_FLMASK = EXT4_NODUMP_FL | EXT4_NOATIME_FL;

export function ext4MaskFlags(type: FileType, flags: number): number {
  if (type === 'directory') return flags;
  if (type === 'file') return (flags & EXT4_REG_FLMASK) >>> 0;
  return flags & EXT4_OTHER_FLMASK;
}

export function initialInodeFlags(type: FileType, parentFlags: number): number {
  const inherited = ext4MaskFlags(type, parentFlags & EXT4_FL_INHERITED);
  return type === 'file' || type === 'directory' ? (inherited | EXT4_EXTENTS_FL) >>> 0 : inherited;
}

export function isImmutableFlags(flags: number): boolean {
  return (flags & EXT4_IMMUTABLE_FL) !== 0;
}

export function isAppendOnlyFlags(flags: number): boolean {
  return (flags & EXT4_APPEND_FL) !== 0;
}

const PRINTED_FLAGS: readonly (readonly [number, string, string])[] = [
  [EXT4_SECRM_FL, 's', 'Secure_Deletion'],
  [EXT4_UNRM_FL, 'u', 'Undelete'],
  [EXT4_SYNC_FL, 'S', 'Synchronous_Updates'],
  [EXT4_DIRSYNC_FL, 'D', 'Synchronous_Directory_Updates'],
  [EXT4_IMMUTABLE_FL, 'i', 'Immutable'],
  [EXT4_APPEND_FL, 'a', 'Append_Only'],
  [EXT4_NODUMP_FL, 'd', 'No_Dump'],
  [EXT4_NOATIME_FL, 'A', 'No_Atime'],
  [EXT4_COMPR_FL, 'c', 'Compression_Requested'],
  [EXT4_ENCRYPT_FL, 'E', 'Encrypted'],
  [EXT4_JOURNAL_DATA_FL, 'j', 'Journaled_Data'],
  [EXT4_INDEX_FL, 'I', 'Indexed_directory'],
  [EXT4_NOTAIL_FL, 't', 'No_Tailmerging'],
  [EXT4_TOPDIR_FL, 'T', 'Top_of_Directory_Hierarchies'],
  [EXT4_EXTENTS_FL, 'e', 'Extents'],
  [FS_NOCOW_FL, 'C', 'No_COW'],
  [EXT4_DAX_FL, 'x', 'DAX'],
  [EXT4_CASEFOLD_FL, 'F', 'Casefold'],
  [EXT4_INLINE_DATA_FL, 'N', 'Inline_Data'],
  [EXT4_PROJINHERIT_FL, 'P', 'Project_Hierarchy'],
  [EXT4_VERITY_FL, 'V', 'Verity'],
  [EXT4_NOCOMPR_FL, 'm', 'Dont_Compress'],
];

export function printFlags(flags: number, long = false): string {
  if (!long) return PRINTED_FLAGS.map(([flag, short]) => ((flags & flag) !== 0 ? short : '-')).join('');
  const names = PRINTED_FLAGS.filter(([flag]) => (flags & flag) !== 0).map(([, , name]) => name);
  return names.length === 0 ? '---' : names.join(', ');
}

const CHATTR_LETTERS: ReadonlyMap<string, number> = new Map([
  ['A', EXT4_NOATIME_FL], ['S', EXT4_SYNC_FL], ['D', EXT4_DIRSYNC_FL], ['a', EXT4_APPEND_FL],
  ['c', EXT4_COMPR_FL], ['m', EXT4_NOCOMPR_FL], ['d', EXT4_NODUMP_FL], ['e', EXT4_EXTENTS_FL],
  ['i', EXT4_IMMUTABLE_FL], ['j', EXT4_JOURNAL_DATA_FL], ['P', EXT4_PROJINHERIT_FL], ['s', EXT4_SECRM_FL],
  ['u', EXT4_UNRM_FL], ['t', EXT4_NOTAIL_FL], ['T', EXT4_TOPDIR_FL], ['C', FS_NOCOW_FL],
  ['x', EXT4_DAX_FL], ['F', EXT4_CASEFOLD_FL],
]);

export function chattrFlagOf(letter: string): number {
  return CHATTR_LETTERS.get(letter) ?? 0;
}

const EXT4_DAX_MUT_EXCL = EXT4_VERITY_FL | EXT4_ENCRYPT_FL | EXT4_JOURNAL_DATA_FL | EXT4_INLINE_DATA_FL;

export interface FileattrCaller {
  readonly ownerOrCapable: boolean;
  readonly capLinuxImmutable: boolean;
  readonly capSysResource: boolean;
}

export function ext4FileattrSet(
  type: FileType, oldFlags: number, requested: number, caller: FileattrCaller,
): { readonly flags: number } | { readonly errno: 'EPERM' | 'EOPNOTSUPP' } {
  if (!caller.ownerOrCapable) return { errno: 'EPERM' };
  if (((requested ^ oldFlags) & (EXT4_APPEND_FL | EXT4_IMMUTABLE_FL)) !== 0 && !caller.capLinuxImmutable) return { errno: 'EPERM' };
  if ((requested & ~EXT4_FL_USER_VISIBLE) !== 0) return { errno: 'EOPNOTSUPP' };
  const flags = (requested & EXT4_FL_USER_MODIFIABLE) >>> 0;
  if (ext4MaskFlags(type, flags) !== flags) return { errno: 'EOPNOTSUPP' };
  if (isImmutableFlags(oldFlags) && isImmutableFlags(flags)
    && (oldFlags & ~EXT4_IMMUTABLE_FL) !== (flags & ~EXT4_IMMUTABLE_FL)) return { errno: 'EPERM' };
  if (((flags ^ oldFlags) & EXT4_JOURNAL_DATA_FL) !== 0 && !caller.capSysResource) return { errno: 'EPERM' };
  const daxOld = type === 'directory' ? oldFlags & ~EXT4_INLINE_DATA_FL : oldFlags;
  const daxNew = type === 'directory' ? flags & ~EXT4_INLINE_DATA_FL : flags;
  if ((daxNew & EXT4_DAX_FL) !== 0 && (daxOld & EXT4_DAX_MUT_EXCL) !== 0) return { errno: 'EOPNOTSUPP' };
  if ((daxNew & EXT4_DAX_MUT_EXCL) !== 0 && (daxOld & EXT4_DAX_FL) !== 0) return { errno: 'EOPNOTSUPP' };
  if (((flags ^ oldFlags) & EXT4_CASEFOLD_FL) !== 0) return { errno: 'EOPNOTSUPP' };
  return { flags: (flags | (oldFlags & ~EXT4_FL_USER_MODIFIABLE)) >>> 0 };
}
