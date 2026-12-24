import type { WindowsPC } from '@/network/devices/WindowsPC';

export function trustEveryRemoteHost(client: WindowsPC): void {
  client.winrm.trustedHosts = '*';
}
