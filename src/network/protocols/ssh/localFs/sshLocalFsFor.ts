/**
 * sshLocalFsFor — where a given device keeps the files its SSH *client*
 * needs (known_hosts, identity files).
 *
 * The client itself is one implementation for every vendor; the only
 * thing that genuinely differs is which store it writes into. That
 * difference is answered here, once, so adding a vendor is a case in
 * this function rather than a second SSH client.
 *
 * Resolution order:
 *   1. A Linux VFS, when the device has one — used as-is.
 *   2. A Windows disk — wrapped so POSIX paths land on `C:\`.
 *   3. Anything else (routers, switches) — a per-device memory store,
 *      standing in for the NVRAM a real router keeps host keys in.
 */

import type { Equipment } from '@/network/equipment/Equipment';
import type { ISshLocalFs } from '../ISshLocalFs';
import { WindowsSshLocalFs, windowsPathOfSshPath } from './WindowsSshLocalFs';
import { MemorySshLocalFs } from './MemorySshLocalFs';
import { OPENSSH_DEFAULT_IDENTITY_FILES } from '../SshConnectOptions';

const fallbackStores = new WeakMap<object, ISshLocalFs>();

export function sshLocalFsFor(device: Equipment): ISshLocalFs {
  const dev = device as unknown as {
    executor?: { vfs?: ISshLocalFs };
    getFileSystem?: () => ConstructorParameters<typeof WindowsSshLocalFs>[0];
  };

  const linuxVfs = dev.executor?.vfs;
  if (linuxVfs) return linuxVfs;

  const windowsFs = dev.getFileSystem?.();
  if (windowsFs) {
    const cached = fallbackStores.get(device as unknown as object);
    if (cached) return cached;
    const adapter = new WindowsSshLocalFs(windowsFs);
    fallbackStores.set(device as unknown as object, adapter);
    return adapter;
  }

  const cached = fallbackStores.get(device as unknown as object);
  if (cached) return cached;
  const store = new MemorySshLocalFs();
  fallbackStores.set(device as unknown as object, store);
  return store;
}

/**
 * Where this device's SSH client keeps `known_hosts` for `user`. Linux
 * and the memory store use a POSIX home; Windows resolves onto
 * `C:\Users\<user>\.ssh\` through {@link WindowsSshLocalFs}.
 */
export function knownHostsPathFor(device: Equipment, user: string): string {
  return `${sshClientHomeFor(device, user)}/.ssh/known_hosts`;
}

function keepsFilesOnWindowsDisk(device: Equipment): boolean {
  const dev = device as unknown as { getFileSystem?: () => unknown; executor?: { vfs?: unknown } };
  return !dev.executor?.vfs && dev.getFileSystem !== undefined;
}

function sshClientHomeFor(device: Equipment, user: string): string {
  if (keepsFilesOnWindowsDisk(device)) return `/Users/${user}`;
  return user === 'root' ? '/root' : `/home/${user}`;
}

export function sshClientFileNameFor(device: Equipment, user: string): (path: string) => string {
  if (!keepsFilesOnWindowsDisk(device)) return (path) => path;
  const home = sshClientHomeFor(device, user);
  const profileDirectory = windowsPathOfSshPath(home);
  return (path) => (path === home || path.startsWith(`${home}/`)
    ? `${profileDirectory}${path.slice(home.length)}`
    : windowsPathOfSshPath(path));
}

export function defaultIdentityFilesFor(device: Equipment, user: string): string[] {
  const directory = `${sshClientHomeFor(device, user)}/.ssh`;
  const fs = sshLocalFsFor(device);
  return OPENSSH_DEFAULT_IDENTITY_FILES
    .map((name) => `${directory}/${name}`)
    .filter((path) => fs.readFile(path) !== null);
}

export interface SshLocalIdentity {
  readonly uid: number;
  readonly gid: number;
}

export function sshLocalIdentityFor(device: Equipment, user: string): SshLocalIdentity {
  const dev = device as unknown as {
    executor?: { userMgr?: { getUser(name: string): { uid?: number; gid?: number } | undefined } };
  };
  const entry = dev.executor?.userMgr?.getUser(user);
  if (entry?.uid !== undefined) return { uid: entry.uid, gid: entry.gid ?? entry.uid };
  return user === 'root' ? { uid: 0, gid: 0 } : { uid: 1000, gid: 1000 };
}

export const ROUTER_SSH_LOCAL_USER = 'root';
