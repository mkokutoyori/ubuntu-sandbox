import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinuxAddressing, staticAddressing } from '../hostAddressing';
import { createOracleOsUser, giveHomeToOracle } from '../oracleHost';
import { APPLICATION_SCRIPT, HOSTS, LAN_PREFIX, SCRIPT_DIR, SWITCH_NAME, type HotelHost } from './plan';
import { APPLICATION_BODY, NEGLECTED_ACCOUNTS_SCRIPT, SCHEMA_SCRIPT, SEED_SCRIPT } from './hotelScripts';

export interface HotelLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const HOST_ORDER: readonly HotelHost[] = [HOSTS.oracle, HOSTS.application, HOSTS.vault, HOSTS.visitor, HOSTS.admin];
const SQL_SCRIPTS: readonly (readonly [string, string])[] = [
  ['hotel_schema.sql', SCHEMA_SCRIPT],
  ['hotel_donnees.sql', SEED_SCRIPT],
  ['hotel_comptes.sql', NEGLECTED_ACCOUNTS_SCRIPT],
];

async function loadHotelDatabase(bench: LabWorkbench, server: Equipment): Promise<void> {
  await bench.shell(server, `sudo mkdir -p ${SCRIPT_DIR}`);
  for (const [name, body] of SQL_SCRIPTS) {
    await bench.writeFile(server, `${SCRIPT_DIR}/${name}`, body);
    await bench.shell(server, `su - oracle -c "sqlplus -s / as sysdba @${SCRIPT_DIR}/${name}"`);
  }
}

export async function buildHotel(): Promise<HotelLab> {
  await loadDevicePlatform('linux-server');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };

  const lanSwitch = place('switch-generic', SWITCH_NAME, 420, 120);
  HOST_ORDER.forEach((host, index) => {
    const isPersonalComputer = host === HOSTS.visitor || host === HOSTS.admin;
    const device = place(isPersonalComputer ? 'linux-pc' : 'linux-server', host.device, 120 + index * 150, 300);
    bench.connect(device, 'eth0', lanSwitch, `eth${index + 1}`);
  });

  for (const host of HOST_ORDER) {
    const device = devices.get(host.device)!;
    await configureLinuxAddressing(bench, device, staticAddressing(host.address, LAN_PREFIX, null, [], host.hostname));
    const knownHosts = host === HOSTS.visitor ? [] : HOST_ORDER.filter((other) => other !== HOSTS.visitor);
    await bench.shell(device, ...knownHosts.map((other) => `echo "${other.address} ${other.hostname}" | sudo tee -a /etc/hosts >/dev/null`));
  }

  const oracle = devices.get(HOSTS.oracle.device)!;
  await createOracleOsUser(bench, oracle);
  await loadHotelDatabase(bench, oracle);
  await giveHomeToOracle(bench, oracle);

  const application = devices.get(HOSTS.application.device)!;
  await bench.shell(application, `sudo mkdir -p ${APPLICATION_SCRIPT.slice(0, APPLICATION_SCRIPT.lastIndexOf('/'))}`);
  await bench.writeFile(application, APPLICATION_SCRIPT, APPLICATION_BODY, '755');
  return { bench, devices };
}
