import { kernelHostname } from '../../KernelHostname';
import type { LinuxCommandExecutor } from '../../LinuxCommandExecutor';
import type { VirtualFileSystem } from '../../VirtualFileSystem';
import { systemdArchitecture } from '../SystemdArchitecture';
import type { ConditionFiles, ConditionHost, ConditionIdentity } from './ConditionHost';

const ANY_EXECUTE = 0o111;

function filesOf(vfs: VirtualFileSystem, mounted: (path: string) => boolean): ConditionFiles {
  return {
    exists: (path) => vfs.exists(path),
    isDirectory: (path) => vfs.getType(path) === 'directory',
    isSymbolicLink: (path) => vfs.getType(path, false) === 'symlink',
    isMountPoint: (path) => mounted(vfs.realpath(path, '/') ?? path),
    isReadOnlyFileSystem: (path) => vfs.isReadOnly(path),
    isRegularFile: (path) => vfs.getType(path) === 'file',
    isExecutable: (path) => ((vfs.resolveInode(path)?.permissions ?? 0) & ANY_EXECUTE) !== 0,
    size: (path) => vfs.readFile(path)?.length ?? 0,
    names: (path) => vfs.listDirectory(path)?.map(({ name }) => name).filter((name) => name !== '.' && name !== '..') ?? null,
    read: (path) => vfs.readFile(path),
    matchesGlob: (pattern) => vfs.globExpand(pattern, '/').length > 0,
    modifiedMs: (path) => vfs.resolveInode(path)?.mtime ?? null,
  };
}

function machineSide({ machineExecutor: executor }: LinuxCommandExecutor): Omit<ConditionHost, 'files' | 'identity' | 'environment'> {
  const { identity, hardware } = executor;
  return {
    hostname: kernelHostname(executor.vfs), machineId: identity.machineId,
    kernelRelease: identity.kernel.release, architecture: systemdArchitecture(identity.kernel.machine), virtualization: identity.virtualization,
    memoryBytes: hardware.memory.totalKib * 1024, cpus: hardware.cpu.logicalCpus, cpuFlags: hardware.cpu.flags,
  };
}

const accountsOf = ({ userMgr }: LinuxCommandExecutor): Pick<ConditionIdentity, 'uidOf' | 'gidOf'> => ({
  uidOf: (name) => userMgr.getUser(name)?.uid ?? null,
  gidOf: (name) => userMgr.getGroup(name)?.gid ?? null,
});

export function managerConditionHost(executor: LinuxCommandExecutor, environment: Readonly<Record<string, string>>): ConditionHost {
  return {
    ...machineSide(executor), environment,
    files: filesOf(executor.vfs, (path) => executor.mountTable.has(path)),
    identity: { uid: 0, gids: [0], name: 'root', isManager: true, ...accountsOf(executor) },
  };
}

export function callerConditionHost(executor: LinuxCommandExecutor): ConditionHost {
  const { userMgr } = executor;
  return {
    ...machineSide(executor), environment: executor.environmentOfCommand(),
    files: filesOf(executor.fileAccess(), (path) => executor.mountTable.has(path)),
    identity: {
      uid: userMgr.currentUid, gids: userMgr.processGroups().map(({ gid }) => gid), name: userMgr.currentUser, isManager: false, ...accountsOf(executor),
    },
  };
}
