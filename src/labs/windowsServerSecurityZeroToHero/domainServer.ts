import { loadDevicePlatform, type Equipment } from '@/network';
import { LabWorkbench } from '../LabWorkbench';

export const DOMAIN_SERVER = 'SRV-DOMAINE';

export async function placeDomainServer(devices: Map<string, Equipment>): Promise<void> {
  await loadDevicePlatform('windows-server');
  const bench = new LabWorkbench();
  const server = bench.place('windows-server', DOMAIN_SERVER, 900, 420);
  bench.connect(server, 'eth0', devices.get('SW-SERVEURS')!, 'FastEthernet0/4');
  devices.set(DOMAIN_SERVER, server);
}
