/**
 * A Linux machine of a reopened lab does not start daemons it is about to stop.
 *
 * Measured on the lab 36-portable-vole of the Linux security book (10 machines, 5 of them Linux
 * machines): every machine was built as a factory machine, started all its
 * units, was given its saved disk, stopped every unit, then started them again;
 * the first start took 40 % of the opening. The machines of a type now wait for
 * their disk: the units a factory machine of that type runs are noted once, and
 * the constructor leaves them to the boot from the restored disk.
 *
 * Discriminated against 65485930d: 3 cases of 11 fall there, the one that counts
 * the starts of ssh and rsyslog (two per machine there) and the two on the disk
 * of a waiting machine, a state that does not exist there. Pass either way, as non-regression:
 * the units, processes and sockets of the reopened machine (witness), the unit
 * stopped with those that are part of it, the unit left disabled, the last
 * trigger of the timers, the machine saved powered off, the file of an older
 * version, the machine added after the opening, and the audit rules taken back
 * with auditd stopped. That last one falls on 311bd7ceb: taking the rules back
 * recorded ten add_rule lines in the kernel log, which 65485930d hid only
 * because stopping every unit had just used up the printk rate limit.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import '@/network/devices/platforms/allPlatforms';
import { createDevice, resetDeviceCounters } from '@/network/devices/deviceFactoryCore';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxServiceManager } from '@/network/devices/linux/LinuxServiceManager';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { MACAddress, resetCounters, type DeviceType } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import type { Equipment } from '@/network/equipment/Equipment';

interface Internals {
  readonly executor: {
    readonly vfs: {
      listDirectory(path: string): { name: string; inode: { type: string; permissions: number; uid: number; gid: number } }[] | null;
    };
    readonly serviceMgr: LinuxServiceManager;
    readonly processMgr: { list(): { user: string; command: string }[] };
  };
}

const freshPage = (): void => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
};
beforeEach(() => { vi.restoreAllMocks(); freshPage(); });

const inside = (device: Equipment): Internals => device as unknown as Internals;
const server = (name: string, type: DeviceType = 'linux-server'): LinuxServer => createDevice(type, 0, 0, name) as LinuxServer;

function savedLab(devices: Equipment[], options: Parameters<typeof exportTopology>[3] = { moment: 'timePasses' }): TopologyExport {
  return JSON.parse(JSON.stringify(exportTopology('lab', new Map(devices.map((d) => [d.getId(), d])), [], options))) as TopologyExport;
}

async function reopen(saved: TopologyExport): Promise<LinuxServer[]> {
  freshPage();
  const { deviceInstances, warnings } = await importTopology(saved);
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()] as LinuxServer[];
}

function startsOf(unit: string): () => number {
  const spy = vi.spyOn(LinuxServiceManager.prototype as unknown as { startOne(name: string, patient: boolean): unknown }, 'startOne');
  return () => spy.mock.calls.filter(([name]) => name === unit).length;
}

function runtimeOf(device: Equipment): unknown {
  const { serviceMgr, processMgr } = inside(device).executor;
  return {
    units: serviceMgr.list().map(({ name, state, enabled }) => `${name} ${state} ${enabled}`).sort(),
    processes: processMgr.list().map(({ user, command }) => `${user} ${command}`).sort(),
    listeners: (device as LinuxServer).getSocketTable().getAll().filter(({ state }) => state === 'LISTEN')
      .map(({ protocol, localAddress, localPort, processName }) => `${protocol} ${localAddress}:${localPort} ${processName}`).sort(),
  };
}

const WRITTEN_BY_THE_BOOT = /^\/(?:run|dev|proc|sys|tmp)(?:\/|$)|^\/var\/log\/(?:syslog|auth\.log|kern\.log|audit\/audit\.log|freeradius\/radius\.log)$/;

function persistentDisk(device: Equipment, directory = ''): string[] {
  const { vfs } = inside(device).executor;
  return (vfs.listDirectory(directory || '/') ?? []).flatMap(({ name, inode }) => {
    const path = `${directory}/${name}`;
    if (name === '.' || name === '..' || WRITTEN_BY_THE_BOOT.test(path)) return [];
    const entry = `${path} ${inode.type} ${inode.permissions.toString(8)} ${inode.uid}:${inode.gid}`;
    return inode.type === 'directory' ? [entry, ...persistentDisk(device, path)] : [entry];
  }).sort();
}

describe('the daemons of a reopened Linux machine', () => {
  it('starts ssh and rsyslog once per machine', async () => {
    const saved = savedLab([server('A'), server('B')]);
    const ssh = startsOf('ssh');
    const rsyslog = startsOf('rsyslog');
    await reopen(saved);
    expect([ssh(), rsyslog()]).toEqual([2, 2]);
  });

  it('runs the units, the processes and the listeners it ran when it was saved', async () => {
    const machines = [server('A'), server('B'), server('PC', 'linux-pc')];
    const before = machines.map(runtimeOf);
    expect(JSON.stringify(before[0])).toContain('sshd');
    expect((await reopen(savedLab(machines))).map(runtimeOf)).toEqual(before);
  });

  it('keeps a stopped unit stopped, and one the lab started running', async () => {
    const web = server('WEB');
    await web.executeCommand('sudo systemctl disable --now ssh');
    await web.executeCommand('sudo systemctl stop freeradius');
    await web.executeCommand('sudo apt-get install -y nginx');
    await web.executeCommand('sudo systemctl start nginx');
    const [again] = await reopen(savedLab([web]));
    const states = await again.executeCommand('systemctl is-active ssh freeradius nginx');
    expect(states.trim().split('\n')).toEqual(['inactive', 'inactive', 'active']);
    const ports = (await again.executeCommand('sudo ss -Hltun')).split('\n').map((line) => /:(\d+)\s/.exec(line)?.[1]);
    expect([ports.includes('22'), ports.includes('1812'), ports.includes('80')]).toEqual([false, false, true]);
    expect(await again.executeCommand('sudo journalctl -b -u ssh --no-pager')).not.toContain('Server listening');
  });

  it('writes the lines of one start of sshd in the journal of the boot', async () => {
    const [again] = await reopen(savedLab([server('A')]));
    const journal = await again.executeCommand('sudo journalctl -b --no-pager');
    expect(journal.match(/sshd\[\d+\]: Server listening on 0\.0\.0\.0 port 22\./g)).toHaveLength(1);
  });

  it('keeps the last trigger of the timers', async () => {
    const pc = server('PC', 'linux-pc');
    const timers = async (machine: LinuxServer): Promise<string[]> => (await machine.executeCommand("stat -c '%n %Y' /var/lib/systemd/timers/*")).trim().split('\n');
    const before = await timers(pc);
    expect(before.length).toBeGreaterThan(3);
    expect(await timers((await reopen(savedLab([pc])))[0])).toEqual(before);
  });

  it('starts nothing on a machine saved powered off, and boots it at the power button', async () => {
    const off = server('OFF');
    off.powerOff();
    const saved = savedLab([off, server('ON')]);
    const [again] = await reopen(saved);
    expect(again.getIsPoweredOn()).toBe(false);
    expect(inside(again).executor.serviceMgr.isActive('ssh')).toBe(false);
    again.powerOn();
    expect((await again.executeCommand('systemctl is-active ssh rsyslog')).trim().split('\n')).toEqual(['active', 'active']);
  });

  it('takes back the audit rules of a machine whose auditd is stopped without a line in the kernel log', async () => {
    const watched = server('A');
    await watched.executeCommand('sudo auditctl -w /etc/hosts -p wa -k hotes');
    await watched.executeCommand('sudo service auditd stop');
    const saved = savedLab([watched, server('B')], { moment: 'frozen' });
    await reopen(saved);
    const [again] = await reopen(saved);
    expect(await again.executeCommand('sudo auditctl -l')).toContain('-w /etc/hosts -p wa -k hotes');
    expect(await again.executeCommand('systemctl is-active auditd')).toContain('inactive');
    expect(await again.executeCommand('sudo dmesg')).not.toContain('op=add_rule');
  });

  it('opens a file of an older version, which carries neither services nor inodes', async () => {
    const saved = savedLab([server('A'), server('B')]);
    for (const device of saved.devices) { delete device.linuxServices; delete device.inodes; delete device.logs; }
    const states = (await reopen(saved)).map((machine) => inside(machine).executor.serviceMgr.isActive('ssh'));
    expect(states).toEqual([true, true]);
  });

  it('starts everything on a machine added after the opening', async () => {
    const saved = savedLab([server('A')]);
    const fresh = runtimeOf(server('FRESH'));
    await reopen(saved);
    expect(runtimeOf(server('FRESH'))).toEqual(fresh);
  });
});

describe('the disk of a machine waiting for its boot', () => {
  it.each<DeviceType>(['linux-pc', 'linux-server'])('is the one of a factory %s, what the boot writes aside', async (type) => {
    const { factoryUnitsOf, withUnitsLeftToTheRestoredDisk } = await import('@/network/devices/linux/systemd/RestoredBoot');
    const factory = createDevice(type, 0, 0, 'M');
    const waiting = withUnitsLeftToTheRestoredDisk(factoryUnitsOf(type)!, () => createDevice(type, 0, 0, 'M'));
    expect(inside(waiting).executor.serviceMgr.isActive('ssh')).toBe(false);
    expect(persistentDisk(waiting)).toEqual(persistentDisk(factory));
  });
});
