import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { getoptDiagnostic, shortOptions } from '../Getopt';
import { ToolExit, type Dialogue } from '../../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { backupSuperblocks, BLOCK, freeBlocksOf, geometryOf } from '../../ext4/Superblock';
import { checkReasonAtMount, volumeName } from '../../ext4/Ext4Volumes';
import { cUnsigned } from '../../ext4/CNumber';
import { emptyCensus } from '../../ext4/TreeCensus';
import { dialogueCommand } from './DialogueCommand';
import { BAD_MAGIC, E2FSPROGS_RELEASE, openVolume, type OpenedVolume } from './Ext4Devices';

const FIXED = 1;
const UNCORRECTED = 4;
const FAILED = 8;
const MISUSED = 16;
const SOON = 5;
const BELL = '\u0007';

const usageOf = (program: string): string => [
  `Usage: ${program} [-panyrcdfktvDFV] [-b superblock] [-B blocksize]`, '\t\t[-l|-L bad_blocks_file] [-C fd] [-j external_journal]', '\t\t[-E extended-options] [-z undo_file] device', '',
  'Emergency help:', ' -p                   Automatic repair (no questions)', ' -n                   Make no changes to the filesystem', ' -y                   Assume "yes" to all questions',
  ' -c                   Check for bad blocks and add them to the badblock list', ' -f                   Force checking even if filesystem is marked clean', ' -v                   Be verbose',
  ' -b superblock        Use alternative superblock', ' -B blocksize         Force blocksize when looking for superblock', ' -j external_journal  Set location of the external journal',
  ' -l bad_blocks_file   Add to badblocks list', ' -L bad_blocks_file   Set badblocks list', ' -z undo_file         Create an undo file', '',
].join('\n');

const EXTENDED = [
  'ea_ver=<ea_version (1 or 2)>', 'fragcheck', 'journal_only', 'discard', 'nodiscard', 'optimize_extents', 'no_optimize_extents', 'inode_count_fullmap', 'no_inode_count_fullmap',
  'readahead_kb=<buffer size>', 'bmap2extent', 'unshare_blocks', 'fixes_only', 'check_encoding',
];
const BAD_EXTENDED = `\nExtended options are separated by commas, and may take an argument which\nis set off by an equals ('=') sign.  Valid extended options are:\n${EXTENDED.map((option) => `\t${option}\n`).join('')}\n`;
const ACCEPTED_EXTENDED = new Set([...EXTENDED.filter((option) => !option.includes('=')), 'clear_all_uninit_bits']);

const NOT_EXT = [
  '', 'The superblock could not be read or does not describe a valid ext2/ext3/ext4', 'filesystem.  If the device is valid and it really contains an ext2/ext3/ext4',
  'filesystem (and not swap or ufs or something else), then the superblock', 'is corrupt, and you might try running e2fsck with an alternate superblock:', '    e2fsck -b 8193 <device>', ' or',
  '    e2fsck -b 32768 <device>', '', '',
].join('\n');

const GOOD_HABITS: Readonly<Record<string, string>> = {
  'Permission denied': 'You must have r/w access to the filesystem or be root\n', 'No such file or directory': 'Possibly non-existent device?\n',
  'Device or resource busy': 'Filesystem mounted or opened exclusively by another program?\n',
};

export class E2fsck {
  private readonly chosen = new Set<string>();
  private superblock: number | null = null;
  private journalOnly = false;
  private volume!: OpenedVolume;
  private modified = false;
  private uncorrected = false;
  private fixes = false;
  private calledAs: string | null = null;

  constructor(
    private readonly ctx: LinuxCommandContext, private readonly args: readonly string[], private readonly program: string,
    private readonly interactive: boolean = ctx.executor.interactiveTerminal && ctx.outputPiped !== true, readonly out: ToolOutput = outputOf(),
  ) {}

  private get name(): string { return this.calledAs ?? volumeName(this.volume.partition); }

  private say(text: string): void { emit(this.out, 'stdout', text); }

  private leave(status: number, complaint = ''): never {
    if (complaint !== '') emit(this.out, 'stderr', complaint);
    throw new ToolExit(status);
  }

  private abort(reason: string): never { return this.leave(FAILED, `e2fsck: ${reason}\n`); }

  *run(): Dialogue<void> {
    const device = this.parse();
    if (!this.chosen.has('p')) emit(this.out, 'stderr', `e2fsck ${E2FSPROGS_RELEASE}\n`);
    if (device === null) this.leave(0, '\tUsing EXT2FS Library version 1.46.5, 30-Dec-2021\n');
    else yield* this.check(device);
  }

  private parse(): string | null {
    const operands: string[] = [];
    let undecided = false;
    for (const item of shortOptions([...this.args], 'panyrcC:B:dE:fvtFVM:b:I:j:P:l:L:N:SsDkz:', [])) {
      if (item.kind === 'operand') { operands.push(item.value); continue; }
      if (item.kind !== 'option') this.leave(MISUSED, `${getoptDiagnostic(this.program, item)}\n${usageOf(this.program)}`);
      else {
        const letter = item.letter === 'a' ? 'p' : item.letter;
        if ('SsM'.includes(letter)) this.leave(MISUSED, usageOf(this.program));
        if ('pny'.includes(letter)) undecided ||= ['p', 'n', 'y'].some((other) => other !== letter && this.chosen.has(other));
        if (undecided) this.abort('Only one of the options -p/-a, -n or -y may be specified.');
        if ('bCIP'.includes(letter) && Number.isNaN(Number.parseInt(item.argument ?? '', 10))) this.leave(1, `\nInvalid non-numeric argument to -${letter} ("${item.argument}")\n\n`);
        if (letter === 'b') this.superblock = cUnsigned(item.argument ?? '') ?? 0;
        if (letter === 'E') this.takeExtended(item.argument ?? '');
        if (letter === 'N') this.calledAs = item.argument ?? null;
        this.chosen.add(letter);
      }
    }
    if (this.chosen.has('V')) return null;
    if (operands.length !== 1) this.leave(MISUSED, usageOf(this.program));
    for (const [letter, name] of [['D', '-D'], ['c', '-c'], ['l', '-l/-L'], ['L', '-l/-L']]) {
      if (this.chosen.has('n') && this.chosen.has(letter)) this.leave(FAILED, `${this.program}: The -n and ${name} options are incompatible.\n`);
    }
    if (this.chosen.has('c') && (this.chosen.has('l') || this.chosen.has('L'))) this.leave(MISUSED, 'The -c and the -l/-L options may not be both used at the same time.\n');
    if (/^(LABEL|UUID)=/.test(operands[0]) && 'refusal' in openVolume(this.ctx, operands[0])) this.leave(FAILED, `${this.program}: Unable to resolve '${operands[0]}'\n`);
    return operands[0];
  }

  private takeExtended(text: string): void {
    let wrong = false;
    for (const [name, argument] of text.split(',').filter((part) => part !== '').map((part) => part.split(/=(.*)/s))) {
      if (name === 'journal_only') this.journalOnly = true;
      if (ACCEPTED_EXTENDED.has(name) && argument === undefined) continue;
      if (name === 'ea_ver' && (argument === '1' || argument === '2')) continue;
      if (name === 'readahead_kb' && argument !== undefined && cUnsigned(argument) !== null) continue;
      if (name === 'ea_ver' && argument !== undefined) emit(this.out, 'stderr', 'Invalid EA version.\n');
      else if (name === 'readahead_kb' && argument !== undefined) emit(this.out, 'stderr', 'Invalid readahead buffer size.\n');
      else if (name !== 'ea_ver' && name !== 'readahead_kb') emit(this.out, 'stderr', `Unknown extended option: ${name}\n`);
      wrong = true;
    }
    if (wrong) this.leave(MISUSED, BAD_EXTENDED);
  }

  private *question(text: string): Dialogue<boolean> {
    this.say(`${text}<n>? `);
    for (;;) {
      const key = yield { kind: 'key' };
      const says = /^[yYaA]$/.test(key) ? true : /^[nN ]$/.test(key) || key === '' || key === 'escape' ? false : null;
      if (says === null) continue;
      this.say(says ? 'yes\n' : 'no\n');
      return says;
    }
  }

  private *acceptMounted(device: string): Dialogue<void> {
    if (this.chosen.has('n')) return this.say(`Warning!  ${device} is mounted.\n`);
    this.say(`${device} is mounted.\n`);
    if (!this.interactive) this.abort('Cannot continue, aborting.\n\n');
    this.say(`${BELL.repeat(4)}\n`);
    this.say('\n\nWARNING!!!  The filesystem is mounted.   If you continue you ***WILL***\ncause ***SEVERE*** filesystem damage.\n\n');
    this.say(`${BELL.repeat(3)}\n`);
    if (yield* this.question('Do you really want to continue')) return;
    this.say('check aborted.\n');
    this.leave(0);
  }

  private refuseOpening(device: string, reason: string): never {
    if (reason === BAD_MAGIC) {
      if (this.superblock === null && !this.chosen.has('p')) this.say('ext2fs_open2: Bad magic number in super-block\n' + `${this.program}: Superblock invalid, trying backup blocks...\n`);
      emit(this.out, 'stderr', `${this.program}: ${reason} while trying to open ${device}\n`);
      this.say(NOT_EXT);
      const holder = this.ctx.executor.hardware.storage.flatMap((disk) => disk.partitions).find((partition) => `/dev/${partition.name}` === device);
      if (holder !== undefined && holder.fsType !== '') this.say(`${device} contains a ${holder.fsType} file system${holder.label === '' ? '' : ` labelled '${holder.label}'`}\n`);
      return this.leave(FAILED);
    }
    emit(this.out, 'stderr', `${this.program}: ${reason} while trying to open ${device}\n`);
    this.say(this.chosen.has('n') ? GOOD_HABITS[reason].replace('r/w', 'r/o') : GOOD_HABITS[reason]);
    return this.leave(FAILED);
  }

  private *check(device: string): Dialogue<void> {
    const opened = openVolume(this.ctx, device);
    const isMounted = !('refusal' in opened) && opened.facts.isMounted;
    if (isMounted) yield* this.acceptMounted(device);
    if (!['p', 'n', 'y'].some((letter) => this.chosen.has(letter)) && !this.interactive) this.abort('need terminal for interactive repairs');
    if ('refusal' in opened) return this.refuseOpening(device, opened.refusal);
    if (isMounted && !this.chosen.has('n')) return this.refuseOpening(device, 'Device or resource busy');
    const { settings } = opened.facts;
    if (this.superblock !== null && this.superblock !== 0 && !backupSuperblocks(opened.facts).includes(this.superblock)) return this.refuseOpening(device, BAD_MAGIC);
    this.volume = opened;
    if (isMounted && settings.features.includes('has_journal')) this.say('Warning: skipping journal recovery because doing a read-only filesystem check.\n');
    this.modified = this.superblock !== null && !this.chosen.has('n');
    if (this.skips()) return;
    yield* this.passes();
    this.finish();
  }

  private skips(): boolean {
    const { partition, facts } = this.volume;
    const { settings } = facts;
    if (['f', 'c', 'l', 'L'].some((letter) => this.chosen.has(letter))) return false;
    if (this.journalOnly) return true;
    const nowMs = this.ctx.executor.serviceMgr.nowUsec() / 1000;
    const reason = checkReasonAtMount(partition, settings, nowMs);
    if (reason !== null) {
      this.say(`${this.name}${reason.slice(volumeName(partition).length)}\n`);
      return false;
    }
    const left = settings.maximumMountCount > 0 ? settings.maximumMountCount - settings.mountCount : Infinity;
    const soon = left === 1 ? ' (check after next mount)' : left <= SOON ? ` (check in ${left} mounts)` : '';
    this.say(`${this.name}: clean, ${this.usage()}${soon}\n`);
    return true;
  }

  private usage(fragmentation = ''): string {
    const { facts } = this.volume;
    const shape = geometryOf(facts.sizeBytes);
    return `${facts.usedInodes}/${shape.inodes} files${fragmentation}, ${shape.blocks - freeBlocksOf(facts, shape)}/${shape.blocks} blocks`;
  }

  private *passes(): Dialogue<void> {
    const { settings } = this.volume.facts;
    const speaks = !this.chosen.has('p');
    if (settings.staleResizeInode && !settings.features.includes('resize_inode')) yield* this.clearResizeInode();
    if (this.chosen.has('c')) {
      this.say(`Checking for bad blocks (read-only test): done${' '.repeat(49)}\n${this.name}: Updating bad block inode.\n`);
      this.modified = true;
    }
    if (!speaks) return;
    this.say('Pass 1: Checking inodes, blocks, and sizes\nPass 2: Checking directory structure\nPass 3: Checking directory connectivity\n');
    if (this.chosen.has('D')) {
      this.say('Pass 3A: Optimizing directories\n');
      this.modified = true;
    }
    this.say('Pass 4: Checking reference counts\nPass 5: Checking group summary information\n');
  }

  private *clearResizeInode(): Dialogue<void> {
    const { settings } = this.volume.facts;
    const problem = 'Resize_inode not enabled, but the resize inode is non-zero.  ';
    if (this.chosen.has('p')) {
      this.say(`${this.name}: ${problem}\n\n${this.name}: UNEXPECTED INCONSISTENCY; RUN fsck MANUALLY.\n\t(i.e., without -a or -p options)\n`);
      this.leave(UNCORRECTED);
    }
    this.say(problem);
    let clears = this.chosen.has('y');
    if (clears || this.chosen.has('n')) this.say(`Clear? ${clears ? 'yes' : 'no'}\n\n`);
    else {
      this.say('Clear<y>? ');
      const key = yield { kind: 'key' };
      clears = !/^[nN]$/.test(key);
      this.say(`${clears ? 'yes' : 'no'}\n`);
    }
    if (!clears) {
      this.uncorrected = true;
      return;
    }
    settings.staleResizeInode = false;
    this.fixes = true;
    this.modified = true;
  }

  private finish(): void {
    const { settings } = this.volume.facts;
    let status = this.fixes || (settings.needsCheck && !this.chosen.has('n')) ? FIXED : 0;
    if (!this.chosen.has('n')) {
      settings.needsCheck = this.uncorrected;
      settings.hasErrors = false;
      settings.lastCheckedMs = this.ctx.executor.serviceMgr.nowUsec() / 1000;
      settings.mountCount = 0;
    }
    const { name } = this;
    if (this.modified && !this.chosen.has('p')) this.say(`\n${name}: ***** FILE SYSTEM WAS MODIFIED *****\n`);
    if (this.uncorrected) {
      this.say(`\n${name}: ********** WARNING: Filesystem still has errors **********\n\n`);
      status = UNCORRECTED;
    }
    this.say(this.chosen.has('v') ? this.statistics() : `${name}: ${this.usage(' (0.0% non-contiguous)')}\n`);
    this.leave(status);
  }

  private statistics(): string {
    const { partition, facts } = this.volume;
    const shape = geometryOf(facts.sizeBytes);
    const census = partition.mountPoint === '' ? emptyCensus() : this.ctx.executor.vfs.censusOf(partition.mountPoint);
    const directories = census.directories + 2;
    const blocks = shape.blocks - freeBlocksOf(facts, shape);
    const counted = (count: number, one: string, many = `${one}s`): string => `${String(count).padStart(12)} ${count === 1 ? one : many}`;
    const share = (used: number, all: number): string => `(${((100 * used) / all).toFixed(2)}%, out of ${all})`;
    const files = census.regular + census.characterDevices + census.blockDevices + census.fifos + census.extraLinks + census.symbolicLinks + census.sockets;
    const slow = census.symbolicLinks - census.fastSymbolicLinks;
    return [
      '', `${counted(facts.usedInodes, 'inode used', 'inodes used')} ${share(facts.usedInodes, shape.inodes)}`,
      `${counted(0, 'non-contiguous file')} (0.0%)`, `${counted(0, 'non-contiguous directory', 'non-contiguous directories')} (0.0%)`,
      '             # of inodes with ind/dind/tind blocks: 0/0/0', `             Extent depth histogram: ${census.regular + directories + slow + (facts.settings.features.includes('has_journal') ? 1 : 0)}`,
      `${counted(blocks, 'block used', 'blocks used')} ${share(blocks, shape.blocks)}`, counted(0, 'bad block'), counted(this.largeFiles(), 'large file'),
      '', counted(census.regular, 'regular file'), counted(directories, 'directory', 'directories'), counted(census.characterDevices, 'character device file'),
      counted(census.blockDevices, 'block device file'), counted(census.fifos, 'fifo'), counted(census.extraLinks, 'link'),
      `${counted(census.symbolicLinks, 'symbolic link')} (${census.fastSymbolicLinks} fast symbolic link${census.fastSymbolicLinks === 1 ? '' : 's'})`, counted(census.sockets, 'socket'),
      '------------', counted(files, 'file'), '',
    ].join('\n');
  }

  private largeFiles(): number {
    return this.volume.facts.settings.features.includes('has_journal') && (geometryOf(this.volume.facts.sizeBytes).journalBlocks * BLOCK) >= 2 ** 31 ? 1 : 0;
  }
}

const checker = (name: string): LinuxCommand => dialogueCommand(
  { name, package: 'e2fsprogs', usage: `${name} [-panyrcdfktvDFV] [-b superblock] device`, help: 'check a Linux ext2/ext3/ext4 file system' }, (ctx, args) => new E2fsck(ctx, args, name));

export const E2FSCK_NAMES = ['e2fsck', 'fsck.ext2', 'fsck.ext3', 'fsck.ext4'];
export const e2fsckCommands: readonly LinuxCommand[] = E2FSCK_NAMES.map(checker);
