/**
 * A saved lab gives back, when it is opened again, the second address of an interface and the packaged services that were running.
 *
 * Measured on the labs of the book « FortiGate, de zero a heros » opened like the Import button:
 *  - 06-sdwan: CIBLE carried 100.64.0.10/24 and 100.64.0.11/24 on eth0 (two `ip addr add`); the file held the second one under
 *    `secondaryIPs`, yet the reopened host only had 100.64.0.10: the importer gave secondary addresses back to routers alone;
 *  - 10-durcissement: PC-ADMIN had installed tftpd-hpa, enabled and running; the file held its unit file and `enabled/active`, yet the
 *    reopened host answered `Unit tftpd-hpa.service could not be found.` and the FortiGate backup timed out: the unit file was written
 *    back after the service manager had loaded its units, and nothing made it read them again, as a booting systemd does.
 *
 * Discriminated against the previous state (`git stash` of src/network and src/store, the probe kept): 5 of the 6 cases fall. The one that
 * passes either way is the WITNESS, built in the same lab before the export: it proves the lab has both addresses, the running server
 * and the working backup, so a failure after the import accuses the import and not the setup.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { buildConnection, type Connection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

function resetWorld(): void {
  EquipmentRegistry.resetInstance();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
}

beforeEach(resetWorld);

interface Lab {
  readonly fgt: FortiGate;
  readonly server: LinuxServer;
  readonly client: LinuxPC;
  readonly windows: WindowsPC;
  readonly devices: Map<string, Equipment>;
  readonly connections: Connection[];
}

async function build(): Promise<Lab> {
  const fgt = new FortiGate('firewall-fortinet', 'FGT', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 200, 0);
  const client = new LinuxPC('linux-pc', 'CLI', 400, 0);
  const windows = new WindowsPC('windows-pc', 'WIN', 600, 0);
  const lan = new GenericSwitch('switch-generic', 'SW', 300, 200);
  windows.setCurrentUser('Administrator');
  const connections = [
    buildConnection(fgt, 'port1', lan, lan.getPorts()[0].getName(), 'ethernet'),
    buildConnection(server, 'eth0', lan, lan.getPorts()[1].getName(), 'ethernet'),
    buildConnection(client, 'eth0', lan, lan.getPorts()[2].getName(), 'ethernet'),
    buildConnection(windows, windows.getPorts()[0].getName(), lan, lan.getPorts()[3].getName(), 'ethernet'),
  ].filter((c): c is Connection => c !== null);
  await type(fgt, ['config system interface', 'edit "port1"', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end']);
  await type(server, [
    'sudo ip addr add 192.168.10.50/24 dev eth0',
    'sudo ip addr add 192.168.10.51/24 dev eth0',
    'apt install -y tftpd-hpa',
    'sed -i \'s/TFTP_OPTIONS="--secure"/TFTP_OPTIONS="--secure --create"/\' /etc/default/tftpd-hpa',
    'systemctl restart tftpd-hpa',
  ]);
  await type(client, ['sudo ip addr add 192.168.10.60/24 dev eth0', 'sudo apt install -y tftpd-hpa', 'sudo systemctl disable --now tftpd-hpa']);
  await windows.executeCommand('netsh interface ip set address "Ethernet0" static 192.168.10.70 255.255.255.0');
  await windows.executeCommand('netsh interface ip add address "Ethernet0" 192.168.10.71 255.255.255.0');
  const devices = new Map<string, Equipment>([fgt, server, client, windows, lan].map((d) => [d.getId(), d as Equipment]));
  return { fgt, server, client, windows, devices, connections };
}

async function reopened(lab: Lab): Promise<Map<string, Cmd>> {
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', lab.devices, lab.connections)));
  resetWorld();
  const imported = await importTopology(saved);
  expect(imported.warnings).toEqual([]);
  const byName = new Map([...imported.deviceInstances.values()].map((d) => [d.getName(), d as unknown as Cmd]));
  (byName.get('WIN') as unknown as WindowsPC).setCurrentUser('Administrator');
  return byName;
}

const WINDOWS_ADDRESSES = 'netsh interface ip show addresses "Ethernet0"';
const BACKUP = 'execute backup config tftp sauvegarde.conf 192.168.10.50 MotDePasse2026';

describe('a reopened lab keeps the second address of an interface and its packaged services', () => {
  it('WITNESS: before the export the lab has both addresses, the running server and a working backup', async () => {
    const lab = await build();
    expect(await lab.server.executeCommand('ip -4 addr show eth0')).toMatch(/192\.168\.10\.51\/24/);
    expect(await lab.client.executeCommand('ping -c 2 192.168.10.51')).toMatch(/(?<![0-9])0% packet loss/);
    expect(await lab.windows.executeCommand(WINDOWS_ADDRESSES)).toContain('192.168.10.71');
    expect(await lab.server.executeCommand('systemctl is-active tftpd-hpa')).toMatch(/^active$/m);
    expect(await lab.fgt.executeCommand(BACKUP)).not.toMatch(/Command fail/);
  });

  it('a reopened Linux host keeps the second address of eth0', async () => {
    const byName = await reopened(await build());
    const shown = await byName.get('SRV')!.executeCommand('ip -4 addr show eth0');
    expect(shown).toMatch(/inet 192\.168\.10\.50\/24/);
    expect(shown).toMatch(/inet 192\.168\.10\.51\/24/);
  });

  it('the second address of a reopened Linux host answers on the wire', async () => {
    const byName = await reopened(await build());
    expect(await byName.get('CLI')!.executeCommand('ping -c 2 192.168.10.51')).toMatch(/(?<![0-9])0% packet loss/);
  });

  it('a reopened Windows host keeps its second address', async () => {
    const byName = await reopened(await build());
    expect(await byName.get('WIN')!.executeCommand(WINDOWS_ADDRESSES)).toContain('192.168.10.71');
  });

  it('a packaged service enabled and running comes back running, and the one disabled comes back disabled', async () => {
    const byName = await reopened(await build());
    expect(await byName.get('SRV')!.executeCommand('systemctl is-active tftpd-hpa')).toMatch(/^active$/m);
    expect(await byName.get('SRV')!.executeCommand('systemctl is-enabled tftpd-hpa')).toMatch(/^enabled$/m);
    expect(await byName.get('CLI')!.executeCommand('systemctl is-enabled tftpd-hpa')).toMatch(/^disabled$/m);
    expect(await byName.get('CLI')!.executeCommand('systemctl is-active tftpd-hpa')).toMatch(/^inactive$/m);
  });

  it('the reopened TFTP server receives the FortiGate backup', async () => {
    const byName = await reopened(await build());
    expect(await byName.get('FGT')!.executeCommand(BACKUP)).not.toMatch(/Command fail/);
    expect(await byName.get('SRV')!.executeCommand('ls /srv/tftp')).toContain('sauvegarde.conf');
  });
});
