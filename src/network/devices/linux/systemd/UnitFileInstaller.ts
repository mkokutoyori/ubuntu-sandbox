import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { UnitFileChange } from '../LinuxServiceManager';

const ETC_UNIT_DIR = '/etc/systemd/system';
const CONFIG_DIRS = [ETC_UNIT_DIR, '/run/systemd/system'];
const DROP_IN_DIRS = [...CONFIG_DIRS, '/etc/systemd/system.control', '/run/systemd/system.control'];
const VENDOR_DIRS = ['/usr/local/lib/systemd/system', '/usr/lib/systemd/system'];
export const DEFAULT_TARGET_LINK = `${ETC_UNIT_DIR}/default.target`;

export type InstallerOutcome = { readonly changes: readonly UnitFileChange[] } | { readonly refusal: string };

export class UnitFileInstaller {
  constructor(private readonly vfs: VirtualFileSystem) {}

  revert(ids: readonly string[]): UnitFileChange[] {
    const changes: UnitFileChange[] = [];
    for (const id of ids) {
      for (const dir of DROP_IN_DIRS) this.removeDropIns(`${dir}/${id}.d`, changes);
      if (!VENDOR_DIRS.some((dir) => this.vfs.resolveInode(`${dir}/${id}`, false)?.type === 'file')) continue;
      for (const dir of CONFIG_DIRS) this.remove(`${dir}/${id}`, changes);
    }
    return changes;
  }

  link(paths: readonly string[]): InstallerOutcome {
    const changes: UnitFileChange[] = [];
    for (const path of paths) {
      if (!this.vfs.exists(path)) return { refusal: `Failed to link unit: File ${path} does not exist.` };
      this.symlink(`${ETC_UNIT_DIR}/${path.slice(path.lastIndexOf('/') + 1)}`, path, changes);
    }
    return { changes };
  }

  addDependency(target: string, kind: 'wants' | 'requires', units: ReadonlyArray<{ id: string; path: string }>): UnitFileChange[] {
    const changes: UnitFileChange[] = [];
    for (const { id, path } of units) this.symlink(`${ETC_UNIT_DIR}/${target}.${kind}/${id}`, path, changes);
    return changes;
  }

  setDefault(path: string): UnitFileChange[] {
    const changes: UnitFileChange[] = [];
    this.symlink(DEFAULT_TARGET_LINK, path, changes);
    return changes;
  }

  private symlink(link: string, target: string, changes: UnitFileChange[]): void {
    const present = this.vfs.resolveInode(link, false);
    if (present?.type === 'symlink' && present.target === target) return;
    if (present !== null) this.remove(link, changes);
    this.vfs.mkdirp(link.slice(0, link.lastIndexOf('/')), 0o755, 0, 0);
    this.vfs.createSymlink(link, target, 0, 0);
    changes.push({ type: 'symlink', path: link, source: target });
  }

  private remove(path: string, changes: UnitFileChange[]): void {
    if (!this.vfs.existsNoFollow(path)) return;
    this.vfs.deleteFile(path);
    changes.push({ type: 'unlink', path });
  }

  private removeDropIns(directory: string, changes: UnitFileChange[]): void {
    if (!this.vfs.exists(directory)) return;
    for (const { name } of this.vfs.listDirectory(directory) ?? []) {
      if (name !== '.' && name !== '..') changes.push({ type: 'unlink', path: `${directory}/${name}` });
    }
    this.vfs.rmrf(directory);
    changes.push({ type: 'unlink', path: directory });
  }
}
