import { loadDevicePlatform } from '@/network';
import type { Equipment } from '@/network';
import { useNetworkStore } from '@/store/networkStore';
import { LabWorkbench } from '../LabWorkbench';
import { configureLinuxAddressing, staticAddressing } from '../hostAddressing';
import { configureBackupServer, createOracleOsUser, declareBackupShare, giveHomeToOracle } from '../oracleHost';
import { BACKUP_EXPORT, BACKUP_MOUNT, HOSTS, LAN_NETWORK, LAN_PREFIX, SCRIPT_DIR, SWITCH_NAME, type RefugeHost } from './plan';
import { SCHEMA_SCRIPT, SEED_SCRIPT } from './refugeScripts';

export interface RefugeLab {
  readonly bench: LabWorkbench;
  readonly devices: ReadonlyMap<string, Equipment>;
}

const HOST_ORDER: readonly RefugeHost[] = [HOSTS.oracle, HOSTS.backup, HOSTS.standby, HOSTS.admin];

async function declareNeighbours(bench: LabWorkbench, device: Equipment): Promise<void> {
  await bench.shell(device, ...HOST_ORDER.map((host) => `echo "${host.address} ${host.hostname}" | sudo tee -a /etc/hosts >/dev/null`));
}

async function loadRefugeSchema(bench: LabWorkbench, server: Equipment): Promise<void> {
  await bench.shell(server, `sudo mkdir -p ${SCRIPT_DIR}`);
  await bench.writeFile(server, `${SCRIPT_DIR}/refuge_schema.sql`, SCHEMA_SCRIPT);
  await bench.writeFile(server, `${SCRIPT_DIR}/refuge_donnees.sql`, SEED_SCRIPT);
  await bench.shell(
    server,
    `su - oracle -c "sqlplus -s / as sysdba @${SCRIPT_DIR}/refuge_schema.sql"`,
    `su - oracle -c "sqlplus -s / as sysdba @${SCRIPT_DIR}/refuge_donnees.sql"`,
  );
}

export async function buildRefuge(): Promise<RefugeLab> {
  await loadDevicePlatform('linux-server');
  useNetworkStore.getState().clearAll();
  const bench = new LabWorkbench();
  const devices = new Map<string, Equipment>();
  const place = (type: Parameters<LabWorkbench['place']>[0], name: string, x: number, y: number): Equipment => {
    const device = bench.place(type, name, x, y);
    devices.set(name, device);
    return device;
  };

  const lanSwitch = place('switch-generic', SWITCH_NAME, 400, 120);
  const oracle = place('linux-server', HOSTS.oracle.device, 160, 300);
  const backup = place('linux-server', HOSTS.backup.device, 330, 300);
  const standby = place('linux-server', HOSTS.standby.device, 500, 300);
  const admin = place('linux-pc', HOSTS.admin.device, 670, 300);
  [oracle, backup, standby, admin].forEach((device, index) => bench.connect(device, 'eth0', lanSwitch, `eth${index + 1}`));

  for (const host of HOST_ORDER) {
    const device = devices.get(host.device) as Equipment;
    await configureLinuxAddressing(bench, device, staticAddressing(host.address, LAN_PREFIX, null, [], host.hostname));
    await declareNeighbours(bench, device);
  }

  for (const server of [oracle, backup, standby]) await createOracleOsUser(bench, server);
  await configureBackupServer(bench, backup, BACKUP_EXPORT, [`${LAN_NETWORK}/${LAN_PREFIX}(rw,sync,no_root_squash)`]);
  await loadRefugeSchema(bench, oracle);
  await giveHomeToOracle(bench, oracle);
  await declareBackupShare(bench, oracle, HOSTS.backup.hostname, BACKUP_EXPORT, BACKUP_MOUNT);
  return { bench, devices };
}
