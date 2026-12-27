import { blockDeviceNumber, encodeDevice, type DeviceNumber } from './fs/DeviceNumbers';
import type { StorageDevice } from '../host/hardware';

export interface MountEntryInit {
  source: string;
  target: string;
  fstype: string;
  options?: Iterable<string>;
  bindOrigin?: string;
  serverHost?: string;
}

const USERSPACE_ONLY_OPTIONS: ReadonlySet<string> = new Set([
  'defaults', 'auto', 'noauto', 'nofail', 'user', 'nouser', 'users', 'owner', 'noowner', 'group', '_netdev', 'loop',
]);

const TMPFS_OPTION_ORDER = ['size', 'nr_inodes', 'mode', 'uid', 'gid', 'huge', 'inode64'];

const SIZE_SUFFIX_KIB: Readonly<Record<string, number>> = { k: 1, m: 1024, g: 1024 * 1024, t: 1024 * 1024 * 1024 };

function tmpfsSizeOption(value: string): string {
  const match = /^(\d+)([kKmMgGtT]?)$/.exec(value);
  if (match === null) return `size=${value}`;
  const kib = match[2] === '' ? Math.ceil(Number(match[1]) / 4096) * 4 : Number(match[1]) * SIZE_SUFFIX_KIB[match[2].toLowerCase()];
  return `size=${Math.ceil(kib / 4) * 4}k`;
}

export function kernelMountOptions(fstype: string, options: Iterable<string>): string[] {
  const kept: string[] = [];
  for (const raw of options) {
    const option = raw.trim();
    if (!option || USERSPACE_ONLY_OPTIONS.has(option) || option.startsWith('x-')) continue;
    if (fstype === 'tmpfs' && option.startsWith('size=')) { kept.push(tmpfsSizeOption(option.slice(5))); continue; }
    if (fstype === 'tmpfs' && /^mode=0*1777$/.test(option)) continue;
    if (fstype === 'tmpfs' && /^mode=[0-7]+$/.test(option)) { kept.push(`mode=${parseInt(option.slice(5), 8).toString(8).padStart(3, '0')}`); continue; }
    if (NEGATED_OPTIONS.has(option)) continue;
    kept.push(option);
  }
  if (fstype === 'tmpfs' && !kept.includes('inode64') && !kept.includes('inode32')) kept.push('inode64');
  return kept;
}

const NEGATED_OPTIONS: ReadonlyMap<string, string> = new Map([
  ['exec', 'noexec'], ['suid', 'nosuid'], ['dev', 'nodev'], ['atime', 'noatime'],
]);

const OPTION_ORDER = [
  'rw', 'ro', 'nosuid', 'nodev', 'noexec', 'relatime', 'noatime',
  'errors=remount-ro', 'bind',
];

/**
 * Le serveur d'une source de montage réseau : `host` dans `host:/export`
 * (NFS) ou `//host/share` (CIFS). Null pour tout le reste — un chemin
 * local n'a pas de serveur à perdre.
 */
export function parseNetworkServer(source: string, fstype: string): string | undefined {
  if (/^nfs/.test(fstype)) {
    const m = source.match(/^([^/:][^:]*):\//);
    return m ? m[1] : undefined;
  }
  if (fstype === 'cifs' || fstype === 'smbfs') {
    const m = source.match(/^\/\/([^/]+)\//);
    return m ? m[1] : undefined;
  }
  return undefined;
}

export class MountEntry {
  source: string;
  target: string;
  fstype: string;
  readonly options: Set<string>;
  bindOrigin?: string;
  /**
   * Le serveur d'un montage réseau (`10.0.0.2` pour `10.0.0.2:/export`).
   * Absent pour un montage local. C'est ce qui permet de savoir si la
   * ressource est encore là — docs/PRD-Pannes.md §F5.7 / §F9.6.
   */
  serverHost?: string;

  constructor(init: MountEntryInit) {
    this.source = init.source;
    this.target = normalizeTarget(init.target);
    this.fstype = init.fstype;
    this.options = new Set(kernelMountOptions(init.fstype, init.options ?? ['rw', 'relatime']));
    if (!this.options.has('ro') && !this.options.has('rw')) this.options.add('rw');
    this.bindOrigin = init.bindOrigin;
    this.serverHost = init.serverHost ?? parseNetworkServer(init.source, init.fstype);
  }

  get readOnly(): boolean {
    return this.options.has('ro');
  }

  get isBind(): boolean {
    return this.bindOrigin !== undefined;
  }

  setReadOnly(ro: boolean): void {
    this.options.delete('ro');
    this.options.delete('rw');
    this.options.add(ro ? 'ro' : 'rw');
  }

  mergeOptions(opts: Iterable<string>): void {
    for (const raw of opts) {
      const opt = this.fstype === 'tmpfs' && raw.trim().startsWith('size=') ? tmpfsSizeOption(raw.trim().slice(5)) : raw.trim();
      if (!opt || opt === 'remount' || opt === 'bind' || USERSPACE_ONLY_OPTIONS.has(opt) || opt.startsWith('x-')) continue;
      if (opt === 'ro') { this.setReadOnly(true); continue; }
      if (opt === 'rw') { this.setReadOnly(false); continue; }
      const negation = NEGATED_OPTIONS.get(opt);
      if (negation !== undefined) { this.options.delete(negation); continue; }
      const negated = [...NEGATED_OPTIONS].find(([, flag]) => flag === opt)?.[0];
      if (negated !== undefined) this.options.delete(negated);
      if (opt.includes('=')) {
        const key = opt.slice(0, opt.indexOf('=') + 1);
        for (const present of [...this.options]) if (present.startsWith(key)) this.options.delete(present);
      }
      this.options.add(opt);
    }
  }

  optionString(): string {
    const present = [...this.options];
    const ordered = OPTION_ORDER.filter((o) => this.options.has(o));
    const rank = (option: string): number => {
      const position = TMPFS_OPTION_ORDER.indexOf(option.split('=')[0]);
      return position < 0 ? TMPFS_OPTION_ORDER.length : position;
    };
    const rest = present.filter((o) => !OPTION_ORDER.includes(o))
      .sort((a, b) => (this.fstype === 'tmpfs' ? rank(a) - rank(b) : 0) || a.localeCompare(b));
    return [...ordered, ...rest].join(',');
  }
}

export class MountTable {
  private entries: MountEntry[] = [];

  constructor(entries: MountEntry[] = []) {
    for (const e of entries) this.entries.push(e);
  }

  static fromHardware(storage: StorageDevice[]): MountTable {
    const table = new MountTable();
    table.addPseudo();
    for (const disk of storage) {
      for (const part of disk.partitions) {
        if (!part.mountPoint) continue;
        const opts = part.mountPoint === '/'
          ? ['rw', 'relatime', 'errors=remount-ro']
          : ['rw', 'relatime'];
        table.entries.push(new MountEntry({
          source: `/dev/${part.name}`,
          target: part.mountPoint,
          fstype: part.fsType || 'ext4',
          options: opts,
        }));
      }
    }
    table.sort();
    return table;
  }

  private addPseudo(): void {
    this.entries.push(
      new MountEntry({ source: 'proc', target: '/proc', fstype: 'proc', options: ['rw', 'nosuid', 'nodev', 'noexec', 'relatime'] }),
      new MountEntry({ source: 'sysfs', target: '/sys', fstype: 'sysfs', options: ['rw', 'nosuid', 'nodev', 'noexec', 'relatime'] }),
      new MountEntry({ source: 'udev', target: '/dev', fstype: 'devtmpfs', options: ['rw', 'nosuid', 'relatime'] }),
      new MountEntry({ source: 'tmpfs', target: '/dev/shm', fstype: 'tmpfs', options: ['rw', 'nosuid', 'nodev'] }),
      new MountEntry({ source: 'tmpfs', target: '/run/lock', fstype: 'tmpfs', options: ['rw', 'nosuid', 'nodev', 'noexec', 'relatime', 'size=5120k'] }),
    );
  }

  list(): MountEntry[] {
    return [...this.entries];
  }

  copy(): MountTable {
    return new MountTable(this.entries.map((entry) => new MountEntry(entry)));
  }

  has(target: string): boolean {
    const t = normalizeTarget(target);
    return this.entries.some((e) => e.target === t);
  }

  find(target: string): MountEntry | undefined {
    const t = normalizeTarget(target);
    return [...this.entries].reverse().find((e) => e.target === t);
  }

  resolve(path: string): MountEntry | undefined {
    const p = normalizeTarget(path);
    let best: MountEntry | undefined;
    for (const e of this.entries) {
      if (e.target === p || p === e.target || isUnder(p, e.target)) {
        if (!best || e.target.length >= best.target.length) best = e;
      }
    }
    return best;
  }

  private readonly anonymousMinors = new WeakMap<MountEntry, number>();
  private nextAnonymousMinor = 1;

  deviceOf(path: string): number {
    let entry = this.resolve(path);
    if (entry?.bindOrigin !== undefined) entry = this.resolve(entry.bindOrigin) ?? entry;
    return entry === undefined ? 0 : encodeDevice(this.deviceNumberOf(entry));
  }

  deviceNumberOf(entry: MountEntry): DeviceNumber {
    return blockDeviceNumber(entry.source.replace(/^\/dev\//, '')) ?? { major: 0, minor: this.anonymousMinorOf(entry) };
  }

  private anonymousMinorOf(entry: MountEntry): number {
    const known = this.anonymousMinors.get(entry);
    if (known !== undefined) return known;
    const minor = this.nextAnonymousMinor++;
    this.anonymousMinors.set(entry, minor);
    return minor;
  }

  mountPointOfDevice(device: DeviceNumber): string | null {
    const wanted = encodeDevice(device);
    return [...this.entries].reverse().find((entry) => encodeDevice(this.deviceNumberOf(entry)) === wanted)?.target ?? null;
  }

  deviceOfSource(source: string): number | null {
    const entry = this.entries.find((candidate) => candidate.source === source && !candidate.isBind);
    return entry === undefined ? null : encodeDevice(this.deviceNumberOf(entry));
  }

  hasReadOnly(): boolean {
    return this.entries.some((entry) => entry.readOnly);
  }

  isReadOnly(path: string): boolean {
    return this.resolve(path)?.readOnly ?? false;
  }

  stack(entry: MountEntry): MountEntry {
    this.entries.push(entry);
    this.sort();
    return entry;
  }

  mount(entry: MountEntry): MountEntry {
    const existing = this.find(entry.target);
    if (existing) {
      existing.source = entry.source;
      existing.fstype = entry.fstype;
      existing.options.clear();
      for (const o of entry.options) existing.options.add(o);
      existing.bindOrigin = entry.bindOrigin;
      this.sort();
      return existing;
    }
    this.entries.push(entry);
    this.sort();
    return entry;
  }

  bind(source: string, target: string, options: Iterable<string> = []): MountEntry {
    const origin = normalizeTarget(source);
    const entry = new MountEntry({
      source: origin,
      target,
      fstype: 'none',
      options: ['bind', ...options],
      bindOrigin: origin,
    });
    return this.mount(entry);
  }

  remount(target: string, options: Iterable<string>): MountEntry | null {
    const existing = this.find(target);
    if (!existing) return null;
    existing.mergeOptions(options);
    return existing;
  }

  umount(target: string): boolean {
    const t = normalizeTarget(target);
    const idx = this.entries.map((e) => e.target).lastIndexOf(t);
    if (idx < 0) return false;
    this.entries.splice(idx, 1);
    return true;
  }

  private sort(): void {
    this.entries.sort((a, b) => a.target.localeCompare(b.target));
  }

  toMountOutput(filterType?: string): string {
    return this.entries
      .filter((e) => !filterType || e.fstype === filterType)
      .map((e) => {
        let opts: string;
        if (e.isBind) opts = 'bind';
        else if (e.options.has('loop')) opts = 'loop';
        else opts = e.optionString();
        return `${e.source} on ${e.target} type ${e.fstype} (${opts})`;
      })
      .join('\n');
  }

  toProcMounts(): string {
    return this.entries
      .map((e) => `${e.source} ${e.target} ${e.fstype} ${e.optionString()} 0 0`)
      .join('\n') + '\n';
  }

  idOf(entry: MountEntry): number { return FIRST_MOUNT_ID + this.entries.indexOf(entry); }

  parentIdOf(entry: MountEntry): number {
    const below = this.entries.slice(0, this.entries.indexOf(entry)).filter(({ target }) => isUnder(entry.target, target));
    const parent = below.reduce<MountEntry | null>((nearest, candidate) => (nearest === null || candidate.target.length >= nearest.target.length ? candidate : nearest), null);
    return parent === null ? ROOT_PARENT_ID : this.idOf(parent);
  }

  deviceShownFor(entry: MountEntry): DeviceNumber {
    return this.deviceNumberOf(entry.bindOrigin === undefined ? entry : this.resolve(entry.bindOrigin) ?? entry);
  }

  toMountInfo(): string {
    return this.entries
      .map((e) => {
        const roRw = e.readOnly ? 'ro' : 'rw';
        const { major, minor } = this.deviceShownFor(e);
        return `${this.idOf(e)} ${this.parentIdOf(e)} ${major}:${minor} / ${e.target} ${roRw},relatime shared:1 - ${e.fstype} ${e.source} ${e.optionString()}`;
      })
      .join('\n') + '\n';
  }
}

const ROOT_PARENT_ID = 1;
const FIRST_MOUNT_ID = 20;

function normalizeTarget(path: string): string {
  if (!path) return '/';
  if (!path.endsWith('/') && !path.includes('//')) return path;
  const collapsed = path.replace(/\/+/g, '/').replace(/\/$/, '');
  return collapsed === '' ? '/' : collapsed;
}

const SLASH = '/'.charCodeAt(0);

function isUnder(path: string, mountPoint: string): boolean {
  if (mountPoint === '/') return true;
  return path.charCodeAt(mountPoint.length) === SLASH && path.startsWith(mountPoint);
}
