type FeatureKind = 'compat' | 'incompat' | 'ro_compat';

export interface Ext4Feature {
  readonly name: string;
  readonly aliases?: readonly string[];
  readonly settable: boolean;
  readonly clearable: boolean;
}

const feature = (name: string, allowed: '' | 's' | 'c' | 'sc', ...aliases: readonly string[]): Ext4Feature => (
  { name, settable: allowed.includes('s'), clearable: allowed.includes('c'), aliases });

const FEATURES: Readonly<Record<FeatureKind, readonly Ext4Feature[]>> = {
  compat: [
    feature('dir_prealloc', ''), feature('imagic_inodes', ''), feature('has_journal', 'sc'), feature('ext_attr', ''), feature('resize_inode', 'c'), feature('dir_index', 'sc'),
    feature('lazy_bg', ''), feature('snapshot_bitmap', ''), feature('sparse_super2', ''), feature('fast_commit', 'sc'), feature('stable_inodes', 's'),
  ],
  incompat: [
    feature('compression', ''), feature('filetype', 'sc'), feature('needs_recovery', ''), feature('journal_dev', ''), feature('meta_bg', ''), feature('extent', 's', 'extents'),
    feature('64bit', 'sc'), feature('mmp', 'sc'), feature('flex_bg', 'sc'), feature('ea_inode', 's'), feature('dirdata', ''), feature('metadata_csum_seed', 'sc'), feature('large_dir', 's'),
    feature('inline_data', ''), feature('encrypt', 's'), feature('casefold', 's', 'fname_encoding'),
  ],
  ro_compat: [
    feature('sparse_super', 's'), feature('large_file', 'sc'), feature('huge_file', 'sc'), feature('uninit_bg', 'sc', 'uninit_groups'), feature('dir_nlink', 'sc'), feature('extra_isize', 'sc'),
    feature('quota', 'sc'), feature('bigalloc', ''), feature('metadata_csum', 'sc'), feature('replica', ''), feature('read-only', 'sc'), feature('project', 'sc'), feature('shared_blocks', ''),
    feature('verity', 's'),
  ],
};

const ALL = Object.values(FEATURES).flat();

export const JAMMY_FEATURES: readonly string[] = [
  'has_journal', 'ext_attr', 'resize_inode', 'dir_index', 'filetype', 'extent', '64bit', 'flex_bg', 'sparse_super', 'large_file', 'huge_file', 'dir_nlink', 'extra_isize', 'metadata_csum',
];

export const featuresInOrder = (chosen: ReadonlySet<string>): string[] => ALL.filter(({ name }) => chosen.has(name)).map(({ name }) => name);

export function editFeatures(text: string, current: readonly string[]): { readonly features: Set<string> } | { readonly refusal: string } {
  const features = new Set(current);
  for (const word of text.split(/[\s,]+/).filter((part) => part !== '')) {
    if (/^(none|clear)$/i.test(word)) {
      features.clear();
      continue;
    }
    const clears = /^[-^]/.test(word);
    const name = word.replace(/^[-^+]/, '').toLowerCase();
    const known = ALL.find((candidate) => candidate.name === name || candidate.aliases?.includes(name) === true);
    if (known === undefined) return { refusal: `Invalid filesystem option set: ${text}` };
    if (clears && !known.clearable) return { refusal: `Clearing filesystem feature '${known.name}' not supported.` };
    if (!clears && !known.settable) return { refusal: `Setting filesystem feature '${known.name}' not supported.` };
    if (clears) features.delete(known.name);
    else features.add(known.name);
  }
  return { features };
}

const JOURNAL_MODES = ['journal_data', 'journal_data_ordered', 'journal_data_writeback'];
const MOUNT_OPTIONS = ['debug', 'bsdgroups', 'user_xattr', 'acl', 'uid16', 'nobarrier', 'block_validity', 'discard', 'nodelalloc'];

export function editMountOptions(text: string, current: readonly string[]): string[] | null {
  let options = [...current];
  for (const word of text.split(/[\s,]+/).filter((part) => part !== '')) {
    if (/^(none|clear)$/i.test(word)) {
      options = [];
      continue;
    }
    const name = word.replace(/^[-^+]/, '').toLowerCase();
    if (!JOURNAL_MODES.includes(name) && !MOUNT_OPTIONS.includes(name)) return null;
    options = options.filter((option) => option !== name && !(JOURNAL_MODES.includes(name) && JOURNAL_MODES.includes(option)));
    if (!/^[-^]/.test(word)) options.push(name);
  }
  return [...JOURNAL_MODES, ...MOUNT_OPTIONS].filter((option) => options.includes(option));
}
