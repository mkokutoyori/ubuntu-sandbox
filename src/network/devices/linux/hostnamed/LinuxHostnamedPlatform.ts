import type { LinuxCommandContext } from '../commands/LinuxCommandContext';
import type { LinuxCommandExecutor } from '../LinuxCommandExecutor';
import { systemdArchitecture } from '../systemd/SystemdArchitecture';
import { kernelHostname } from '../KernelHostname';
import { Hostnamed, type HostnamedFacts, type HostnamedPlatform, type WriteOutcome } from './Hostnamed';
import type { HostnamectlHost } from './HostnamectlTool';

const VM_TECHNOLOGIES = ['kvm', 'qemu', 'vmware', 'microsoft', 'oracle', 'xen', 'bochs', 'uml', 'parallels', 'bhyve', 'qnx', 'acrn', 'powervm', 'apple', 'sre', 'google', 'vm-other'];
const CONTAINER_TECHNOLOGIES = ['openvz', 'lxc', 'lxc-libvirt', 'systemd-nspawn', 'docker', 'podman', 'rkt', 'wsl', 'proot', 'pouch', 'container-other'];

const daemons = new WeakMap<LinuxCommandExecutor, Hostnamed>();

function platformOf(executor: LinuxCommandExecutor): HostnamedPlatform {
  const { vfs, identity } = executor;
  let daemonPid: number | null = null;
  const hostnamedPid = (): number => (daemonPid ??= executor.logMgr.allocatePid());
  const outcomeOfWrite = (path: string): WriteOutcome => (executor.mountTable.isReadOnly(path) ? 'EROFS' : 'ok');
  return {
    readText: (path) => vfs.readFile(path),
    writeText: (path, text) => {
      const refused = outcomeOfWrite(path);
      if (refused !== 'ok') return refused;
      if (!executor.rehearsesPolkit) vfs.writeFile(path, text, 0, 0, 0o022);
      return 'ok';
    },
    remove: (path) => {
      const refused = outcomeOfWrite(path);
      if (refused !== 'ok') return refused;
      if (!executor.rehearsesPolkit) vfs.deleteFile(path);
      return 'ok';
    },
    kernelHostname: () => kernelHostname(vfs),
    setKernelHostname: (name) => { if (!executor.rehearsesPolkit) executor.setKernelHostname(name); },
    authorize: (action, interactive) => executor.askPolkit(action, interactive),
    journal: (message) => {
      if (!executor.rehearsesPolkit) executor.logMgr.logDaemon('systemd-hostnamed', message, hostnamedPid(), 'systemd-hostnamed');
    },
    nowMs: () => executor.wallClockMs(),
    facts: (): HostnamedFacts => ({
      kernelName: identity.kernel.sysname,
      kernelRelease: identity.kernel.release,
      kernelVersion: identity.kernel.version,
      detectedChassis: detectedChassis(identity.virtualization, identity.chassis),
    }),
  };
}

function detectedChassis(virtualization: string, modelled: string): string | null {
  if (CONTAINER_TECHNOLOGIES.includes(virtualization)) return 'container';
  if (VM_TECHNOLOGIES.includes(virtualization)) return 'vm';
  return modelled === '' ? null : modelled;
}

export function hostnamedOf({ machineExecutor: executor }: LinuxCommandExecutor): Hostnamed {
  if (executor.rehearsesPolkit) return new Hostnamed(platformOf(executor));
  let daemon = daemons.get(executor);
  if (daemon === undefined) {
    daemon = new Hostnamed(platformOf(executor));
    daemons.set(executor, daemon);
  }
  return daemon;
}

export function linuxHostnamectlHost(ctx: LinuxCommandContext): HostnamectlHost {
  const { identity } = ctx.executor;
  return {
    daemon: hostnamedOf(ctx.executor),
    machineId: identity.machineId,
    bootId: identity.bootId,
    virtualization: identity.virtualization === 'none' ? '' : identity.virtualization,
    architecture: systemdArchitecture(identity.kernel.machine),
    kernel: { name: identity.kernel.sysname, release: identity.kernel.release, version: identity.kernel.version },
    connectFailure: () => 'Failed to connect to bus: Host is down',
  };
}
