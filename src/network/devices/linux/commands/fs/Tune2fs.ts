import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import { parseDateSpec } from '../../system/SystemInfo';
import { ToolExit, type Dialogue } from '../../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { editFeatures, editMountOptions } from '../../ext4/Ext4Features';
import {
  BLOCK, DEFAULT_MMP_INTERVAL, freeBlocksOf, geometryOf, INODE_SIZE, LONGEST_LABEL, NULL_UUID, superblockLines,
  type ErrorsBehavior, type QuotaType, type SuperblockFacts, type TunableSettings,
} from '../../ext4/Superblock';
import { mountRefusal } from '../../ext4/Ext4Volumes';
import { finishUndoFile, startUndoFile } from '../../ext4/UndoFile';
import { cUnsigned } from '../../ext4/CNumber';
import { dialogueCommand } from './DialogueCommand';
import { E2FSPROGS_RELEASE, namesOf, NO_SUPERBLOCK, openVolume, type OpenedVolume } from './Ext4Devices';

const USAGE = [
  'Usage: tune2fs [-c max_mounts_count] [-e errors_behavior] [-f] [-g group]', '\t[-i interval[d|m|w]] [-j] [-J journal_options] [-l]',
  '\t[-m reserved_blocks_percent] [-o [^]mount_options[,...]]', '\t[-r reserved_blocks_count] [-u user] [-C mount_count]',
  '\t[-L volume_label] [-M last_mounted_dir]', '\t[-O [^]feature[,...]] [-Q quota_options]', '\t[-E extended-option[,...]] [-T last_check_time] [-U UUID]',
  '\t[-I new_inode_size] [-z undo_file] device', '',
].join('\n');

const BAD_EXTENDED_OPTIONS = [
  '', 'Bad options specified.', '', 'Extended options are separated by commas, and may take an argument which', "\tis set off by an equals ('=') sign.", '',
  'Valid extended options are:', '\tclear_mmp', '\thash_alg=<hash algorithm>', '\tmount_opts=<extended default mount options>', '\tmmp_update_interval=<mmp update interval in seconds>',
  '\tstride=<RAID per-disk chunk size in blocks>', '\tstripe_width=<RAID stride*data disks in blocks>', '\tforce_fsck', '\ttest_fs', '\t^test_fs', '\tencoding=<encoding>',
  '\tencoding_flags=<flags>', '',
].join('\n');

const BAD_JOURNAL_OPTIONS = [
  '', 'Bad journal options specified.', '', 'Journal options are separated by commas, and may take an argument which', "\tis set off by an equals ('=') sign.", '',
  'Valid journal options are:', '\tsize=<journal size in megabytes>', '\tdevice=<journal device>', '\tlocation=<journal location>', '',
  'The journal size must be between 1024 and 10240000 filesystem blocks.', '', '',
].join('\n');

const BAD_QUOTA_OPTIONS = [
  '', 'Bad quota options specified.', '', 'Following valid quota options are available (pass by separating with comma):', '\t[^]usr[quota]', '\t[^]grp[quota]', '\t[^]prj[quota]', '', '', '',
].join('\n');

const FRESH_CHECK_NEEDED = '\nThis operation requires a freshly checked filesystem.\n\n';
const PLEASE_CHECK = 'Please run e2fsck -f on the filesystem.\n';
const MOST_MOUNTS = 16000;
const RANDOM_MOUNTS = 20;
const LONGEST_MMP_INTERVAL = 300;
const LONGEST_EXTENDED_MOUNT_OPTIONS = 64;
const LARGEST_INTERVAL = 2 ** 32;
const SMALLEST_JOURNAL = 1024;
const LARGEST_JOURNAL = 10_240_000;
const ERRORS: Readonly<Record<string, ErrorsBehavior>> = { continue: 1, 'remount-ro': 2, panic: 3 };
const INTERVAL_UNITS: Readonly<Record<string, number>> = { s: 1, '': 86400, d: 86400, w: 7 * 86400, m: 30 * 86400 };
const HASHES = ['legacy', 'half_md4', 'tea'];
const ENCODINGS = ['utf8-12.1', 'utf8'];
const QUOTAS: readonly QuotaType[] = ['usr', 'grp', 'prj'];
const NEEDS_CHECK_AFTERWARDS: readonly (readonly [feature: string, when: 'on' | 'off' | 'both'])[] = [
  ['sparse_super', 'both'], ['huge_file', 'off'], ['filetype', 'both'], ['resize_inode', 'both'], ['large_file', 'off'],
];

type Setting = (settings: TunableSettings, facts: SuperblockFacts) => string;

class Request {
  readonly simple = new Map<string, Setting>();
  forced = 0;
  lists = false;
  label: string | null = null;
  reserved: number | null = null;
  interval = 0;
  lastMountedOn: string | null = null;
  sparse: number | null = null;
  mountOptions: string | null = null;
  features: string | null = null;
  extended: string | null = null;
  uuid: string | null = null;
  inodeSize: number | null = null;
  undoFile: string | null = null;
  journalDevice: string | null = null;
  journalMegabytes: number | null = null;
  addsJournal = false;
  readonly quotas = new Map<QuotaType, boolean>();
  asksQuotas = false;
}

const ORDER = ['c', 'C', 'e', 'g', 'i', 'm', 'r', 's', 'T', 'u'];

export class Tune2fs {
  readonly out: ToolOutput = outputOf();
  private readonly request = new Request();
  private settings!: TunableSettings;
  private volume!: OpenedVolume;
  private wantsCheck = false;
  private sixtyFourBit: 'on' | 'off' | null = null;
  private uuid: string | null = null;

  constructor(private readonly ctx: LinuxCommandContext, private readonly args: readonly string[]) {}

  private say(text: string): void { emit(this.out, 'stdout', text); }

  private complain(text: string): void { emit(this.out, 'stderr', text); }

  private fail(text: string): never {
    this.complain(text);
    throw new ToolExit(1);
  }

  private refuseArgument(message: string): never { return this.fail(`tune2fs: ${message}\n${USAGE}`); }

  *run(): Dialogue<void> {
    this.say(`tune2fs ${E2FSPROGS_RELEASE}\n`);
    const device = this.parse();
    this.open(device);
    const { request, settings, volume: { facts } } = this;
    if (request.inodeSize !== null) yield* this.acceptInodeSize(request.inodeSize);
    if (request.undoFile !== null) this.startUndo(request.undoFile, device);
    this.applySimple();
    if (request.label !== null && request.label.length > LONGEST_LABEL) this.complain('Warning: label too long, truncating.\n');
    if (request.lastMountedOn !== null) settings.lastMountedOn = request.lastMountedOn.slice(0, 64);
    if (request.mountOptions !== null) {
      const edited = editMountOptions(request.mountOptions, settings.mountOptions);
      if (edited === null) this.fail(`Invalid mount option set: ${request.mountOptions}\n`);
      else settings.mountOptions = edited;
    }
    if (request.features !== null) yield* this.updateFeatures(request.features);
    const afterList = request.extended === null ? [] : this.updateExtended(request.extended);
    if (afterList === null) return;
    if (request.addsJournal) this.addJournal();
    if (request.asksQuotas) this.updateQuotas();
    if (request.uuid !== null) yield* this.updateUuid(request.uuid);
    if (request.inodeSize !== null) this.refuseInodeSize();
    if (request.lists) this.say(`${superblockLines({ ...facts, label: this.newLabel(), uuid: this.uuid ?? facts.uuid, lastMountedOn: settings.lastMountedOn ?? facts.lastMountedOn, settings }, namesOf(this.ctx)).join('\n')}\n`);
    for (const [message, change] of afterList) {
      change();
      this.say(message);
    }
    if (this.sixtyFourBit !== null) this.pointToResize(this.sixtyFourBit, device);
    this.write();
  }

  private newLabel(): string { return this.request.label?.slice(0, LONGEST_LABEL) ?? this.volume.partition.label; }

  private write(): void {
    const { partition, facts } = this.volume;
    Object.assign(facts.settings, this.settings);
    partition.label = this.newLabel();
    if (this.uuid !== null) partition.uuid = this.uuid;
    this.ctx.executor.blockDeviceWritten();
    if (this.request.undoFile !== null) finishUndoFile(this.ctx.executor.vfs, this.undoPath(this.request.undoFile), partition, facts.settings);
  }

  private parse(): string {
    const { request } = this;
    const operands: string[] = [];
    let writes = false;
    for (const item of shortOptions([...this.args], 'c:e:fg:i:jlm:o:r:s:u:C:E:I:J:L:M:O:T:U:z:Q:', [])) {
      if (item.kind === 'operand') { operands.push(item.value); continue; }
      if (item.kind !== 'option') this.fail(`${getoptDiagnostic('tune2fs', item)}\n${USAGE}`);
      else {
        this.take(item.letter, item.argument ?? '');
        if (!'lfz'.includes(item.letter)) writes = true;
      }
    }
    if (operands.length !== 1 || (!writes && !request.lists)) this.fail(USAGE);
    const device = operands[0];
    if (/^(LABEL|UUID)=/.test(device) && 'refusal' in openVolume(this.ctx, device)) this.fail(`tune2fs: Unable to resolve '${device}'\n`);
    return device;
  }

  private take(letter: string, value: string): void {
    const { request } = this;
    const { userMgr } = this.ctx.executor;
    const count = cUnsigned(value);
    switch (letter) {
      case 'l': request.lists = true; return;
      case 'f': request.forced += 1; return;
      case 'c': {
        const mounts = value === 'random' ? RANDOM_MOUNTS + Math.floor(Math.random() * RANDOM_MOUNTS) : value.startsWith('-') ? -(cUnsigned(value.slice(1)) ?? Infinity) : count;
        if (mounts === null || Math.abs(mounts) > MOST_MOUNTS) return this.refuseArgument(`bad mounts count - ${value}`);
        request.simple.set('c', (settings) => `Setting maximal mount count to ${settings.maximumMountCount = mounts === 0 ? -1 : mounts}\n`);
        return;
      }
      case 'C':
        if (count === null || count > MOST_MOUNTS) return this.refuseArgument(`bad mounts count - ${value}`);
        request.simple.set('C', (settings) => `Setting current mount count to ${settings.mountCount = count}\n`);
        return;
      case 'e': {
        const behavior = ERRORS[value];
        if (behavior === undefined) return this.refuseArgument(`bad error behavior - ${value}`);
        request.simple.set('e', (settings) => `Setting error behavior to ${settings.errors = behavior}\n`);
        return;
      }
      case 'g': {
        const gid = count ?? userMgr.getGroup(value)?.gid;
        if (gid === undefined) return this.refuseArgument(`bad gid/group name - ${value}`);
        request.simple.set('g', (settings) => `Setting reserved blocks gid to ${settings.reservedGid = gid}\n`);
        return;
      }
      case 'u': {
        const uid = count ?? userMgr.getUser(value)?.uid;
        if (uid === undefined) return this.refuseArgument(`bad uid/user name - ${value}`);
        request.simple.set('u', (settings) => `Setting reserved blocks uid to ${settings.reservedUid = uid}\n`);
        return;
      }
      case 'i': {
        const match = /^(\d+)([sdwm]?)$/i.exec(value);
        if (match === null) return this.refuseArgument(`bad interval - ${value}`);
        const seconds = Number(match[1]) * INTERVAL_UNITS[match[2].toLowerCase()];
        request.simple.set('i', (settings) => {
          if (seconds >= LARGEST_INTERVAL) this.fail(`tune2fs: interval between checks is too big (${seconds})\n`);
          return `Setting interval between checks to ${settings.intervalSeconds = seconds} seconds\n`;
        });
        return;
      }
      case 'm': {
        const ratio = /^\d+(\.\d*)?$|^\.\d+$/.test(value) ? Number(value) : null;
        if (ratio === null || ratio > 50) return this.refuseArgument(`bad reserved block ratio - ${value}`);
        request.simple.set('m', (settings, facts) => (
          `Setting reserved blocks percentage to ${ratio}% (${settings.reservedBlocks = Math.floor((geometryOf(facts.sizeBytes).blocks * ratio) / 100)} blocks)\n`));
        return;
      }
      case 'r':
        if (count === null) return this.refuseArgument(`bad reserved blocks count - ${value}`);
        request.simple.set('r', (settings, facts) => {
          if (count > geometryOf(facts.sizeBytes).blocks / 2) this.fail(`tune2fs: reserved blocks count is too big (${count})\n`);
          return `Setting reserved blocks count to ${settings.reservedBlocks = count}\n`;
        });
        return;
      case 's': {
        const sparse = Number.parseInt(value, 10) || 0;
        request.simple.set('s', (settings) => this.setSparse(sparse, settings));
        return;
      }
      case 'T': return this.takeCheckTime(value);
      case 'L': request.label = value; return;
      case 'M': request.lastMountedOn = value; return;
      case 'o':
        if (request.mountOptions !== null) return this.refuseArgument('-o may only be specified once');
        request.mountOptions = value;
        return;
      case 'O':
        if (request.features !== null) return this.refuseArgument('-O may only be specified once');
        request.features = value;
        return;
      case 'E': request.extended = value; return;
      case 'U': request.uuid = value; return;
      case 'z': request.undoFile = value; return;
      case 'I':
        if (count === null) return this.refuseArgument(`bad inode size - ${value}`);
        if ((count & (count - 1)) !== 0) return this.refuseArgument(`Inode size must be a power of two- ${value}`);
        request.inodeSize = count;
        return;
      case 'j': request.addsJournal = true; return;
      case 'J': return this.takeJournalOptions(value);
      default: this.takeQuotas(value);
    }
  }

  private takeCheckTime(value: string): void {
    const { serviceMgr } = this.ctx.executor;
    const stamp = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?$/.exec(value);
    const nowMs = serviceMgr.nowUsec() / 1000;
    const at = value === 'now' ? nowMs
      : stamp === null ? null : parseDateSpec(`${stamp[1]}-${stamp[2]}-${stamp[3]} ${stamp[4] ?? '00'}:${stamp[5] ?? '00'}:${stamp[6] ?? '00'}`, nowMs, serviceMgr.zone())?.getTime() ?? null;
    if (at === null) return this.refuseArgument(`Couldn't parse date/time specifier: ${value}`);
    this.request.simple.set('T', (settings) => {
      settings.lastCheckedMs = at;
      return `Setting time filesystem last checked to ${namesOf(this.ctx).ctime(at)}\n\n`;
    });
  }

  private takeJournalOptions(value: string): void {
    const { request } = this;
    let wrong = false;
    for (const [name, argument] of value.split(',').filter((part) => part !== '').map((part) => part.split(/=(.*)/s))) {
      const number = argument === undefined ? null : cUnsigned(argument);
      if (name === 'v1_superblock' || (name === 'location' && argument !== undefined)) continue;
      if (name === 'size' && number !== null) request.journalMegabytes = number;
      else if (name === 'device' && argument !== undefined && !/^(LABEL|UUID)=/.test(argument)) request.journalDevice = argument;
      else if (name !== 'fast_commit_size' || number === null) {
        if (name === 'device' && argument !== undefined) this.complain(`\nCould not find journal device matching ${argument}\n`);
        wrong = true;
      }
    }
    if (wrong) this.fail(BAD_JOURNAL_OPTIONS);
    request.addsJournal ||= request.journalDevice !== null || (request.journalMegabytes ?? 0) > 0;
  }

  private takeQuotas(value: string): void {
    this.request.asksQuotas = true;
    for (const word of value.split(',').filter((part) => part !== '')) {
      const type = QUOTAS.find((name) => word.replace(/^\^/, '').startsWith(name));
      if (type === undefined) this.fail(BAD_QUOTA_OPTIONS);
      else this.request.quotas.set(type, !word.startsWith('^'));
    }
  }

  private open(device: string): void {
    const opened = openVolume(this.ctx, device);
    if ('refusal' in opened) {
      this.complain(`tune2fs: ${opened.refusal} while trying to open ${device}\n`);
      this.fail(NO_SUPERBLOCK);
    } else {
      this.volume = opened;
      this.settings = { ...opened.facts.settings };
    }
  }

  private undoPath(path: string): string { return this.ctx.executor.vfs.normalizePath(path, this.ctx.executor.getCwd()); }

  private startUndo(path: string, device: string): void {
    const { vfs, userMgr } = this.ctx.executor;
    const refusal = startUndoFile(vfs, this.undoPath(path), this.volume.partition, this.volume.facts.settings, { uid: userMgr.currentUid, gid: userMgr.currentGid });
    if (refusal !== null) this.fail(`tune2fs: ${refusal} while trying to setup undo file\n\n`);
    this.say(`Overwriting existing filesystem; this can be undone using the command:\n    e2undo ${path} ${device}\n\n`);
  }

  private applySimple(): void {
    for (const letter of ORDER) {
      const setting = this.request.simple.get(letter);
      if (setting !== undefined) this.say(setting(this.settings, this.volume.facts));
    }
  }

  private setSparse(wanted: number, settings: TunableSettings): string {
    if (wanted === 0) return this.fail('\nClearing the sparse superblock flag not supported.\n');
    if (wanted !== 1) return '';
    if (settings.features.includes('sparse_super')) {
      this.complain('\nThe filesystem already has sparse superblocks.\n');
      return '';
    }
    settings.features = [...settings.features, 'sparse_super'];
    settings.needsCheck = true;
    return `\nSparse superblock flag set.  ${PLEASE_CHECK}`;
  }

  private *freshlyChecked(prompt: string): Dialogue<void> {
    const { settings, volume: { facts } } = this;
    if (settings.needsCheck || settings.hasErrors || settings.lastCheckedMs < facts.mountedMs) {
      this.say(`${FRESH_CHECK_NEEDED}${PLEASE_CHECK}\n`);
      throw new ToolExit(1);
    }
    if (!this.ctx.executor.interactiveTerminal || this.ctx.outputPiped === true) return;
    this.say(`${prompt}\n`);
    const typed = yield { kind: 'line', prompt: 'Proceed anyway (or wait 5 seconds to proceed) ? (y,N) ', initial: '' };
    if (/^y/i.test(typed)) return;
    this.say('\n');
    throw new ToolExit(1);
  }

  private *acceptInodeSize(size: number): Dialogue<void> {
    if (size === INODE_SIZE) this.fail(`The inode size is already ${size}\n`);
    if (size < INODE_SIZE) this.fail('Shrinking inode size is not supported\n');
    if (size > BLOCK) this.fail(`Invalid inode size ${size} (max ${BLOCK})\n`);
    yield* this.freshlyChecked('Resizing inodes could take some time.');
  }

  private refuseInodeSize(): void {
    this.fail(this.volume.facts.isMounted ? 'The inode size may only be changed when the filesystem is unmounted.\n'
      : 'Changing the inode size not supported for filesystems with the flex_bg\nfeature enabled.\n');
  }

  private requestCheck(): void {
    if (this.wantsCheck) return;
    this.wantsCheck = true;
    this.settings.needsCheck = true;
    this.say(`\n${PLEASE_CHECK}\n`);
  }

  private confirmChecksumSeedSupport(): void {
    if (!this.ctx.executor.vfs.exists('/sys/fs/ext4/features/metadata_csum_seed')) {
      this.complain('WARNING: Could not confirm kernel support for metadata_csum_seed.\n  This requires Linux >= v4.4.\n');
    }
  }

  private *updateFeatures(text: string): Dialogue<void> {
    const { settings, request, volume: { facts } } = this;
    const before = new Set(settings.features);
    const edited = editFeatures(text, settings.features);
    if ('refusal' in edited) return this.fail(`${edited.refusal}\n`);
    const { features } = edited;
    const on = (name: string): boolean => !before.has(name) && features.has(name);
    const off = (name: string): boolean => before.has(name) && !features.has(name);
    const whileMounted = (refused: string): void => { if (facts.isMounted) this.fail(refused); };
    if (off('has_journal')) {
      whileMounted('The has_journal feature may only be cleared when the filesystem is\nunmounted or mounted read-only.\n');
      settings.journalBlocks = null;
    }
    if (on('mmp')) {
      whileMounted("The multiple mount protection feature can't\nbe set if the filesystem is mounted or\nread-only.\n");
      settings.mmpInterval = DEFAULT_MMP_INTERVAL;
      this.say(`Multiple mount protection has been enabled with update interval ${DEFAULT_MMP_INTERVAL}s.\n`);
    }
    if (off('mmp')) settings.mmpInterval = 0;
    if (on('has_journal')) {
      features.delete('has_journal');
      request.addsJournal = true;
    }
    if (off('dir_index') && before.has('metadata_csum')) {
      yield* this.freshlyChecked('Disabling directory index on filesystem with checksums could take some time.');
      whileMounted('Cannot disable dir_index on a mounted filesystem!\n');
    }
    if (off('flex_bg')) this.fail('Clearing the flex_bg flag would cause the the filesystem to be\ninconsistent.\n');
    if (off('huge_file')) whileMounted('The huge_file feature may only be cleared when the filesystem is\nunmounted or mounted read-only.\n');
    if (on('metadata_csum')) {
      yield* this.freshlyChecked('Enabling checksums could take some time.');
      whileMounted('Cannot enable metadata_csum on a mounted filesystem!\n');
      if (!features.has('extent')) {
        this.say('Extents are not enabled.  The file extent tree can be checksummed, whereas block maps cannot.  Not enabling extents reduces the coverage of metadata checksumming.  Re-run with -O extent to rectify.\n');
      }
      if (!features.has('64bit')) {
        this.say('64-bit filesystem support is not enabled.  The larger fields afforded by this feature enable full-strength checksumming.  Run resize2fs -b to rectify.\n');
      }
      features.delete('uninit_bg');
      before.delete('uninit_bg');
    }
    if (off('metadata_csum')) {
      yield* this.freshlyChecked('Disabling checksums could take some time.');
      whileMounted('Cannot disable metadata_csum on a mounted filesystem!\n');
      if (!/[\^-]uninit_(bg|groups)/.test(text)) features.add('uninit_bg');
      before.add('uninit_bg');
      settings.checksumSeed = null;
      features.delete('metadata_csum_seed');
      before.delete('metadata_csum_seed');
    }
    if (on('uninit_bg')) {
      whileMounted('Cannot enable uninit_bg on a mounted filesystem!\n');
      if (features.has('metadata_csum')) features.delete('uninit_bg');
    }
    if (off('uninit_bg') && !features.has('metadata_csum')) whileMounted('Cannot disable uninit_bg on a mounted filesystem!\n');
    if (on('64bit')) {
      whileMounted('Cannot enable 64-bit mode while mounted!\n');
      features.delete('64bit');
      this.sixtyFourBit = 'on';
    }
    if (off('64bit')) {
      whileMounted('Cannot disable 64-bit mode while mounted!\n');
      features.add('64bit');
      this.sixtyFourBit = 'off';
    }
    this.quotasOfFeatures(on, off, features);
    if (on('casefold')) whileMounted('The casefold feature may only be enabled when the filesystem is unmounted.\n');
    if (on('metadata_csum_seed')) {
      if (!features.has('metadata_csum')) {
        this.fail("Setting feature 'metadata_csum_seed' is only supported\non filesystems with the metadata_csum feature enabled.\n");
      }
      this.confirmChecksumSeedSupport();
      settings.checksumSeed = facts.uuid;
    }
    if (off('metadata_csum_seed')) {
      if (settings.checksumSeed !== facts.uuid) {
        whileMounted('UUID has changed since enabling metadata_csum.  Filesystem must be unmounted \nto safely rewrite all metadata to match the new UUID.\n');
        yield* this.freshlyChecked('Recalculating checksums could take some time.');
      }
      settings.checksumSeed = null;
    }
    if (NEEDS_CHECK_AFTERWARDS.some(([name, when]) => (when !== 'off' && on(name)) || (when !== 'on' && off(name)))) this.requestCheck();
    if (off('resize_inode')) settings.staleResizeInode = true;
    settings.features = [...features];
  }

  private quotasOfFeatures(on: (name: string) => boolean, off: (name: string) => boolean, features: Set<string>): void {
    const { request } = this;
    if (on('quota')) {
      if (!request.asksQuotas) {
        request.asksQuotas = true;
        request.quotas.set('usr', true).set('grp', true).set('prj', false);
      }
      features.delete('quota');
    }
    if (on('project') || off('project')) {
      request.quotas.set('prj', on('project'));
      request.asksQuotas = true;
    }
    if (off('quota')) {
      if (request.asksQuotas) this.complain("\nWarning: '^quota' option overrides '-Q'arguments.\n");
      request.asksQuotas = true;
      for (const type of QUOTAS) request.quotas.set(type, false);
    }
  }

  private updateExtended(text: string): Array<readonly [message: string, change: () => void]> | null {
    const { settings, volume: { facts } } = this;
    const later = new Map<string, readonly [string, () => void]>();
    let wrong = false;
    let clearsMmp = false;
    let encodes = false;
    let encodingFlags: string | null = null;
    const complainOf = (message: string): void => { this.complain(`${message}\n`); wrong = true; };
    for (const [name, argument] of text.split(',').filter((part) => part !== '').map((part) => part.split(/=(.*)/s))) {
      const number = argument === undefined ? null : cUnsigned(argument);
      if (name === 'clear-mmp' || name === 'clear_mmp') clearsMmp = true;
      else if (name === 'force_fsck') {
        settings.hasErrors = true;
        this.say('Setting filesystem error flag to force fsck.\n');
      } else if (name === 'test_fs' || name === '^test_fs') {
        settings.isTestFilesystem = name === 'test_fs';
        this.say(`${settings.isTestFilesystem ? 'Setting' : 'Clearing'} test filesystem flag\n`);
      } else if (argument === undefined) wrong = true;
      else if (name === 'mmp_update_interval') {
        if (number === null) complainOf(`Invalid mmp_update_interval: ${argument}`);
        else if (number > LONGEST_MMP_INTERVAL) complainOf(`mmp_update_interval too big: ${number}`);
        else {
          settings.mmpInterval = number === 0 ? DEFAULT_MMP_INTERVAL : number;
          this.say(`Setting multiple mount protection update interval to ${settings.mmpInterval} second${settings.mmpInterval === 1 ? '' : 's'}\n`);
        }
      } else if (name === 'stride') {
        if (number === null) complainOf(`Invalid RAID stride: ${argument}`);
        else later.set('1', [`Setting stride size to ${number}\n`, () => { settings.stride = number; }]);
      } else if (name === 'stripe-width' || name === 'stripe_width') {
        if (number === null) complainOf(`Invalid RAID stripe-width: ${argument}`);
        else later.set('2', [`Setting stripe width to ${number}\n`, () => { settings.stripeWidth = number; }]);
      } else if (name === 'hash_alg' || name === 'hash-alg') {
        const algorithm = HASHES.indexOf(argument.toLowerCase());
        if (algorithm < 0) complainOf(`Invalid hash algorithm: ${argument}`);
        else {
          settings.hashAlgorithm = HASHES[algorithm];
          this.say(`Setting default hash algorithm to ${argument} (${algorithm})\n`);
        }
      } else if (name === 'mount_opts') {
        if (argument.length >= LONGEST_EXTENDED_MOUNT_OPTIONS) this.complain('Extended mount options too long\n');
        else later.set('3', [`Setting extended default mount options to '${argument}'\n`, () => { settings.extendedMountOptions = argument; }]);
      } else if (name === 'encoding') {
        if (facts.isMounted) complainOf('The casefold feature may only be enabled when the filesystem is unmounted.');
        else if (facts.settings.features.includes('casefold')) complainOf('Cannot alter existing encoding');
        else if (!ENCODINGS.includes(argument)) complainOf(`Invalid encoding: ${argument}`);
        else {
          encodes = true;
          this.say(`Setting encoding to '${argument}'\n`);
        }
      } else if (name === 'encoding_flags') encodingFlags = argument;
      else wrong = true;
    }
    if (encodes && !wrong) {
      if (encodingFlags !== null && !encodingFlags.split('-').every((flag) => /^(no)?strict$/.test(flag))) complainOf(`error: Invalid encoding flag: ${encodingFlags}`);
      else if (encodingFlags !== null) this.say(`Setting encoding_flags to '${encodingFlags}'\n`);
      settings.features = [...new Set([...settings.features, 'casefold'])];
    } else if (encodingFlags !== null && !wrong) complainOf('error: An encoding must be explicitly specified when passing encoding-flags');
    if (wrong) this.fail(BAD_EXTENDED_OPTIONS);
    if (clearsMmp) {
      if (this.request.forced === 0) this.complain('Error in using clear_mmp. It must be used with -f\n');
      this.write();
      return null;
    }
    return [...later].sort(([a], [b]) => a.localeCompare(b)).map(([, change]) => change);
  }

  private addJournal(): void {
    const { settings, request, volume: { facts } } = this;
    if (settings.features.includes('has_journal')) this.fail('The filesystem already has a journal.\n');
    if (request.journalDevice !== null) this.refuseJournalDevice(request.journalDevice);
    this.say('Creating journal inode: ');
    const shape = geometryOf(facts.sizeBytes);
    const blocks = request.journalMegabytes === null ? shape.journalBlocks : request.journalMegabytes * (1024 * 1024 / BLOCK);
    if (blocks < SMALLEST_JOURNAL || blocks > LARGEST_JOURNAL) {
      this.fail(`\nThe total requested journal size is ${blocks} blocks; it must be\nbetween 1024 and 10240000 blocks.  Aborting.\n`);
    }
    if (blocks > freeBlocksOf({ ...facts, settings }, shape) / 2) this.fail('\nTotal journal size too big for filesystem.\n');
    settings.journalBlocks = blocks;
    settings.features = [...settings.features, 'has_journal'];
    this.say('done\n');
    const mounts = Math.max(0, settings.maximumMountCount);
    if (mounts === 0 && settings.intervalSeconds === 0) return;
    this.say(`This filesystem will be automatically checked every ${mounts} mounts or\n${Number((settings.intervalSeconds / 86400).toPrecision(6))} days, whichever comes first.  Use tune2fs -c or -i to override.\n`);
  }

  private refuseJournalDevice(device: string): never {
    const opened = openVolume(this.ctx, device);
    if (!('refusal' in opened) && opened.facts.isMounted) return this.fail(mountRefusal(device, 'journal'));
    if ('refusal' in opened) return this.fail(`tune2fs: ${opened.refusal} \n\twhile trying to open journal on ${device}\n\n`);
    this.say(`Creating journal on device ${device}: `);
    return this.fail(`tune2fs: Journal superblock not found while adding filesystem to journal on ${device}\n`);
  }

  private updateQuotas(): void {
    const { settings, request: { quotas }, volume: { facts } } = this;
    if (facts.isMounted) this.fail('The quota feature may only be changed when the filesystem is unmounted.\n');
    if (quotas.size === 0) return;
    settings.quotaTypes = QUOTAS.filter((type) => quotas.get(type) ?? settings.quotaTypes.includes(type));
    const features = new Set(settings.features);
    if (settings.quotaTypes.length > 0) features.add('quota');
    else features.delete('quota');
    if (quotas.get('prj') === true) features.add('project');
    if (quotas.get('prj') === false) features.delete('project');
    settings.features = [...features];
  }

  private *updateUuid(wanted: string): Dialogue<void> {
    const { settings, volume: { facts }, ctx: { executor } } = this;
    const has = (name: string): boolean => settings.features.includes(name);
    if (has('stable_inodes')) this.fail('Cannot change the UUID of this filesystem because it has the stable_inodes feature flag.\n');
    if (!has('metadata_csum_seed') && (has('metadata_csum') || has('ea_inode'))) yield* this.freshlyChecked('Setting the UUID on this filesystem could take some time.');
    if (facts.isMounted && has('metadata_csum') && !has('metadata_csum_seed')) {
      this.complain('The UUID may only be changed when the filesystem is unmounted.\n');
      this.complain("If you only use kernels newer than v4.4, run 'tune2fs -O metadata_csum_seed' and re-run this command.\n");
      this.confirmChecksumSeedSupport();
      throw new ToolExit(1);
    }
    const word = wanted.toLowerCase();
    if (word === 'null' || word === 'clear') this.uuid = NULL_UUID;
    else if (word === 'random') this.uuid = executor.randomUuid();
    else if (word === 'time') this.uuid = executor.timeUuid();
    else if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(word)) this.uuid = word;
    else this.fail('tune2fs: Invalid UUID format\n\n');
  }

  private pointToResize(direction: 'on' | 'off', device: string): void {
    const { settings, request: { undoFile }, volume: { facts } } = this;
    if (!this.wantsCheck && (settings.hasErrors || settings.needsCheck || settings.lastCheckedMs < facts.mountedMs)) this.requestCheck();
    this.complain(`${this.wantsCheck ? 'After running e2fsck, please' : 'Please'} run \`resize2fs ${direction === 'on' ? '-b' : '-s'} ${device}`
      + `${undoFile === null ? '' : ` -z "${undoFile}"`}' to ${direction === 'on' ? 'enable' : 'disable'} 64-bit mode.\n`);
  }
}

export const tune2fsCommand: LinuxCommand = dialogueCommand({
  name: 'tune2fs', package: 'e2fsprogs', usage: 'tune2fs [-l] [-c max-mount-counts] [-i interval] device', help: 'adjust tunable filesystem parameters on ext2/ext3/ext4 filesystems',
}, (ctx, args) => new Tune2fs(ctx, args));
