import type { Equipment } from '@/network';
import type { LabWorkbench } from '../LabWorkbench';
import { configureLinuxAddressing, configureWindowsAddressing, staticAddressing } from '../hostAddressing';

export async function configureLinux(
  bench: LabWorkbench, device: Equipment, address: string, prefix: number, gateway: string, dnsServers: readonly string[], hostname: string,
): Promise<void> {
  await configureLinuxAddressing(bench, device, staticAddressing(address, prefix, gateway, dnsServers, hostname));
}

export async function configureWindows(
  bench: LabWorkbench, device: Equipment, address: string, prefix: number, gateway: string, dnsServers: readonly string[], hostname: string,
): Promise<void> {
  await configureWindowsAddressing(bench, device, staticAddressing(address, prefix, gateway, dnsServers, hostname));
}

export async function forwardSyslog(bench: LabWorkbench, device: Equipment, logServer: string, port: number): Promise<void> {
  await bench.writeFile(device, '/etc/rsyslog.d/90-forward-lumiere.conf', `*.* @${logServer}:${port}`);
  await bench.shell(device, 'sudo systemctl restart rsyslog');
}
