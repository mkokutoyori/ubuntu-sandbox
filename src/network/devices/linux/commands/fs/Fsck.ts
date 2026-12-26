import type { LinuxCommand } from '../LinuxCommand';
import type { LinuxCommandContext } from '../LinuxCommandContext';
import { ToolExit, type Dialogue } from '../../apparmor/utils/PromptDialog';
import { emit, outputOf, type ToolOutput } from '../../kerberos/Krb5ToolOutput';
import { partitionUuid } from '@/network/devices/host/hardware/partitionUuid';
import { dialogueCommand } from './DialogueCommand';
import { E2fsck, E2FSCK_NAMES } from './E2fsck';

const MISUSED = 16;
const FAILED = 8;
const NEEDS_NO_CHECK = new Set(['ignore', 'iso9660', 'sw', 'swap', 'nfs', 'proc', 'sysfs', 'tmpfs', 'devpts', 'cifs', 'smbfs']);
const REALLY_WANTED = new Set(['minix', 'ext2', 'ext3', 'ext4', 'ext4dev', 'jfs']);

const HELP = [
  '', 'Usage:', ' fsck [options] -- [fs-options] [<filesystem> ...]', '', 'Check and repair a Linux filesystem.', '', 'Options:',
  ' -A         check all filesystems', ' -C [<fd>]  display progress bar; file descriptor is for GUIs', ' -l         lock the device to guarantee exclusive access',
  ' -M         do not check mounted filesystems', ' -N         do not execute, just show what would be done', ' -P         check filesystems in parallel, including root',
  " -R         skip root filesystem; useful only with '-A'", ' -r [<fd>]  report statistics for each device checked;', '            file descriptor is for GUIs',
  ' -s         serialize the checking operations', ' -T         do not show the title on startup', ' -t <type>  specify filesystem types to be checked;',
  '            <type> is allowed to be a comma-separated list', ' -V         explain what is being done', '', ' -?, --help     display this help', '     --version  display version', '',
  'See the specific fsck.* commands for available fs-options.', 'For more details see fsck(8).', '',
].join('\n');

interface FileSystem {
  readonly device: string;
  readonly target: string | null;
  readonly type: string | null;
  readonly options: readonly string[];
  readonly pass: number;
}

class Fsck {
  readonly out: ToolOutput = outputOf();
  private readonly flags = new Set<string>();
  private readonly devices: string[] = [];
  private readonly passed: string[] = [];
  private type: string | null = null;
  private progress: number | null = null;
  private verbosity = 0;
  private running = 0;

  constructor(private readonly ctx: LinuxCommandContext, private readonly args: readonly string[]) {}

  private say(text: string): void { emit(this.out, 'stdout', text); }

  private warn(text: string): void { emit(this.out, 'stderr', `fsck: ${text}\n`); }

  private refuse(status: number, text: string): never {
    this.warn(text);
    throw new ToolExit(status);
  }

  *run(): Dialogue<void> {
    this.parse();
    if (!this.flags.has('T')) this.say('fsck from util-linux 2.37.2\n');
    if (this.flags.has('l') && (this.flags.has('A') || this.devices.length > 1)) this.warn('the -l option can be used with one device only -- ignore');
    let status = 0;
    if (this.flags.has('A') || this.devices.length === 0) status = yield* this.checkAll();
    else {
      for (const device of this.devices) {
        const known = this.table().find((entry) => entry.device === device || entry.target === device);
        if (known?.type !== undefined && known.type !== null && NEEDS_NO_CHECK.has(known.type)) continue;
        const checked = known ?? { device, target: null, type: this.probedType(device), options: [], pass: 0 };
        if (this.flags.has('M') && this.isMounted(checked.device)) continue;
        status |= yield* this.checkOne(checked, this.devices.length === 1 || this.flags.has('s'));
      }
    }
    throw new ToolExit(status);
  }

  private parse(): void {
    const { args } = this;
    let onlyPassed = false;
    for (let index = 0; index < args.length; index++) {
      const word = args[index];
      if (!onlyPassed && (word === '--help' || word === '--version')) {
        this.say(word === '--help' ? HELP : 'fsck from util-linux 2.37.2\n');
        throw new ToolExit(0);
      }
      if ((word.startsWith('/') && !onlyPassed) || word.includes('=')) {
        this.devices.push(this.resolved(word));
        continue;
      }
      if (!word.startsWith('-') || onlyPassed) {
        this.passed.push(word);
        continue;
      }
      let own = '';
      for (let at = 1; at < word.length; at++) {
        const letter = word[at];
        const rest = word.slice(at + 1);
        if (onlyPassed) own += letter;
        else if (letter === '-') onlyPassed = true;
        else if (letter === '?') {
          this.say(HELP);
          throw new ToolExit(0);
        } else if (letter === 'V') this.verbosity += 1;
        else if (letter === 'C') {
          this.progress = 0;
          if (/^\d+$/.test(rest)) {
            this.progress = Number(rest);
            break;
          }
          if (rest === '' && /^\d+$/.test(args[index + 1] ?? '')) {
            this.progress = Number(args[++index]);
            break;
          }
        } else if (letter === 't') {
          if (this.type !== null) this.refuse(MISUSED, "option '-t' may be specified only once");
          const value = rest !== '' ? rest : args[++index];
          if (value === undefined) this.refuse(MISUSED, "option '-t' requires an argument");
          this.type = value;
          break;
        } else if ('AlNRTMPrs'.includes(letter)) this.flags.add(letter);
        else own += letter;
      }
      if (own !== '') this.passed.push(`-${own}`);
    }
  }

  private resolved(word: string): string {
    const tag = /^(LABEL|UUID)=(.*)$/.exec(word);
    if (tag === null) return word;
    const found = this.partitions().find((partition) => (tag[1] === 'LABEL' ? partition.label : partitionUuid(partition)) === tag[2]);
    if (found !== undefined) return `/dev/${found.name}`;
    return this.ctx.executor.userMgr.currentUid === 0 ? this.refuse(FAILED, `couldn't find matching filesystem: ${word}`)
      : this.refuse(FAILED, `must be root to scan for matching filesystems: ${word}`);
  }

  private partitions() { return this.ctx.executor.hardware.storage.flatMap((disk) => disk.partitions); }

  private probedType(device: string): string | null { return this.partitions().find(({ name }) => `/dev/${name}` === device)?.fsType || null; }

  private isMounted(device: string): boolean {
    const mounted = this.ctx.executor.mountTable.list().some(({ source, isBind }) => source === device && !isBind);
    if (this.verbosity > 0) this.say(`${device} is ${mounted ? '' : 'not '}mounted\n`);
    return mounted;
  }

  private table(): FileSystem[] {
    return (this.ctx.executor.vfs.readFile('/etc/fstab') ?? '').split('\n').map((line) => line.trim().split(/\s+/)).filter((words) => words.length >= 3 && !words[0].startsWith('#'))
      .map(([source, target, type, options = 'defaults', , pass = '0']) => {
        const tag = /^(LABEL|UUID)="?(.*?)"?$/.exec(source);
        const partition = tag === null ? undefined : this.partitions().find((part) => (tag[1] === 'LABEL' ? part.label : partitionUuid(part)) === tag[2]);
        const device = partition === undefined ? source : `/dev/${partition.name}`;
        return { device, target, type: type === 'auto' ? this.probedType(device) : type, options: options.split(','), pass: Number(pass) };
      });
  }

  private wanted(type: string): boolean {
    if (this.type === null) return true;
    const names = this.type.split(',').filter((name) => !/^(opts=|loop$)/.test(name));
    const negated = names.some((name) => /^(no|!)/.test(name));
    const listed = names.some((name) => name.replace(/^(no|!)/, '') === type);
    return names.length === 0 || (negated ? !listed : listed);
  }

  private ignored(entry: FileSystem): boolean {
    if (entry.pass === 0) return true;
    if (entry.options.includes('bind')) {
      this.warn(`${entry.target}: skipping bad line in /etc/fstab: bind mount with nonzero fsck pass number`);
      return true;
    }
    if (!this.ctx.executor.vfs.exists(entry.device)) {
      const forgiven = entry.options.includes('nofail');
      if (this.verbosity > 0) this.say(`${entry.device}: ${forgiven ? 'skipping nonexistent device' : 'nonexistent device ("nofail" fstab option may be used to skip this device)'}\n`);
      if (forgiven) return true;
    }
    if (entry.type === null || !this.wanted(entry.type) || NEEDS_NO_CHECK.has(entry.type)) return true;
    if (E2FSCK_NAMES.includes(`fsck.${entry.type}`)) return false;
    if (REALLY_WANTED.has(entry.type)) this.warn(`cannot check ${entry.device}: fsck.${entry.type} not found`);
    return true;
  }

  private *checkAll(): Dialogue<number> {
    const root = (entry: FileSystem): boolean => entry.target === '/';
    const due = this.table().filter((entry) => !this.ignored(entry));
    if (this.verbosity > 0) this.say('Checking all file systems.\n');
    let status = 0;
    const first = due.filter((entry) => root(entry) && !this.flags.has('P'));
    const others = due.filter((entry) => !first.includes(entry)).sort((a, b) => a.pass - b.pass);
    for (const entry of [...first, ...others]) {
      if (root(entry) && this.flags.has('R')) continue;
      if (this.flags.has('M') && this.isMounted(entry.device)) continue;
      status |= yield* this.checkOne(entry, root(entry) || !this.flags.has('A') || this.flags.has('s'));
      if (root(entry) && status > 1) return status;
    }
    return status;
  }

  private *checkOne(entry: FileSystem, interactive: boolean): Dialogue<number> {
    const { executor, outputPiped } = this.ctx;
    const guessed = this.type !== null && !/^(no|opts=|loop)|,/.test(this.type) ? this.type : 'ext2';
    const type = entry.type !== null && entry.type !== '' ? entry.type : guessed;
    const program = `fsck.${type}`;
    if (!E2FSCK_NAMES.includes(program)) {
      if (!REALLY_WANTED.has(type)) return 0;
      this.warn(`error 2 (No such file or directory) while executing fsck.${type} for ${entry.device}`);
      return FAILED;
    }
    const words = [...this.passed, ...(this.progress === null ? [] : [`-C${this.progress}`]), entry.device];
    this.running += 1;
    if (this.verbosity > 0 || this.flags.has('N')) this.say(`[/usr/sbin/${program} (${this.running}) -- ${entry.target ?? entry.device}] ${program} ${words.join(' ')} \n`);
    if (this.flags.has('N')) return 0;
    const child = new E2fsck(this.ctx, words, program, interactive && executor.interactiveTerminal && outputPiped !== true, this.out);
    try {
      yield* child.run();
      return 0;
    } catch (error) {
      if (error instanceof ToolExit) return error.status;
      throw error;
    } finally {
      this.running -= 1;
    }
  }
}

export const fsckCommand: LinuxCommand = dialogueCommand(
  { name: 'fsck', package: 'util-linux', usage: 'fsck [options] -- [fs-options] [<filesystem> ...]', help: 'check and repair a Linux filesystem' }, (ctx, args) => new Fsck(ctx, args));
