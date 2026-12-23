import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { configureLinuxAddressing, staticAddressing } from '../hostAddressing';
import { LabWorkbench } from '../LabWorkbench';
import { asShippedByUbuntu } from '../ubuntuImage';
import { TELEWORK_DEVICES, TILLEULS } from './plan';

const [INTERNET_SWITCH, LAPTOP] = TELEWORK_DEVICES;

function namedDevice(name: string): Equipment {
  const device = [...useNetworkStore.getState().deviceInstances.values()].find((candidate) => candidate.getName() === name);
  if (device === undefined) throw new Error(`the lab has no ${name}`);
  return device;
}

export async function addTelework(): Promise<LabWorkbench> {
  const bench = new LabWorkbench();
  const router = namedDevice(TILLEULS.router.name);
  const attacker = namedDevice('PC-PIRATE');
  const { connections, removeConnection } = useNetworkStore.getState();
  const direct = connections.find((link) => link.sourceDeviceId === attacker.getId() || link.targetDeviceId === attacker.getId());
  if (direct === undefined) throw new Error('PC-PIRATE is not cabled');
  removeConnection(direct.id);
  const internet = bench.place('switch-cisco', INTERNET_SWITCH, 700, 80);
  const laptop = bench.place('linux-pc', LAPTOP, 940, 200);
  bench.connect(router, 'GigabitEthernet0/2', internet, 'FastEthernet0/1');
  bench.connect(internet, 'FastEthernet0/2', attacker, 'eth0');
  bench.connect(internet, 'FastEthernet0/3', laptop, 'eth0');
  await bench.shell(internet, 'enable', 'configure terminal', `hostname ${INTERNET_SWITCH}`, 'end', 'write memory');
  const { internet: wan, router: r } = TILLEULS;
  await configureLinuxAddressing(bench, laptop, staticAddressing(wan.laptop, wan.prefix, r.internet, [], 'portable-camille'));
  await asShippedByUbuntu(bench, laptop, false);
  return bench;
}
