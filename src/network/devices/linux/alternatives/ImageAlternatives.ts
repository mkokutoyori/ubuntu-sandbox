import type { VirtualFileSystem } from '../VirtualFileSystem';
import { binaryStubContent } from '../service/CriticalFiles';
import { programSize } from '../packages/ProgramSizes';
import { imageLinkGroups } from './PackagedAlternatives';

const ALTERNATIVES_README = 'Please read the update-alternatives(1) man page for information on this\ndirectory and its contents.\n';
const MANUAL_DIRECTORY = /^\/usr\/share\/man\/man\d\/(.+)\.\d\.gz$/;
const MANUAL_OF_PROGRAM: Readonly<Record<string, string>> = {
  nc_openbsd: 'nc', 'telnet.netkit': 'telnet', 'which.debianutils': 'which', slogin: 'ssh',
};
const VIM_TINY = '/usr/bin/vim.tiny';
const COMPRESSED_MANUAL_BYTES = 2048;

export interface LinkedManual {
  readonly page: string;
  readonly file: string;
}

export function manualsBehindLinks(vfs: VirtualFileSystem, isAsked: (name: string) => boolean = () => true): ReadonlyMap<string, LinkedManual> {
  const manuals = new Map<string, LinkedManual>();
  for (const directory of ['/usr/share/man/man1', '/usr/share/man/man8']) {
    for (const { name, inode } of vfs.listDirectory(directory) ?? []) {
      if (inode.type !== 'symlink') continue;
      const asked = MANUAL_DIRECTORY.exec(`${directory}/${name}`)?.[1];
      if (asked === undefined || !isAsked(asked)) continue;
      const file = vfs.realpath(`${directory}/${name}`);
      const page = file === null ? undefined : MANUAL_DIRECTORY.exec(file)?.[1];
      if (file !== null && page !== undefined) manuals.set(asked, { page: MANUAL_OF_PROGRAM[page] ?? page, file });
    }
  }
  return manuals;
}

export function installImageAlternatives(vfs: VirtualFileSystem, isInstalled: (packageName: string) => boolean, manualFile: (page: string) => string): void {
  for (const directory of ['/etc/alternatives', '/var/lib/dpkg/alternatives']) vfs.mkdirp(directory, 0o755, 0, 0);
  vfs.createFileAt('/etc/alternatives/README', ALTERNATIVES_README, 0o644, 0, 0);
  if (isInstalled('vim-tiny')) vfs.createFileAt(VIM_TINY, binaryStubContent('vi'), 0o755, 0, 0, [], programSize(VIM_TINY));
  vfs.createSymlink('/usr/bin/slogin', 'ssh', 0, 0);
  const link = (path: string, target: string): void => {
    vfs.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
    if (!vfs.existsNoFollow(path)) vfs.createSymlink(path, target, 0, 0);
  };
  const shipManual = (path: string): void => {
    const page = MANUAL_DIRECTORY.exec(path)?.[1];
    if (page === undefined || vfs.exists(path)) return;
    vfs.mkdirp(path.slice(0, path.lastIndexOf('/')), 0o755, 0, 0);
    vfs.createDeferredFileAt(path, () => manualFile(MANUAL_OF_PROGRAM[page] ?? page), 0o644, 0, 0, COMPRESSED_MANUAL_BYTES);
  };
  for (const group of imageLinkGroups(isInstalled)) {
    group.choices = group.choices.filter(({ file }) => vfs.exists(file));
    const best = group.best(null);
    if (best === undefined) continue;
    for (const { slaves } of group.choices) for (const file of slaves.values()) shipManual(file);
    vfs.createFileAt(`/var/lib/dpkg/alternatives/${group.name}`, group.render(), 0o644, 0, 0);
    link(`/etc/alternatives/${group.name}`, best.file);
    link(group.link ?? '', `/etc/alternatives/${group.name}`);
    for (const slave of group.slaves) {
      const file = best.slaves.get(slave.name);
      if (file === undefined || !vfs.exists(file)) continue;
      link(`/etc/alternatives/${slave.name}`, file);
      link(slave.link, `/etc/alternatives/${slave.name}`);
    }
  }
}
