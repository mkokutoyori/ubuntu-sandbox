import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import { Streams, type CoreutilsRun } from '../coreutils/CoreutilsKit';
import { RcLinks, defaultLevels, initScriptPath, isToggledLevel, type DefaultLevels, type ToggleAction } from './RcLinks';

const PROGRAM = 'update-rc.d';
const USAGE = [
  'usage: update-rc.d [-f] <basename> remove',
  '       update-rc.d [-f] <basename> defaults',
  '       update-rc.d [-f] <basename> defaults-disabled',
  '       update-rc.d <basename> disable|enable [S|2|3|4|5]',
  '\t\t-f: force',
  '',
  'The disable|enable API is not stable and might change in the future.',
  '',
].join('\n');

class UpdateRcdFailure extends Error {}

class UpdateRcd {
  readonly streams = new Streams();
  private readonly links: RcLinks;

  constructor(private readonly executor: LinuxCommandExecutor) {
    this.links = new RcLinks(executor.fileAccess());
  }

  run(args: readonly string[]): void {
    let index = 0;
    for (; args[index]?.startsWith('-'); index++) {
      if (args[index] === '-f') continue;
      return /^-h|--help$/.test(args[index]) ? this.usage() : this.usage('unknown option');
    }
    const [name, action, ...rest] = args.slice(index);
    if (action === undefined) return this.usage('not enough arguments');
    switch (action) {
      case 'remove':
        this.links.remove(name);
        return this.reload();
      case 'start':
      case 'stop':
        this.compareWithDefaults(name, action, rest);
        this.defaults(name, 'S');
        return this.reload();
      case 'defaults':
        this.defaults(name, 'S');
        return this.reload();
      case 'defaults-disabled':
        this.defaults(name, 'K');
        return this.reload();
      case 'disable':
      case 'enable':
        this.toggle(action, name, rest);
        this.toggleNativeUnit(action, name);
        return this.reload();
      default:
        return this.usage();
    }
  }

  private get vfs() { return this.executor.fileAccess(); }

  private usage(error?: string): void {
    if (error !== undefined) this.streams.stderr(`${PROGRAM}: error: ${error}\n`);
    this.streams.stderr(USAGE);
    this.streams.exitCode = 1;
  }

  private warning(message: string): void {
    this.streams.stderr(`${PROGRAM}: warning: ${message}\n`);
  }

  private levelsIn(path: string): DefaultLevels {
    const script = this.vfs.readFile(path);
    if (script === null) throw new UpdateRcdFailure(`unable to read ${path}`);
    return defaultLevels(script);
  }

  private defaults(name: string, start: 'S' | 'K'): void {
    if (this.links.of(name).length > 0) return;
    const levels = this.levelsIn(initScriptPath(name));
    if (this.executor.userMgr.currentUid === 0) this.links.create(name, levels, start);
  }

  private headerOf(name: string): string {
    const found = [`/etc/insserv/overrides/${name}`, initScriptPath(name), `/usr/share/insserv/overrides/${name}`]
      .find((path) => (this.vfs.resolveInode(path)?.size ?? 0) > 0);
    if (found === undefined) throw new UpdateRcdFailure(`cannot find a LSB script for ${name}`);
    return found;
  }

  private toggle(action: ToggleAction, name: string, asked: readonly string[]): void {
    const header = this.headerOf(name);
    const levels = asked.length > 0 ? asked : this.levelsIn(header).start;
    if (levels.length === 0) throw new UpdateRcdFailure(`${name} Default-Start contains no runlevels, aborting.`);
    for (const level of levels) {
      if (!isToggledLevel(level)) this.warning(`${action} action will have no effect on runlevel ${level}`);
    }
    const links = this.links.toggled(name, action, levels);
    if (links.length === 0) throw new UpdateRcdFailure('no runlevel symlinks to modify, aborting!');
    for (const { from, to } of links) {
      if (from === to) continue;
      if (this.vfs.removalRefusal(from) !== null) throw new UpdateRcdFailure('Permission denied');
      if (this.vfs.existsNoFollow(to)) this.vfs.deleteFile(to);
      this.vfs.rename(from, to);
    }
  }

  private toggleNativeUnit(action: ToggleAction, name: string): void {
    if (this.executor.environmentOfCommand()._SKIP_SYSTEMD_NATIVE === '1') return;
    this.system(`SYSTEMCTL_SKIP_SYSV=1 systemctl --quiet ${action} '${name.replace(/'/g, "'\\''")}'`);
  }

  private reload(): void {
    if (this.vfs.getType('/run/systemd/system') === 'directory') this.system('systemctl daemon-reload');
  }

  private system(command: string): void {
    const { output } = this.executor.executeChild(command);
    if (output !== '') this.streams.stderr(output.endsWith('\n') ? output : `${output}\n`);
  }

  private compareWithDefaults(name: string, action: 'start' | 'stop', rest: readonly string[]): void {
    const levels = this.levelsIn(initScriptPath(name));
    if (levels.start.length === 0 && levels.stop.length === 0) return;
    this.warning('start and stop actions are no longer supported; falling back to defaults');
    const asked = { start: [] as string[], stop: [] as string[] };
    let current: 'start' | 'stop' = action;
    for (const word of rest.slice(rest[0] === action ? 2 : 1)) {
      if (word === 'start' || word === 'stop') { current = word; continue; }
      if (word === '.') continue;
      if (word === '0' || word === '6') current = 'stop';
      asked[current].push(word);
    }
    for (const kind of ['start', 'stop'] as const) {
      if ([...asked[kind]].sort().join('\0') === [...levels[kind]].sort().join('\0')) continue;
      this.warning(`${kind} runlevel arguments (${asked[kind].join(' ') || 'none'}) do not match ${name} Default-${kind === 'start' ? 'Start' : 'Stop'} values (${levels[kind].join(' ') || 'none'})`);
    }
  }
}

export function runUpdateRcd(executor: LinuxCommandExecutor, args: readonly string[]): CoreutilsRun {
  const program = new UpdateRcd(executor);
  try {
    program.run(args);
  } catch (error) {
    if (!(error instanceof UpdateRcdFailure)) throw error;
    program.streams.stderr(`${PROGRAM}: error: ${error.message}\n`);
    program.streams.exitCode = 1;
  }
  return program.streams.result();
}
