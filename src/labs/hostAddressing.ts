import type { Equipment } from '@/network';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { NETPLAN_PATH } from '@/network/devices/linux/LinuxNetworkConfigManager';
import type { LabWorkbench } from './LabWorkbench';

export interface HostAddressing {
  readonly address: IPAddress;
  readonly mask: SubnetMask;
  readonly gateway: IPAddress | null;
  readonly dnsServers: readonly IPAddress[];
  readonly hostname?: string;
  readonly searchDomains?: readonly string[];
}

export function staticAddressing(
  address: string, prefix: number, gateway: string | null, dnsServers: readonly string[], hostname?: string, searchDomains?: readonly string[],
): HostAddressing {
  return {
    address: new IPAddress(address),
    mask: SubnetMask.fromCIDR(prefix),
    gateway: gateway === null ? null : new IPAddress(gateway),
    dnsServers: dnsServers.map(server => new IPAddress(server)),
    hostname,
    searchDomains,
  };
}

export async function configureLinuxAddressing(bench: LabWorkbench, device: Equipment, addressing: HostAddressing): Promise<void> {
  if (addressing.hostname !== undefined) await bench.shell(device, `sudo hostnamectl set-hostname ${addressing.hostname}`);
  const routes = addressing.gateway === null ? [] : ['      routes:', '        - to: default', `          via: ${addressing.gateway}`];
  await bench.writeFile(device, NETPLAN_PATH, [
    'network:',
    '  version: 2',
    '  ethernets:',
    '    eth0:',
    '      dhcp4: false',
    `      addresses: [${addressing.address}/${addressing.mask.toCIDR()}]`,
    ...routes,
    ...(addressing.dnsServers.length === 0 ? [] : ['      nameservers:', `        addresses: [${addressing.dnsServers.join(', ')}]`]),
    ...(addressing.dnsServers.length === 0 || !addressing.searchDomains?.length ? [] : [`        search: [${addressing.searchDomains.join(', ')}]`]),
  ].join('\n'), '600');
  await bench.shell(device, 'sudo netplan apply');
}

export async function configureWindowsAddressing(bench: LabWorkbench, device: Equipment, addressing: HostAddressing): Promise<void> {
  const rename = addressing.hostname === undefined ? [] : [`Rename-Computer -NewName ${addressing.hostname} -Force`];
  const gateway = addressing.gateway === null ? '' : ` -DefaultGateway ${addressing.gateway}`;
  await bench.powershell(
    device,
    ...rename,
    `New-NetIPAddress -InterfaceAlias "Ethernet 0" -IPAddress ${addressing.address} -PrefixLength ${addressing.mask.toCIDR()}${gateway}`,
    `Set-DnsClientServerAddress -InterfaceAlias "Ethernet 0" -ServerAddresses ${addressing.dnsServers.join(',')}`,
    ...(addressing.searchDomains?.length ? [`Set-DnsClientGlobalSetting -SuffixSearchList ${addressing.searchDomains.map((domain) => `"${domain}"`).join(',')}`] : []),
  );
}

export async function configureCiscoSwitchManagement(
  bench: LabWorkbench, device: Equipment, hostname: string, address: string, mask: string, gateway: string,
): Promise<void> {
  await bench.shell(device,
    'enable', 'configure terminal', `hostname ${hostname}`,
    'interface vlan 1', `ip address ${address} ${mask}`, 'no shutdown', 'exit',
    `ip default-gateway ${gateway}`, 'end', 'write memory');
}
