import type { WindowsPC } from '@/network/devices/WindowsPC';

export function acceptNewHostKeys<T extends WindowsPC>(machine: T): T {
  machine.getFileSystem().createFile('C:\\ProgramData\\ssh\\ssh_config', 'StrictHostKeyChecking accept-new\n');
  return machine;
}
