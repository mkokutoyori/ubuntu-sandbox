import type { LinuxProcessManager } from '../LinuxProcessManager';

export function dhclientCommandLine(iface: string): string {
  return `dhclient ${iface}`;
}

export function dhclientPidFor(processes: LinuxProcessManager, iface: string): number | undefined {
  return processes.list({ comm: 'dhclient' }).find(entry => entry.command === dhclientCommandLine(iface))?.pid;
}
