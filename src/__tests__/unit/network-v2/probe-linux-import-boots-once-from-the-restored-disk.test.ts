/*
 * A Linux machine reopened from a saved lab boots ONCE, from the disk it was given.
 *
 * Measured on the Brulerie lab of the Syslog book (SRV-WEB, `journalctl -b -o short-monotonic` right after the Import button):
 * the kernel and systemd boot lines carried the host name `localhost`, the next ones the device name `SRV-WEB`, the last ones
 * the restored name `srv-web`; the creation of the `syslog` account by the rsyslog package (groupadd, useradd, chage, usermod)
 * was logged as an event of this boot; and the import replayed restarts in front of the reader: nginx started, stopped and
 * started again, ssh received signal 15, chronyd exited and started, rsyslog exited on signal 15 and started under a new pid.
 * The machine was built before its disk was restored, then the importer restarted, one by one, the daemons whose files it had
 * just written back.
 *
 * The importer now powers the machine on from the restored disk: every unit running at that point is stopped, the journal, the
 * kernel ring and the text logs of /var/log (which the export does not carry) start empty, the boot is recorded under the
 * restored host name, the links that have carrier are announced, and the units are started once, reading the restored files.
 *
 * Added later: labs saved while oneshot jobs passed for daemons made the import start them (upgrade of openssh-server included).
 * That case falls when `endsByItself` is taken out of the importer.
 *
 * Discriminated with git stash of src/network and src/store, the probe kept: 5 of the 10 cases fall (host name in the
 * journal, host name in /var/log/syslog, no restart replayed, one start per daemon, no package provisioning). Pass either way:
 * the WITNESS (the lab writes local3 to its own file before the export, so the lab itself is sound); the restored rsyslog
 * rule is in effect after the reopening (what the old per-daemon restart was for, kept); a unit the lab stopped stays stopped
 * and one it left running runs; live iptables rules survive the boot; the link is announced exactly once.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { buildConnection, type Connection } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

beforeEach(() => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

async function build() {
  const web = new LinuxServer('linux-server', 'SRV-WEB');
  const peer = new LinuxServer('linux-server', 'PEER');
  const connections = [buildConnection(web, 'eth0', peer, 'eth0', 'ethernet')].filter((c): c is Connection => c !== null);
  await web.executeCommand('sudo hostnamectl set-hostname srv-web');
  await web.executeCommand('sudo ip addr add 192.168.50.20/24 dev eth0');
  await web.executeCommand("echo 'local3.* /var/log/local3.log' | sudo tee /etc/rsyslog.d/10-local3.conf");
  await web.executeCommand('sudo systemctl restart rsyslog');
  await web.executeCommand('sudo systemctl stop cron');
  await web.executeCommand('sudo iptables -A INPUT -p tcp --dport 2222 -j DROP');
  const devices = new Map<string, Equipment>([web, peer].map((d) => [d.getId(), d as Equipment]));
  return { web, devices, connections };
}

async function reopened(edit: (saved: { devices: { name: string; linuxServices?: unknown[] }[] }) => void = () => undefined): Promise<LinuxServer> {
  const lab = await build();
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', lab.devices, lab.connections)));
  edit(saved);
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter();
  const imported = await importTopology(saved);
  return [...imported.deviceInstances.values()].find((d) => d.getName() === 'SRV-WEB') as LinuxServer;
}

function hostNamesOf(text: string): Set<string> {
  return new Set(text.split('\n').map((line) => /^\w{3} [ \d]\d \d\d:\d\d:\d\d (\S+) /.exec(line)?.[1]).filter((name): name is string => name !== undefined));
}

function count(text: string, pattern: RegExp): number {
  return text.split('\n').filter((line) => pattern.test(line)).length;
}

describe('a reopened Linux machine boots once from its restored disk', () => {
  it('WITNESS: before the export, the lab writes local3 to its own file', async () => {
    const { web } = await build();
    await web.executeCommand('logger -p local3.info before-export');
    expect(await web.executeCommand('cat /var/log/local3.log')).toContain('before-export');
  });

  it('every line of the boot journal carries the restored host name', async () => {
    const web = await reopened();
    expect([...hostNamesOf(await web.executeCommand('journalctl -b -o short --no-pager'))]).toEqual(['srv-web']);
  });

  it('/var/log/syslog names the host the same way', async () => {
    const web = await reopened();
    expect([...hostNamesOf(await web.executeCommand('cat /var/log/syslog'))]).toEqual(['srv-web']);
  });

  it('the import replays no restart: nothing stops in the boot journal', async () => {
    const web = await reopened();
    expect(await web.executeCommand('journalctl -b -o short --no-pager')).not.toMatch(/Stopping |Stopped |Received signal 15|exiting on signal|chronyd exiting/);
  });

  it('each daemon announces its start once', async () => {
    const journal = await (await reopened()).executeCommand('journalctl -b -o short --no-pager');
    expect([
      count(journal, /chronyd version 4\.5 starting/),
      count(journal, /swVersion="[^"]+" x-pid="\d+" x-info="[^"]+"\] start$/),
      count(journal, /sshd\[\d+\]: Server listening on 0\.0\.0\.0 port 22\./),
    ]).toEqual([1, 1, 1]);
  });

  it('the provisioning of the syslog account is not an event of this boot', async () => {
    const web = await reopened();
    expect(await web.executeCommand('journalctl -b -o short --no-pager')).not.toMatch(/(groupadd|useradd|usermod|chage)\[\d+\]/);
  });

  it('a restored rsyslog rule is in effect after the reopening', async () => {
    const web = await reopened();
    await web.executeCommand('logger -p local3.info after-reopen');
    expect(await web.executeCommand('cat /var/log/local3.log')).toContain('after-reopen');
  });

  it('a unit the lab stopped stays stopped, one it left running runs', async () => {
    const web = await reopened();
    expect([await web.executeCommand('systemctl is-active cron'), await web.executeCommand('systemctl is-active ssh')]).toEqual(['inactive', 'active']);
  });

  it('a job an old lab saved as running is not started at the import: it ends by itself', async () => {
    const web = await reopened((saved) => {
      for (const device of saved.devices) device.linuxServices = [...(device.linuxServices ?? []), { name: 'apt-daily-upgrade', enabled: 'static', active: true }];
    });
    expect(await web.executeCommand('journalctl -b -o cat --no-pager')).not.toContain('Starting Daily apt upgrade');
  });

  it('live iptables rules survive the boot', async () => {
    const web = await reopened();
    expect(await web.executeCommand('sudo iptables -S INPUT')).toContain('-A INPUT -p tcp -m tcp --dport 2222 -j DROP');
  });

  it('the link is announced exactly once', async () => {
    const journal = await (await reopened()).executeCommand('journalctl -b -o short --no-pager');
    expect(count(journal, /eth0: Gained carrier/)).toBe(1);
  });
});
