import { getoptDiagnostic, shortOptions, type LongOption } from '@/network/devices/linux/commands/Getopt';
import { RERR, RsyncExit } from './RsyncErrors';

export interface FilterArgument {
  readonly kind: 'filter' | 'include' | 'exclude' | 'include-from' | 'exclude-from';
  readonly text: string;
}

export type InfoFlag = 'backup' | 'copy' | 'del' | 'flist' | 'misc' | 'mount' | 'name' | 'progress' | 'remove' | 'skip' | 'stats' | 'symsafe';

export class RsyncSettings {
  verbose = 0;
  quiet = false;
  stats = false;
  humanReadable = 1;
  dryRun = false;
  recurse = false;
  directories = 0;
  links = false;
  copyLinks = false;
  copyUnsafeLinks = false;
  safeLinks = false;
  copyDirlinks = false;
  keepDirlinks = false;
  perms = false;
  executability = false;
  times = false;
  omitDirectoryTimes = false;
  owner = false;
  group = false;
  devices = false;
  specials = false;
  numericIds = false;
  relative: boolean | null = null;
  impliedDirectories = true;
  update = false;
  ignoreTimes = false;
  sizeOnly = false;
  ignoreExisting = false;
  existing = false;
  checksum = false;
  wholeFile: boolean | null = null;
  inplace = false;
  append = 0;
  delete = false;
  deleteTiming: 'before' | 'during' | 'delay' | 'after' | null = null;
  deleteExcluded = false;
  maxDelete: number | null = null;
  force = false;
  ignoreErrors = false;
  removeSourceFiles = false;
  missingArguments: 'fail' | 'ignore' | 'delete' = 'fail';
  backup = false;
  backupDirectory: string | null = null;
  suffix: string | null = null;
  compress = false;
  itemize = 0;
  outFormat: string | null = null;
  progress = false;
  listOnly = false;
  pruneEmptyDirectories = false;
  minimumSize: string | null = null;
  maximumSize: string | null = null;
  modifyWindow = 0;
  blockSize = 0;
  mkpath = false;
  chmod: string | null = null;
  chown: string | null = null;
  usermap: string | null = null;
  groupmap: string | null = null;
  rsh: string | null = null;
  rsyncPath: string | null = null;
  port: number | null = null;
  passwordFile: string | null = null;
  motd = true;
  filesFrom: string | null = null;
  nullSeparated = false;
  logFile: string | null = null;
  alternates: { readonly kind: AlternateKind; readonly directories: readonly string[] } | null = null;
  hardLinks = false;
  acls = false;
  attributes = 0;
  accessTimes = 0;
  oneFileSystem = 0;
  cvsExclude = false;
  mergeFilters = 0;
  server = false;
  sender = false;
  remoteOptions: string[] = [];
  readonly filters: FilterArgument[] = [];
  readonly info = new Map<InfoFlag, number>();
  arguments: string[] = [];

  infoLevel(flag: InfoFlag): number {
    const given = this.info.get(flag);
    if (given !== undefined) return given;
    if (flag === 'progress') return this.progress ? 1 : 0;
    if (flag === 'stats' && this.stats) return 2;
    if (flag === 'flist' && this.progress && !this.server) return 2;
    if (flag === 'name') return Math.max(this.verbose > 1 ? 2 : this.verbose, this.progress && this.itemize === 0 && this.outFormat === null && !this.server ? 1 : 0);
    if (['backup', 'mount', 'remove', 'skip'].includes(flag)) return this.verbose > 1 ? 1 : 0;
    return this.verbose > 0 ? (flag === 'misc' && this.verbose > 1 ? 2 : 1) : 0;
  }

  get transfersDirectories(): number {
    return this.recurse || this.directories > 0 || this.listOnly ? Math.max(1, this.directories) : 0;
  }

  get relativePaths(): boolean {
    return this.relative ?? this.filesFrom !== null;
  }

  get format(): string | null {
    if (this.outFormat !== null) return this.outFormat;
    if (this.itemize > 0) return '%i %n%L';
    return this.infoLevel('name') > 0 ? '%n%L' : null;
  }

  get formatItemizes(): number {
    if (this.outFormat !== null && formatHas(this.outFormat, 'I') && this.server) return 2;
    return this.format !== null && formatHas(this.format, 'i') ? Math.max(1, this.itemize) : 0;
  }

  get backupSuffix(): string {
    return this.suffix ?? (this.backupDirectory === null ? '~' : '');
  }
}

export function formatHas(format: string, letter: string): boolean {
  return new RegExp(`%'*-?\\d*'*${letter}`).test(format);
}

export type AlternateKind = 'compare' | 'copy' | 'link';

const MAXIMUM_ALTERNATES = 20;

type Action = (settings: RsyncSettings, value: string) => void;
type Fields = Partial<Record<keyof RsyncSettings, unknown>>;

const set = (fields: Fields): Action => (settings) => { Object.assign(settings, fields); };
const text = (field: keyof RsyncSettings): Action => (settings, value) => { Object.assign(settings, { [field]: value }); };
const ignored: Action = () => undefined;

const refusal = (message: string): RsyncExit => new RsyncExit(RERR.SYNTAX, 'main.c(1795)', [`rsync: ${message}`]);

const count = (field: keyof RsyncSettings, option: string): Action => (settings, value) => {
  if (!/^[+-]?\d+$/.test(value)) throw refusal(`--${option}=${value}: invalid numeric value`);
  Object.assign(settings, { [field]: Number(value) });
};

const alternate = (kind: AlternateKind): Action => (settings, value) => {
  const { alternates } = settings;
  if (alternates !== null && alternates.kind !== kind) throw refusal(`ERROR: the --${kind}-dest option conflicts with the --${alternates.kind}-dest option`);
  const directories = [...alternates?.directories ?? [], value];
  if (directories.length > MAXIMUM_ALTERNATES) throw refusal(`ERROR: at most ${MAXIMUM_ALTERNATES} --${kind}-dest args may be specified`);
  settings.alternates = { kind, directories };
};

const NO_ARGUMENT: Readonly<Record<string, Action>> = {
  verbose: (settings) => { settings.verbose++; },
  'no-verbose': set({ verbose: 0 }), 'no-v': set({ verbose: 0 }),
  quiet: set({ quiet: true }), motd: set({ motd: true }), 'no-motd': set({ motd: false }), stats: set({ stats: true }),
  'human-readable': (settings) => { settings.humanReadable++; }, 'no-human-readable': set({ humanReadable: 0 }), 'no-h': set({ humanReadable: 0 }),
  'dry-run': set({ dryRun: true }),
  archive: set({ recurse: true, links: true, perms: true, times: true, group: true, owner: true, devices: true, specials: true }),
  recursive: set({ recurse: true }), 'no-recursive': set({ recurse: false }), 'no-r': set({ recurse: false }),
  'inc-recursive': ignored, 'no-inc-recursive': ignored, 'i-r': ignored, 'no-i-r': ignored,
  dirs: set({ directories: 2 }), 'no-dirs': set({ directories: 0 }), 'no-d': set({ directories: 0 }), 'old-dirs': set({ directories: 2 }), 'old-d': set({ directories: 2 }),
  perms: set({ perms: true }), 'no-perms': set({ perms: false }), 'no-p': set({ perms: false }), executability: set({ executability: true }),
  times: set({ times: true }), 'no-times': set({ times: false }), 'no-t': set({ times: false }), 'open-noatime': ignored, 'no-open-noatime': ignored,
  'omit-dir-times': set({ omitDirectoryTimes: true }), 'no-omit-dir-times': set({ omitDirectoryTimes: false }), 'no-O': set({ omitDirectoryTimes: false }),
  'omit-link-times': ignored, 'no-omit-link-times': ignored, 'no-J': ignored, super: ignored, 'no-super': ignored,
  owner: set({ owner: true }), 'no-owner': set({ owner: false }), 'no-o': set({ owner: false }),
  group: set({ group: true }), 'no-group': set({ group: false }), 'no-g': set({ group: false }),
  D: set({ devices: true, specials: true }), 'no-D': set({ devices: false, specials: false }), devices: set({ devices: true }), 'no-devices': set({ devices: false }),
  specials: set({ specials: true }), 'no-specials': set({ specials: false }),
  links: set({ links: true }), 'no-links': set({ links: false }), 'no-l': set({ links: false }), 'copy-links': set({ copyLinks: true }),
  'copy-unsafe-links': set({ copyUnsafeLinks: true }), 'safe-links': set({ safeLinks: true }), 'copy-dirlinks': set({ copyDirlinks: true }), 'keep-dirlinks': set({ keepDirlinks: true }),
  relative: set({ relative: true }), 'no-relative': set({ relative: false }), 'no-R': set({ relative: false }),
  'implied-dirs': set({ impliedDirectories: true }), 'no-implied-dirs': set({ impliedDirectories: false }), 'i-d': set({ impliedDirectories: true }), 'no-i-d': set({ impliedDirectories: false }),
  'ignore-times': set({ ignoreTimes: true }), 'size-only': set({ sizeOnly: true }), update: set({ update: true }),
  existing: set({ existing: true }), 'ignore-non-existing': set({ existing: true }), 'ignore-existing': set({ ignoreExisting: true }),
  sparse: ignored, 'no-sparse': ignored, 'no-S': ignored, preallocate: ignored, inplace: set({ inplace: true }), 'no-inplace': set({ inplace: false }),
  append: (settings) => { settings.append++; }, 'append-verify': set({ append: 2 }), 'no-append': set({ append: 0 }),
  del: set({ delete: true, deleteTiming: 'during' }), delete: set({ delete: true }), 'delete-before': set({ delete: true, deleteTiming: 'before' }),
  'delete-during': set({ delete: true, deleteTiming: 'during' }), 'delete-delay': set({ delete: true, deleteTiming: 'delay' }),
  'delete-after': set({ delete: true, deleteTiming: 'after' }), 'delete-excluded': set({ delete: true, deleteExcluded: true }),
  'delete-missing-args': set({ missingArguments: 'delete' }),
  'ignore-missing-args': (settings) => { if (settings.missingArguments === 'fail') settings.missingArguments = 'ignore'; },
  'remove-source-files': set({ removeSourceFiles: true }), 'remove-sent-files': set({ removeSourceFiles: true }),
  force: set({ force: true }), 'no-force': set({ force: false }), 'ignore-errors': set({ ignoreErrors: true }), 'no-ignore-errors': set({ ignoreErrors: false }),
  F: (settings) => { settings.filters.push({ kind: 'filter', text: ++settings.mergeFilters === 1 ? ': /.rsync-filter' : '- .rsync-filter' }); },
  'cvs-exclude': set({ cvsExclude: true }), 'whole-file': set({ wholeFile: true }), 'no-whole-file': set({ wholeFile: false }), 'no-W': set({ wholeFile: false }),
  checksum: set({ checksum: true }), 'no-checksum': set({ checksum: false }), 'no-c': set({ checksum: false }),
  compress: set({ compress: true }), 'old-compress': set({ compress: true }), 'new-compress': set({ compress: true }), 'no-compress': set({ compress: false }), 'no-z': set({ compress: false }),
  P: set({ progress: true }), progress: set({ progress: true }), 'no-progress': set({ progress: false }), partial: ignored, 'no-partial': ignored,
  'delay-updates': ignored, 'no-delay-updates': ignored, 'prune-empty-dirs': set({ pruneEmptyDirectories: true }), 'no-prune-empty-dirs': set({ pruneEmptyDirectories: false }), 'no-m': set({ pruneEmptyDirectories: false }),
  'itemize-changes': (settings) => { settings.itemize++; }, 'no-itemize-changes': set({ itemize: 0 }), 'no-i': set({ itemize: 0 }), 'no-bwlimit': ignored,
  backup: set({ backup: true }), 'no-backup': set({ backup: false }), 'list-only': set({ listOnly: true }),
  from0: set({ nullSeparated: true }), 'no-from0': set({ nullSeparated: false }), 'protect-args': ignored, 'no-protect-args': ignored, 'no-s': ignored,
  'numeric-ids': set({ numericIds: true }), 'no-numeric-ids': set({ numericIds: false }), 'no-timeout': ignored, 'no-contimeout': ignored, 'no-iconv': ignored,
  ipv4: ignored, ipv6: ignored, '8-bit-output': ignored, 'no-8-bit-output': ignored, 'no-8': ignored, mkpath: set({ mkpath: true }), 'no-mkpath': set({ mkpath: false }),
  qsort: ignored, 'blocking-io': ignored, 'no-blocking-io': ignored, server: set({ server: true }), sender: set({ sender: true }),
  'msgs2stderr': ignored, 'no-msgs2stderr': ignored, 'no-acls': set({ acls: false }), 'no-A': set({ acls: false }), 'no-xattrs': set({ attributes: 0 }), 'no-X': set({ attributes: 0 }),
  'no-hard-links': set({ hardLinks: false }), 'no-H': set({ hardLinks: false }), 'hard-links': set({ hardLinks: true }), acls: set({ acls: true, perms: true }),
  xattrs: (settings) => { settings.attributes++; }, atimes: (settings) => { settings.accessTimes++; }, 'one-file-system': (settings) => { settings.oneFileSystem++; }, fuzzy: ignored,
  'no-one-file-system': set({ oneFileSystem: 0 }), 'no-x': set({ oneFileSystem: 0 }), 'no-fuzzy': ignored, 'no-y': ignored, 'no-atimes': set({ accessTimes: 0 }), 'no-U': set({ accessTimes: 0 }), 'no-crtimes': ignored, 'no-N': ignored,
  'no-write-devices': ignored, 'no-munge-links': ignored,
};

const INFO_FLAGS: readonly InfoFlag[] = ['backup', 'copy', 'del', 'flist', 'misc', 'mount', 'name', 'progress', 'remove', 'skip', 'stats', 'symsafe'];

const readInfo: Action = (settings, value) => {
  for (const word of value.split(',')) {
    const parsed = /^([a-z]+)(\d*)$/i.exec(word);
    const name = parsed?.[1].toLowerCase() ?? '';
    const level = parsed === null || parsed[2] === '' ? 1 : Number(parsed[2]);
    const named = name === 'all' || name === 'none' ? INFO_FLAGS : INFO_FLAGS.filter((flag) => name !== '' && flag.startsWith(name));
    if (named.length === 0) throw refusal(`Unknown --info item: "${word}"`);
    for (const flag of named) settings.info.set(flag, name === 'none' ? 0 : level);
  }
};

const addFilter = (kind: FilterArgument['kind']): Action => (settings, value) => { settings.filters.push({ kind, text: value }); };

const size = (field: 'minimumSize' | 'maximumSize', option: string): Action => (settings, value) => {
  if (parseSize(value) === null) throw refusal(`--${option} value is invalid: ${value}`);
  settings[field] = value;
};

const WITH_ARGUMENT: Readonly<Record<string, Action>> = {
  info: readInfo, debug: ignored, stderr: ignored, 'modify-window': count('modifyWindow', 'modify-window'), chmod: text('chmod'),
  'max-size': size('maximumSize', 'max-size'), 'min-size': size('minimumSize', 'min-size'), 'max-alloc': ignored, 'max-delete': count('maxDelete', 'max-delete'),
  filter: addFilter('filter'), exclude: addFilter('exclude'), include: addFilter('include'), 'exclude-from': addFilter('exclude-from'), 'include-from': addFilter('include-from'),
  'checksum-choice': ignored, cc: ignored, 'block-size': (settings, value) => {
    const bytes = parseSize(value);
    if (bytes === null || bytes < 0) throw refusal(`--block-size value is invalid: ${value}`);
    settings.blockSize = bytes;
  },
  'link-dest': alternate('link'), 'copy-dest': alternate('copy'), 'compare-dest': alternate('compare'), 'stop-after': ignored, 'time-limit': ignored, 'stop-at': ignored,
  'compress-choice': set({ compress: true }), zc: set({ compress: true }), 'skip-compress': ignored, 'compress-level': ignored, zl: ignored,
  'partial-dir': ignored, 'log-file': text('logFile'), 'log-file-format': ignored, 'out-format': text('outFormat'), 'log-format': text('outFormat'), bwlimit: ignored,
  'backup-dir': (settings, value) => { settings.backup = true; settings.backupDirectory = value; }, suffix: text('suffix'), 'files-from': text('filesFrom'),
  usermap: text('usermap'), groupmap: text('groupmap'), chown: text('chown'), timeout: ignored, contimeout: ignored, rsh: text('rsh'), 'rsync-path': text('rsyncPath'),
  'temp-dir': ignored, address: ignored, port: count('port', 'port'), sockopts: ignored, 'password-file': text('passwordFile'), outbuf: ignored,
  'remote-option': (settings, value) => { settings.remoteOptions.push(value); }, protocol: ignored, 'checksum-seed': ignored,
};

const UNSUPPORTED: Readonly<Record<string, 'flag' | 'valued'>> = {
  crtimes: 'flag', 'write-devices': 'flag', 'fake-super': 'flag', 'munge-links': 'flag', 'read-batch': 'valued', 'write-batch': 'valued', 'only-write-batch': 'valued',
  iconv: 'valued', 'copy-as': 'valued', 'early-input': 'valued',
};

const LETTERS: Readonly<Record<string, string>> = {
  v: 'verbose', q: 'quiet', h: 'human-readable', n: 'dry-run', a: 'archive', r: 'recursive', d: 'dirs', p: 'perms', E: 'executability', A: 'acls', X: 'xattrs', t: 'times', U: 'atimes',
  N: 'crtimes', O: 'omit-dir-times', J: 'omit-link-times', '@': 'modify-window', o: 'owner', g: 'group', D: 'D', l: 'links', L: 'copy-links', k: 'copy-dirlinks', K: 'keep-dirlinks',
  H: 'hard-links', R: 'relative', I: 'ignore-times', x: 'one-file-system', u: 'update', S: 'sparse', F: 'F', f: 'filter', C: 'cvs-exclude', W: 'whole-file', c: 'checksum', B: 'block-size',
  y: 'fuzzy', z: 'compress', P: 'P', m: 'prune-empty-dirs', i: 'itemize-changes', b: 'backup', '0': 'from0', s: 'protect-args', e: 'rsh', T: 'temp-dir', '4': 'ipv4', '6': 'ipv6',
  '8': '8-bit-output', M: 'remote-option',
};

const takesValue = (name: string): boolean => name in WITH_ARGUMENT || UNSUPPORTED[name] === 'valued';

const LONG_OPTIONS: readonly LongOption[] = [...new Set([...Object.keys(NO_ARGUMENT), ...Object.keys(WITH_ARGUMENT), ...Object.keys(UNSUPPORTED)])]
  .filter((name) => name.length > 1).map((name) => ({ name, letter: '', takesArgument: takesValue(name) }));

const OPTION_STRING = Object.entries(LETTERS).map(([letter, name]) => (takesValue(name) ? `${letter}:` : letter)).join('');

export function parseSize(value: string): number | null {
  const parsed = /^(\d+(?:\.\d*)?)([bkmgtp])?(b|ib)?([+-]1)?$/i.exec(value);
  if (parsed === null) return null;
  const base = parsed[3]?.toLowerCase() === 'b' ? 1000 : 1024;
  const power = 'bkmgtp'.indexOf((parsed[2] ?? 'b').toLowerCase());
  return Math.floor(Number(parsed[1]) * base ** power) + Number(parsed[4] ?? 0);
}

export function parseRsyncArguments(args: readonly string[]): RsyncSettings {
  const settings = new RsyncSettings();
  for (const item of shortOptions(args, OPTION_STRING, LONG_OPTIONS)) {
    if (item.kind === 'operand') { settings.arguments.push(item.value); continue; }
    if (item.kind !== 'option') {
      const remote = settings.server ? 'on remote machine: ' : '';
      if (item.kind === 'unrecognized') throw refusal(`${remote}${item.token}: unknown option`);
      if (item.kind === 'invalid') throw refusal(`${remote}-${item.letter}: unknown option`);
      if (item.kind === 'missing-argument') throw refusal(`${remote}${item.long === undefined ? `-${item.letter}` : `--${item.long}`}: missing argument`);
      throw refusal(getoptDiagnostic('rsync', item).replace(/^rsync: /, ''));
    }
    const name = item.long ?? LETTERS[item.letter];
    if (name in UNSUPPORTED) {
      const letter = Object.keys(LETTERS).find((short) => LETTERS[short] === name);
      throw refusal(`${settings.server ? 'The server' : 'This rsync'} does not support --${name}${letter === undefined ? '' : ` (-${letter})`}`);
    }
    const action = NO_ARGUMENT[name] ?? WITH_ARGUMENT[name];
    action(settings, item.argument ?? '');
  }
  validate(settings);
  return settings;
}

function validate(settings: RsyncSettings): void {
  if (settings.delete && settings.transfersDirectories === 0) throw refusal('--delete does not work without --recursive (-r) or --dirs (-d).');
  if (settings.append > 0 && settings.wholeFile === true) throw refusal('--append cannot be used with --whole-file');
  if (settings.backupSuffix.includes('/')) throw refusal(`--suffix cannot contain slashes: ${settings.backupSuffix}`);
  if (settings.backupSuffix === '' && settings.backupDirectory === null) throw refusal('--suffix cannot be empty without a --backup-dir');
  if (settings.chown !== null && (settings.usermap !== null || settings.groupmap !== null)) throw refusal('--chown conflicts with prior --usermap.');
}

export function serverArguments(settings: RsyncSettings, sender: boolean): string[] {
  const letters = [
    'v'.repeat(settings.verbose), settings.backup ? 'b' : '', settings.update ? 'u' : '', settings.dryRun ? 'n' : '', settings.links ? 'l' : '',
    settings.directories >= 2 || (!settings.recurse && settings.transfersDirectories > 0 && (settings.listOnly || (settings.delete && sender))) ? 'd' : '',
    ...(sender ? [settings.keepDirlinks ? 'K' : '', settings.pruneEmptyDirectories ? 'm' : '', settings.omitDirectoryTimes ? 'O' : ''] : [settings.copyLinks ? 'L' : '', settings.copyDirlinks ? 'k' : '']),
    settings.wholeFile === true ? 'W' : '', settings.hardLinks ? 'H' : '', settings.owner ? 'o' : '', settings.group ? 'g' : '', settings.devices ? 'D' : '', settings.times ? 't' : '', 'U'.repeat(settings.accessTimes),
    settings.perms ? 'p' : settings.executability && sender ? 'E' : '', settings.acls ? 'A' : '', 'X'.repeat(settings.attributes), settings.recurse ? 'r' : '', settings.checksum ? 'c' : '', settings.cvsExclude ? 'C' : '',
    settings.ignoreTimes ? 'I' : '', settings.relativePaths ? 'R' : '', 'x'.repeat(settings.oneFileSystem), settings.compress ? 'z' : '', 'e.iLsfxCIvu',
  ].join('');
  const valued = (option: string, value: string | null): string[] => (value === null ? [] : [option, value]);
  const deletion = settings.deleteTiming === null ? (settings.delete && !settings.deleteExcluded ? ['--delete'] : []) : [`--delete-${settings.deleteTiming}`];
  return [
    '--server', ...(sender ? [] : ['--sender']), `-${letters}`, ...(settings.listOnly ? ['--list-only'] : []),
    ...(settings.devices && !settings.specials ? ['--no-specials'] : !settings.devices && settings.specials ? ['--specials'] : []),
    ...(settings.format !== null && sender ? [settings.formatItemizes > 1 ? '--log-format=%i%I' : settings.formatItemizes > 0 ? '--log-format=%i' : settings.verbose > 0 ? '' : '--log-format=X'].filter(Boolean) : []),
    ...(settings.blockSize > 0 ? [`-B${settings.blockSize}`] : []), ...valued('--backup-dir', settings.backupDirectory),
    ...(settings.suffix === null ? [] : [`--suffix=${settings.suffix}`]),
    ...(sender ? [
      ...(settings.maxDelete === null ? [] : [`--max-delete=${settings.maxDelete}`]), ...valued('--min-size', settings.minimumSize), ...valued('--max-size', settings.maximumSize),
      ...deletion, ...(settings.deleteExcluded ? ['--delete-excluded'] : []), ...(settings.force ? ['--force'] : []), ...(settings.sizeOnly ? ['--size-only'] : []),
      ...(settings.stats ? ['--stats'] : []), ...(settings.modifyWindow === 0 ? [] : [`--modify-window=${settings.modifyWindow}`]),
      ...(settings.ignoreExisting ? ['--ignore-existing'] : []), ...(settings.existing ? ['--existing'] : []), 
      ...(settings.alternates?.directories ?? []).flatMap((directory) => [`--${settings.alternates?.kind ?? 'link'}-dest`, directory]),
      ...(settings.usermap === null ? [] : [`--usermap=${settings.usermap}`]), ...(settings.groupmap === null ? [] : [`--groupmap=${settings.groupmap}`]),
      ...(settings.chown === null ? [] : [`--chown=${settings.chown}`]), ...(settings.mkpath ? ['--mkpath'] : []),
    ] : settings.missingArguments === 'ignore' ? ['--ignore-missing-args'] : []),
    ...(settings.missingArguments === 'delete' ? ['--delete-missing-args'] : []), ...(settings.ignoreErrors ? ['--ignore-errors'] : []),
    ...(settings.copyUnsafeLinks ? ['--copy-unsafe-links'] : []), ...(settings.safeLinks ? ['--safe-links'] : []), ...(settings.numericIds ? ['--numeric-ids'] : []),
    ...(settings.append > 0 ? Array.from({ length: settings.append }, () => '--append') : settings.inplace ? ['--inplace'] : []),
    ...(settings.relativePaths && !settings.impliedDirectories ? ['--no-implied-dirs'] : []), ...(settings.removeSourceFiles ? ['--remove-source-files'] : []),
    ...settings.remoteOptions,
  ];
}
