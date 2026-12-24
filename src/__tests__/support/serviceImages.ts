import type { WindowsPC } from '@/network/devices/WindowsPC';

export function installServiceImages<T extends WindowsPC>(machine: T, ...paths: readonly string[]): T {
  const disk = machine.getFileSystem();
  for (const path of paths) {
    disk.mkdirp(path.slice(0, path.lastIndexOf('\\')));
    disk.createFile(path, 'MZ');
  }
  return machine;
}
