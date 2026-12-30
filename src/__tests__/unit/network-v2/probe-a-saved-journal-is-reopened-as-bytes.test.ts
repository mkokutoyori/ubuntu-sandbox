/*
 * Probe — what the opening of a saved topology does with the journals of its Linux machines, and with their clock.
 *
 * Measured on 6a73db6a4 (node, three cores busy). A systemd journal is a file of 8 MB, nearly all zeros, of which a saved topology keeps a compact form;
 * the opening made of it a text of 8 million characters, measured it, turned it back into bytes: 207 ms for each Linux machine, 1.7 s for a topology of six
 * machines, 1.0 s now. The Syslog book closes on eight machines: 7 s, 3 s now. There, the hour put back on a machine passed for a step of its clock, and
 * the timers of systemd caught up four days: apt-daily, unattended upgrades, logrotate, 1 s for a journal that the saved one then replaced.
 *
 * On 6a73db6a4 four cases fall: no conversion, no timer, the bytes given back by the disk, and the two writings of the runs of zeros (a module that did not
 * exist). Three pass on both sides, the witnesses of what must not be lost: the entries of the previous boot, a foreign journal through two saves, and the
 * inode number of a log file, by which rsyslog finds the file it follows (a first version of this change restored /var/log after the boot only, the numbers
 * were no longer put back, and the central log of the Syslog book stopped at the next rotation). The case of the timers carries its own witness: `date -s`
 * still wakes them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { bytesToFileText, fileTextToBytes } from '@/crypto/encoding';
import type { Equipment } from '@/network/equipment/Equipment';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxServiceManager } from '@/network/devices/linux/LinuxServiceManager';
import { VirtualFileSystem } from '@/network/devices/linux/VirtualFileSystem';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';

const converted = vi.hoisted(() => ({ characters: 0 }));
vi.mock('@/crypto/encoding', async (original) => {
  const real = await original<typeof import('@/crypto/encoding')>();
  return { ...real, fileTextToBytes: (text: string): Uint8Array => { converted.characters += text.length; return real.fileTextToBytes(text); } };
});

const JOURNAL_BYTES = 8 * 1024 * 1024;

function vfsOf(device: Equipment): VirtualFileSystem {
  return (device as unknown as { executor: { vfs: VirtualFileSystem } }).executor.vfs;
}

function machine(): LinuxServer {
  return createDevice('linux-server', 0, 0, 'SRV') as LinuxServer;
}

function saved(device: Equipment, moment: 'frozen' | 'timePasses'): TopologyExport {
  return JSON.parse(JSON.stringify(exportTopology('journal', new Map([[device.getId(), device]]), [], { moment }))) as TopologyExport;
}

async function reopened(topology: TopologyExport): Promise<LinuxServer> {
  const { deviceInstances, warnings } = await importTopology(topology);
  expect(warnings).toEqual([]);
  return [...deviceInstances.values()][0] as LinuxServer;
}

describe('a saved journal is reopened as bytes', () => {
  beforeEach(() => { converted.characters = 0; });

  it('opens without turning the journal into characters', async () => {
    const topology = saved(machine(), 'timePasses');
    converted.characters = 0;
    await reopened(topology);
    expect(converted.characters).toBeGreaterThan(0);
    expect(converted.characters).toBeLessThan(JOURNAL_BYTES / 4);
  });

  it('puts the clock of a machine back without waking its timers', async () => {
    const device = machine();
    device._setSystemClock(device.getSystemClockMs() + 3 * 24 * 3_600_000);
    const topology = saved(device, 'frozen');
    expect(topology.devices[0].clockOffsetMs).toBeGreaterThan(0);
    const woken = vi.spyOn(LinuxServiceManager.prototype, 'rearmTimers');
    const again = await reopened(topology);
    expect(woken).not.toHaveBeenCalled();
    expect(Math.abs(again.getSystemClockMs() - device.getSystemClockMs())).toBeLessThan(60_000);
    await again.executeCommand('sudo date -s "2031-01-01 00:00:00"');
    expect(woken).toHaveBeenCalled();
    woken.mockRestore();
  });

  it.each(['frozen', 'timePasses'] as const)('keeps the inode number of a log file, which rsyslog follows it by (%s)', async (moment) => {
    const device = machine();
    await device.executeCommand('echo premiere | sudo tee /var/log/suivi.log');
    const before = (await device.executeCommand('stat -c %i /var/log/suivi.log')).trim();
    const again = await reopened(saved(device, moment));
    expect(before).toMatch(/^\d+$/);
    expect((await again.executeCommand('stat -c %i /var/log/suivi.log; cat /var/log/suivi.log')).trim()).toBe(`${before}\npremiere`);
  });

  it('gives the bytes of the live journal without a detour by its text', async () => {
    const device = machine();
    const path = (await device.executeCommand('ls /var/log/journal/*/system.journal')).trim();
    const read = vi.fn(() => { throw new Error('read as text'); });
    const node = vfsOf(device).resolveInode(path) as { content: string };
    const bytes = vfsOf(device).readBytesAt(path, 0, Infinity) as Uint8Array;
    expect(bytes.length).toBe(JOURNAL_BYTES);
    expect(node.content).toBe(bytesToFileText(bytes));
    Object.defineProperty(node, 'content', { get: read, configurable: true });
    expect(vfsOf(device).readBytesAt(path, 0, 8)).toEqual(fileTextToBytes('LPKSHHRH'));
    expect(read).not.toHaveBeenCalled();
  });

  it('writes the runs of zeros the same way from a text and from bytes', async () => {
    const { bytesWithNulRuns, bytesWithoutNulRuns, withNulRuns, withoutNulRuns } = await import('@/network/core/nulRuns');
    const samples = [[], [0], [65], [0, 0, 0, 0, 0, 0, 0, 0, 0], [65, 0, 0, 0xc3, 0xa9, 0, 0xff, 0xfe, 0, 0, 0, 0, 0, 0x31, 0x3b], [...Array(4_099).fill(0), 7, ...Array(13).fill(0)]];
    for (const sample of samples) {
      const bytes = Uint8Array.from(sample);
      const text = bytesToFileText(bytes);
      expect({ text: bytesToFileText(bytesWithNulRuns(bytes)), bytes: bytes.length }).toEqual(withNulRuns(text));
      const expanded = bytesWithoutNulRuns(fileTextToBytes(withNulRuns(text).text));
      expect(expanded.length).toBe(bytes.length);
      expect(expanded.read()).toEqual(bytes);
      expect(withoutNulRuns(withNulRuns(text).text)).toEqual({ text, bytes: bytes.length });
    }
  });

  it('keeps the entries of the boot that was saved', async () => {
    const device = machine();
    await device.executeCommand('logger -t livraison "palette 42 recue"');
    const again = await reopened(saved(device, 'timePasses'));
    expect(await again.executeCommand('sudo journalctl -t livraison -o cat')).toBe('palette 42 recue');
    expect((await again.executeCommand('sudo journalctl --list-boots')).trim().split('\n')).toHaveLength(2);
  });

  it('keeps a journal of another machine through two saves', async () => {
    const device = machine();
    const foreign = '/var/log/journal/0123456789abcdef0123456789abcdef/system.journal';
    await device.executeCommand('sudo mkdir -p /var/log/journal/0123456789abcdef0123456789abcdef');
    await device.executeCommand(`sudo sh -c "cp /var/log/journal/*/system.journal /tmp/j && cp /tmp/j ${foreign}"`);
    const sum = (await device.executeCommand(`sudo md5sum ${foreign}`)).split(' ')[0];
    expect(sum).toMatch(/^[0-9a-f]{32}$/);
    const twice = await reopened(saved(await reopened(saved(device, 'timePasses')), 'timePasses'));
    expect((await twice.executeCommand(`sudo md5sum ${foreign}`)).split(' ')[0]).toBe(sum);
  });
});
