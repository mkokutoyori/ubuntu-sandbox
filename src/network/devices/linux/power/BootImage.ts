import { kernelParameters } from '../commands/net/Sysctl';
import type { VirtualFileSystem } from '../VirtualFileSystem';
import type { PowerAction } from './ShutdownScheduler';

export interface PowerSupply {
  cut(): void;
  restore(): void;
}

export const REBOOT_PARAMETER_PATH = '/run/systemd/reboot-param';
export const USERSPACE_READY_MS = 3000;

const RUNTIME_DIRECTORIES = ['/run', '/dev/shm'] as const;
const CLEARED_AT_BOOT = '/tmp';
const IDENTITY_PARAMETERS = /^\/proc\/sys\/kernel\/(?:random\/|hostname$|domainname$)/;

const FINAL_UNITS: Readonly<Record<PowerAction, { readonly service: string; readonly description: string }>> = {
  reboot: { service: 'systemd-reboot.service', description: 'System Reboot' },
  poweroff: { service: 'systemd-poweroff.service', description: 'System Power Off' },
  halt: { service: 'systemd-halt.service', description: 'System Halt' },
};

export function shutdownTargetLines(action: PowerAction): ReadonlyArray<{ readonly unit: string; readonly message: string }> {
  const { service, description } = FINAL_UNITS[action];
  return [
    { unit: 'umount.target', message: 'Reached target Unmount All Filesystems.' },
    { unit: 'shutdown.target', message: 'Reached target System Shutdown.' },
    { unit: 'final.target', message: 'Reached target Late Shutdown Services.' },
    { unit: service, message: `Finished ${description}.` },
    { unit: `${action}.target`, message: `Reached target ${description}.` },
    { unit: 'init.scope', message: 'Shutting down.' },
  ];
}

function* pathsBelow(vfs: VirtualFileSystem, directory: string): Generator<string> {
  for (const entry of vfs.listDirectory(directory) ?? []) {
    if (entry.name === '.' || entry.name === '..') continue;
    const path = `${directory}/${entry.name}`;
    yield path;
    if (entry.inode.type === 'directory') yield* pathsBelow(vfs, path);
  }
}

export class BootImage {
  private constructor(
    private readonly parameters: ReadonlyMap<string, string>,
    private readonly runtimePaths: ReadonlySet<string>,
    readonly mounted: ReadonlySet<string>,
  ) {}

  static of(vfs: VirtualFileSystem, mounted: readonly string[]): BootImage {
    return new BootImage(kernelParameters(vfs), new Set(RUNTIME_DIRECTORIES.flatMap((directory) => [...pathsBelow(vfs, directory)])), new Set(mounted));
  }

  restore(vfs: VirtualFileSystem): void {
    for (const [path, value] of this.parameters) {
      if (!IDENTITY_PARAMETERS.test(path) && vfs.readFile(path) !== value) vfs.writeFile(path, value, 0, 0, 0o022);
    }
    for (const directory of RUNTIME_DIRECTORIES) {
      for (const path of [...pathsBelow(vfs, directory)]) if (!this.runtimePaths.has(path)) vfs.rmrf(path);
    }
    for (const path of [...pathsBelow(vfs, CLEARED_AT_BOOT)]) vfs.rmrf(path);
  }
}
