/**
 * A Linux host can be a TFTP server: `apt install tftpd-hpa` ships HPA's server (Ubuntu 22.04 package 5.2+20150808-1ubuntu7), its
 * /etc/default/tftpd-hpa (TFTP_DIRECTORY="/srv/tftp", TFTP_OPTIONS="--secure") and the system user tftp owning /srv/tftp, and
 * starts the service, which answers on UDP 69 through the TFTP engine of src/network/tftp. As with the real in.tftpd, a write
 * creates a missing file only with --create: without it the client receives `File not found`.
 *
 * MESURÉ avant correctif (git stash de src/network) : 3 cas sur 4 tombent — `E: Unable to locate package tftpd-hpa`, puis aucune
 * sauvegarde reçue ni relue ; le témoin (sans --create, un nom absent est refusé et rien n'est écrit) passe dans les deux états
 * parce qu'il n'y a de toute façon rien d'écrit.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { FortiGate } from '@/network/devices/firewall/vendors/fortios/FortiGate';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

interface Cmd { executeCommand(cmd: string): Promise<string> }

async function type(device: Cmd, commands: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await device.executeCommand(command));
  return out;
}

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function laboratory() {
  const fgt = new FortiGate('firewall-fortinet', 'FGT-01', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV-TFTP', 200, 0);
  new Cable('lan').connect(fgt.getPort('port1')!, server.getPort('eth0')!);
  await type(server, ['ip addr add 192.168.10.50/24 dev eth0', 'ip link set eth0 up']);
  await type(fgt, ['config system interface', 'edit "port1"', 'set mode static', 'set ip 192.168.10.1 255.255.255.0', 'set allowaccess ping', 'next', 'end']);
  return { fgt, server };
}

const WITH_CREATE = [
  'apt install -y tftpd-hpa',
  'sed -i \'s/TFTP_OPTIONS="--secure"/TFTP_OPTIONS="--secure --create"/\' /etc/default/tftpd-hpa',
  'systemctl restart tftpd-hpa',
];

describe('tftpd-hpa on a Linux host', () => {
  it('installs with its defaults, its user and its directory, and runs', async () => {
    const { server } = await laboratory();
    const [install] = await type(server, ['apt install -y tftpd-hpa']);
    expect(install).not.toMatch(/Unable to locate package/);
    expect(await server.executeCommand('cat /etc/default/tftpd-hpa')).toContain('TFTP_DIRECTORY="/srv/tftp"');
    expect(await server.executeCommand('stat -c "%U %a" /srv/tftp')).toContain('tftp 755');
    expect(await server.executeCommand('systemctl is-active tftpd-hpa')).toMatch(/^active$/m);
  });

  it('witness: without --create a missing file is refused and nothing is written', async () => {
    const { fgt, server } = await laboratory();
    await type(server, ['apt install -y tftpd-hpa']);
    await fgt.executeCommand('execute backup config tftp sauvegarde.conf 192.168.10.50 MotDePasse2026');
    expect(await server.executeCommand('ls /srv/tftp')).not.toContain('sauvegarde.conf');
  });

  it('with --create the FortiGate backup lands in /srv/tftp, owned by tftp', async () => {
    const { fgt, server } = await laboratory();
    await type(server, WITH_CREATE);
    await fgt.executeCommand('execute backup config tftp sauvegarde.conf 192.168.10.50 MotDePasse2026');
    expect(await server.executeCommand('stat -c "%U" /srv/tftp/sauvegarde.conf')).toMatch(/^tftp$/m);
  });

  it('the backup reads back: a restore from the same server succeeds', async () => {
    const { fgt, server } = await laboratory();
    await type(server, WITH_CREATE);
    await type(fgt, ['config system global', 'set hostname "AVANT"', 'end']);
    await fgt.executeCommand('execute backup config tftp etat.conf 192.168.10.50 MotDePasse2026');
    await type(fgt, ['config system global', 'set hostname "APRES"', 'end']);
    await fgt.executeCommand('execute restore config tftp etat.conf 192.168.10.50 MotDePasse2026');
    expect(await fgt.executeCommand('get system status')).toContain('Hostname: AVANT');
  });
});
