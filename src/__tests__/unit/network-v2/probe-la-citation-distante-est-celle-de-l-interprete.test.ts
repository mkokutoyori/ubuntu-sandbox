/*
 * `ssh hote mot mot` envoie les mots separes par un blanc, sans aucune citation : ssh.c d'OpenSSH 8.9p1 (`sshbuf_putf(command,
 * "%s%s", i ? " " : "", av[i])`). Cette sonde fixait l'inverse : le client re-citait les mots a espaces, avec le guillemet vers
 * `cmd.exe` et l'apostrophe vers un shell POSIX. Qui veut qu'une citation arrive en face la protege, comme sur une vraie machine.
 *
 * Contre l'etat d'avant (e986026e2) : le cas « les guillemets du shell local ne voyagent pas » tombe ; les autres (la commande
 * citee en entier, vers Windows et vers Linux) sont les temoins de la porte et de la forme juste.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { GenericSwitch } from '@/network/devices/GenericSwitch';
import { Cable } from '@/network/hardware/Cable';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

const WINDOWS_IP = '10.0.0.4';
const LINUX_IP = '10.0.0.2';
const POSTE_IP = '10.0.0.1';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
});

async function laboratoire(): Promise<{ poste: LinuxPC }> {
  const poste = new LinuxPC('linux-pc', 'PC', 0, 0);
  const win = new WindowsPC('windows-pc', 'win1', 100, 0);
  const srv = new LinuxServer('linux-server', 'linux2', 200, 0);
  const sw = new GenericSwitch('switch-generic', 'SW1', 8, 0, 0);
  new Cable('c1').connect(poste.getPort('eth0')!, sw.getPorts()[0]);
  new Cable('c2').connect(win.getPorts()[0], sw.getPorts()[1]);
  new Cable('c3').connect(srv.getPort('eth0')!, sw.getPorts()[2]);

  await poste.executeCommand(`sudo ifconfig eth0 ${POSTE_IP} netmask 255.255.255.0`);
  await win.executeCommand(
    `netsh interface ip set address name="Ethernet0" static ${WINDOWS_IP} 255.255.255.0`);
  await srv.executeCommand(`sudo ifconfig eth0 ${LINUX_IP} netmask 255.255.255.0`);
  await srv.executeCommand('useradd -m alice');
  await srv.executeCommand('echo alice:alice | chpasswd');

  return { poste };
}

describe('la porte SSH vers Windows repond — le TEMOIN', () => {
  it('une commande d\'un seul mot traverse', async () => {
    const { poste } = await laboratoire();

    expect(await poste.executeCommand(`ssh User@${WINDOWS_IP} hostname`, 'user\n'))
      .toMatch(/win1/i);
  });
});

describe('une commande citee en entier arrive telle quelle a `cmd.exe`', () => {
  it('l\'argument a espaces arrive entier a PowerShell', async () => {
    const { poste } = await laboratoire();

    const sortie = await poste.executeCommand(
      `ssh User@${WINDOWS_IP} 'powershell -Command "Get-Host | Select-Object -ExpandProperty Name"'`,
      'user\n');

    expect(sortie).toMatch(/ConsoleHost|PowerShell/i);
  });

  it('et aucune apostrophe ne voyage jusqu\'au nom de commande', async () => {
    const { poste } = await laboratoire();

    const sortie = await poste.executeCommand(
      `ssh User@${WINDOWS_IP} 'powershell -Command "Get-Host | Select-Object -ExpandProperty Name"'`,
      'user\n');

    expect(sortie).not.toMatch(/is not recognized as an internal or external command/i);
  });
});

describe('vers un shell POSIX', () => {
  it('les guillemets du shell local ne voyagent pas', async () => {
    const { poste } = await laboratoire();

    expect(await poste.executeCommand(`ssh alice@${LINUX_IP} bash -c "echo bonjour"`, 'alice\n')).not.toMatch(/bonjour/);
  });

  it('une commande citee en entier garde les siens', async () => {
    const { poste } = await laboratoire();

    expect(await poste.executeCommand(
      `ssh alice@${LINUX_IP} "bash -lc 'echo bonjour du serveur'"`, 'alice\n'))
      .toMatch(/bonjour du serveur/);
  });

  it('un mot UNIQUE voyage verbatim', async () => {
    const { poste } = await laboratoire();

    expect(await poste.executeCommand(`ssh alice@${LINUX_IP} "uname -s"`, 'alice\n'))
      .toMatch(/Linux/);
  });
});
