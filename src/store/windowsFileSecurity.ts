import type { WindowsPC } from '@/network/devices/WindowsPC';
import type { WinSecurityDescriptor } from '@/network/devices/windows/WindowsFileSystem';

export interface WindowsFileSecurityState {
  directories?: string[];
  descriptors?: Array<{ path: string } & WinSecurityDescriptor>;
}

const CREATION_OWNER = 'BUILTIN\\Administrators';

function childPath(dir: string, name: string): string {
  return dir.endsWith('\\') ? dir + name : `${dir}\\${name}`;
}

function sameDescriptor(left: WinSecurityDescriptor, right: WinSecurityDescriptor): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function isCreationDefault(descriptor: WinSecurityDescriptor): boolean {
  return descriptor.owner === CREATION_OWNER && descriptor.acl.length === 0 && !descriptor.aclProtected && descriptor.sacl.length === 0
    && descriptor.label === undefined && !descriptor.keepsAclOrder;
}

function containsAny(directory: string, paths: readonly string[]): boolean {
  const prefix = `${directory.toLowerCase()}\\`;
  return paths.some((path) => path.toLowerCase().startsWith(prefix));
}

export function captureWindowsFileSecurity(
  device: WindowsPC, twin: WindowsPC, isCapturable: (path: string) => boolean, writtenFiles: readonly string[],
): WindowsFileSecurityState | undefined {
  const fs = device.getFileSystem();
  const pristine = twin.getFileSystem();
  const directories: string[] = [];
  const descriptors: NonNullable<WindowsFileSecurityState['descriptors']> = [];
  const visit = (path: string, isDirectory: boolean): void => {
    const live = fs.securityDescriptorOf(path);
    if (!live) return;
    const factory = pristine.securityDescriptorOf(path);
    if (!factory && isDirectory) directories.push(path);
    const changed = factory ? !sameDescriptor(live, factory) : !isCreationDefault(live);
    if (changed) descriptors.push({ path, ...live });
  };
  for (const root of fs.localDriveLetters().map((letter) => `${letter}:\\`)) {
    visit(root, true);
    for (const dir of fs.listDirectoryRecursive(root)) {
      for (const e of dir.entries) {
        const path = childPath(dir.path, e.name);
        if (isCapturable(path)) visit(path, e.entry.type === 'directory');
      }
    }
  }
  const created = [...writtenFiles, ...directories];
  const leaves = directories.filter((directory) => !containsAny(directory, created));
  if (leaves.length === 0 && descriptors.length === 0) return undefined;
  return { ...(leaves.length > 0 ? { directories: leaves } : {}), ...(descriptors.length > 0 ? { descriptors } : {}) };
}

export function restoreWindowsDirectories(device: WindowsPC, state: WindowsFileSecurityState): void {
  const fs = device.getFileSystem();
  for (const path of state.directories ?? []) fs.mkdirp(path);
}

export function restoreWindowsFileSecurity(device: WindowsPC, state: WindowsFileSecurityState): void {
  const fs = device.getFileSystem();
  for (const { path, ...descriptor } of state.descriptors ?? []) fs.applySecurityDescriptor(path, descriptor);
}
