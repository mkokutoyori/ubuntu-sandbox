import type { VirtualFileSystem } from '../VirtualFileSystem';
import { INIT_DIRECTORY } from '../service/RcLinks';
import { unitNameMangle, unitNameToType } from './UnitName';

export const GENERATOR_LATE_DIR = '/run/systemd/generator.late';
export const SYSV_GENERATOR = 'systemd-sysv-generator';

export const isGeneratedFile = (path: string): boolean => /^\/run\/systemd\/generator(\.early|\.late)?\//.test(path);

const RUNLEVEL_TARGETS: readonly (readonly [directory: string, target: string])[] = [
  ['/etc/rc1.d', 'rescue.target'], ['/etc/rc2.d', 'multi-user.target'], ['/etc/rc3.d', 'multi-user.target'],
  ['/etc/rc4.d', 'multi-user.target'], ['/etc/rc5.d', 'graphical.target'],
];

const FACILITIES: Readonly<Record<string, string | null>> = {
  local_fs: null, network: 'network-online.target', named: 'nss-lookup.target', portmap: 'rpcbind.target',
  remote_fs: 'remote-fs.target', syslog: null, time: 'time-sync.target',
};

const EXIT_NOTINSTALLED = 5;
const EXIT_NOTCONFIGURED = 6;

type ScriptSection = 'normal' | 'description' | 'lsb' | 'lsb-description' | 'usage-continuation';

const escapedSpecifiers = (text: string): string => text.replace(/%/g, '%%');

function translatedName(name: string): string | null {
  return unitNameMangle(name.replace(/\.sh$/, ''), { glob: false, warn: false }).name;
}

function valueAfter(keyword: string, line: string): string | null {
  return line.toLowerCase().startsWith(keyword.toLowerCase()) ? line.slice(keyword.length).trim() : null;
}

class SysvScript {
  readonly before: string[] = [];
  readonly after: string[] = [];
  readonly wants: string[] = [];
  readonly wantedBy: string[] = [];
  readonly aliases: string[] = [];
  startPriority = -1;
  hasLsb = false;
  private reload = false;
  private pidFile: string | null = null;
  private description: string | null = null;

  constructor(readonly name: string, private readonly path: string, private readonly warn: (message: string) => void) {}

  read(text: string): void {
    let section: ScriptSection = 'normal';
    const described: { short?: string; long?: string; redHat?: string } = {};
    const continued = (into: 'long' | 'redHat', words: string): void => {
      if (words !== '') described[into] = [described[into] ?? '', words].filter(Boolean).join(' ');
    };
    text.replace(/\n$/, '').split('\n').forEach((raw, at) => {
      const line = raw.trim();
      if (!line.startsWith('#')) {
        if (section !== 'usage-continuation' && !(section === 'normal' && /usage/i.test(line))) return;
        if (/(\{|\|)reload(\||\}|")/i.test(line)) this.reload = true;
        section = !this.reload && line.endsWith('\\') ? 'usage-continuation' : 'normal';
        return;
      }
      if (section === 'normal' && line === '### BEGIN INIT INFO') { section = 'lsb'; this.hasLsb = true; return; }
      if ((section === 'lsb' || section === 'lsb-description') && line === '### END INIT INFO') { section = 'normal'; return; }
      const body = line.slice(1).trimStart();
      if (section === 'normal') {
        const description = valueAfter('description:', body);
        const pidFile = valueAfter('pidfile:', body);
        if (description !== null) {
          if (description.endsWith('\\')) section = 'description';
          described.redHat = description.replace(/\\$/, '').trim() || undefined;
        } else if (pidFile !== null) {
          if (pidFile.startsWith('/')) this.pidFile = pidFile;
          else this.warn(`[${this.path}:${at + 1}] PID file not absolute. Ignoring.`);
        }
      } else if (section === 'description') {
        if (!body.endsWith('\\')) section = 'normal';
        continued('redHat', body.replace(/\\$/, '').trim());
      } else if (section !== 'usage-continuation') section = this.readLsb(section, raw, body, described, continued);
    });
    const chosen = described.short ?? described.redHat ?? described.long;
    this.description = chosen === undefined ? null : `${this.hasLsb ? 'LSB: ' : 'SYSV: '}${chosen}`;
  }

  private readLsb(
    section: 'lsb' | 'lsb-description', raw: string, body: string,
    described: { short?: string; long?: string }, continued: (into: 'long', words: string) => void,
  ): ScriptSection {
    const provides = valueAfter('Provides:', body);
    if (provides !== null) { this.provide(provides); return 'lsb'; }
    const dependency = /^(Required-Start|Should-Start|X-Start-Before|X-Start-After):(.*)$/i.exec(body);
    if (dependency !== null) { this.depend(dependency[1].toLowerCase() === 'x-start-before', dependency[2]); return 'lsb'; }
    const long = valueAfter('Description:', body);
    if (long !== null) { described.long = long || undefined; return 'lsb-description'; }
    const short = valueAfter('Short-Description:', body);
    if (short !== null) { described.short = short || undefined; return 'lsb'; }
    if (section === 'lsb-description' && /^#(\t| {2})/.test(raw)) { continued('long', body); return 'lsb-description'; }
    return 'lsb';
  }

  private facilities(words: string): string[] {
    const own = this.path.slice(INIT_DIRECTORY.length + 1).replace(/\.sh$/, '');
    return words.split(/\s+/).filter(Boolean).flatMap((word) => {
      const name = word.replace(/^\$/, '');
      if (name in FACILITIES) return FACILITIES[name] ?? [];
      if (word.startsWith('$')) return `${name}.target`;
      return name === own ? [] : translatedName(name) ?? [];
    });
  }

  private provide(words: string): void {
    for (const unit of this.facilities(words)) {
      const type = unitNameToType(unit);
      if (type === 'service') this.aliases.push(unit);
      else if (type === 'target') {
        const targets = unit === 'network-online.target' ? [unit, 'network.target'] : [unit];
        this.before.push(...targets);
        this.wants.push(...targets);
      } else this.warn(type === null ? `Unit name '${unit}' is invalid` : `Unknown unit type for unit '${unit}'`);
    }
  }

  private depend(isBefore: boolean, words: string): void {
    for (const unit of this.facilities(words)) {
      (isBefore ? this.before : this.after).push(unit);
      if (unit === 'network-online.target' && !isBefore) this.wants.push(unit);
    }
  }

  orderAgainst(other: SysvScript): void {
    if (this.startPriority < 0 || other.startPriority < 0 || (this.hasLsb && other.hasLsb)) return;
    if (other.startPriority < this.startPriority) this.after.push(other.name);
    else if (other.startPriority > this.startPriority) this.before.push(other.name);
  }

  unitFile(): string {
    const path = escapedSpecifiers(this.path);
    return [
      '# Automatically generated by systemd-sysv-generator', '', '[Unit]', 'Documentation=man:systemd-sysv-generator(8)', `SourcePath=${path}`,
      ...(this.description === null ? [] : [`Description=${escapedSpecifiers(this.description)}`]),
      ...this.before.map((unit) => `Before=${unit}`), ...this.after.map((unit) => `After=${unit}`), ...this.wants.map((unit) => `Wants=${unit}`),
      '', '[Service]', 'Type=forking', 'Restart=no', 'TimeoutSec=5min', 'IgnoreSIGPIPE=no', 'KillMode=process', 'GuessMainPID=no',
      `RemainAfterExit=${this.pidFile === null ? 'yes' : 'no'}`,
      ...(this.pidFile === null ? [] : [`PIDFile=${escapedSpecifiers(this.pidFile)}`]),
      ...(this.hasLsb ? [`SuccessExitStatus=${EXIT_NOTINSTALLED} ${EXIT_NOTCONFIGURED}`] : []),
      `ExecStart=${path} start`, `ExecStop=${path} stop`, ...(this.reload ? [`ExecReload=${path} reload`] : []), '',
    ].join('\n');
  }
}

export class SysvGenerator {
  constructor(private readonly vfs: VirtualFileSystem, private readonly unitDirectories: readonly string[], private readonly warn: (message: string) => void) {}

  run(): void {
    if (this.vfs.exists(GENERATOR_LATE_DIR)) this.vfs.rmrf(GENERATOR_LATE_DIR);
    const scripts = this.enumerate();
    if (scripts.size === 0) return;
    this.linkRunlevels(scripts);
    const all = [...scripts.values()];
    this.vfs.mkdirp(GENERATOR_LATE_DIR, 0o755, 0, 0);
    for (const script of all) for (const other of all) if (script !== other) script.orderAgainst(other);
    for (const script of all) this.write(script);
  }

  private enumerate(): Map<string, SysvScript> {
    const native = new Set(this.unitDirectories.filter((directory) => directory !== GENERATOR_LATE_DIR)
      .flatMap((directory) => (this.vfs.listDirectory(directory) ?? []).map(({ name }) => name)));
    const scripts = new Map<string, SysvScript>();
    for (const { name: file } of this.vfs.listDirectory(INIT_DIRECTORY) ?? []) {
      const path = `${INIT_DIRECTORY}/${file}`;
      const inode = this.vfs.resolveInode(path);
      if (inode?.type !== 'file' || (inode.permissions & 0o100) === 0) continue;
      const name = translatedName(file);
      if (name === null || scripts.has(name) || native.has(name)) continue;
      this.warn(`SysV service '${path}' lacks a native systemd unit file. Automatically generating a unit file for compatibility. `
        + 'Please update package to include a native systemd unit file, in order to make it more safe and robust.');
      const script = new SysvScript(name, path, this.warn);
      script.read(this.vfs.readFile(path) ?? '');
      scripts.set(name, script);
    }
    return scripts;
  }

  private linkRunlevels(scripts: ReadonlyMap<string, SysvScript>): void {
    for (const [directory, target] of RUNLEVEL_TARGETS) {
      const started = new Set<SysvScript>();
      for (const { name: link } of this.vfs.listDirectory(directory) ?? []) {
        const priority = /^S(\d\d)(.+)$/.exec(link);
        const script = priority === null ? undefined : scripts.get(translatedName(priority[2]) ?? '');
        if (priority === null || script === undefined) continue;
        script.startPriority = Math.max(Number(priority[1]), script.startPriority);
        started.add(script);
      }
      for (const script of started) {
        script.before.push(target);
        script.wantedBy.push(target);
      }
    }
  }

  private write(script: SysvScript): void {
    const path = `${GENERATOR_LATE_DIR}/${script.name}`;
    if (this.vfs.existsNoFollow(path)) {
      this.warn(`Overwriting existing symlink ${path} with real service.`);
      this.vfs.deleteFile(path);
    }
    this.vfs.writeFile(path, script.unitFile(), 0, 0, 0o022);
    for (const alias of script.aliases) if (!this.vfs.existsNoFollow(`${GENERATOR_LATE_DIR}/${alias}`)) this.vfs.createSymlink(`${GENERATOR_LATE_DIR}/${alias}`, script.name, 0, 0);
    for (const target of new Set(script.wantedBy)) {
      this.vfs.mkdirp(`${GENERATOR_LATE_DIR}/${target}.wants`, 0o755, 0, 0);
      this.vfs.createSymlink(`${GENERATOR_LATE_DIR}/${target}.wants/${script.name}`, `../${script.name}`, 0, 0);
    }
  }
}
