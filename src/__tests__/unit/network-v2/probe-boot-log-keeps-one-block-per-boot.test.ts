/*
 * Probe — /var/log/boot.log holds what each boot said, one boot after the other, and nothing the machine logged while it was running.
 *
 * Measured on 67019a8a9 while looking for what an Open costs beyond an Import of the same lab: at each boot that follows another one the simulator read the
 * whole journal again, turned every entry into a text line and wrote all the lines of systemd and of the kernel in boot.log, the timers and the sessions of
 * the days before included. On the last lab of the Windows Server book the file went from 16 lines to 1 654 at the opening, for a sixth of its time.
 *
 * Authority: plymouth 0.9.5+git20211018 (the package of Ubuntu 22.04), src/libply/ply-logger.c, PLY_LOGGER_OPEN_FLAGS is
 * O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW | O_CLOEXEC, and src/main.c opens PLYMOUTH_LOG_DIRECTORY "/boot.log" with it: the file grows by one boot.
 *
 * On 67019a8a9 four cases of seven fall: the text kept by a reboot, the lines of a running machine that enter the file at a reboot, the same two facts for
 * a topology saved then opened, and the old entries read by that opening. The three others pass on both sides: the first boot (witness), the file deleted
 * by hand that a reboot makes again, and the journal itself, which still holds every line.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '@/network/devices/platforms/linuxPlatform';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { JournalImage } from '@/network/devices/linux/journal/format/JournalImage';
import type { LinuxServer } from '@/network/devices/LinuxServer';
import type { Equipment } from '@/network/equipment/Equipment';
import { exportTopology, importTopology, type TopologyExport } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const BOOT_LOG = '/var/log/boot.log';
const RUNNING = 'Started une unite lancee en cours de route';
const LINES_OF_A_BOOT = 16;

const typed = async (device: Equipment, line: string): Promise<string> => String(await device.executeCommand(line)).trimEnd();
const bootLog = (device: Equipment): string => (device as unknown as { executor: { vfs: { readFile(path: string): string | null } } }).executor.vfs.readFile(BOOT_LOG) ?? '';
const linesOf = (text: string): string[] => text.split('\n').filter((line) => line !== '');

let machine: LinuxServer;

beforeEach(async () => {
  restoreProductionDefaults();
  machine = createDevice('linux-server', 0, 0, 'SRV-WEB') as LinuxServer;
  for (let i = 0; i < 40; i++) await typed(machine, `logger -t systemd "${RUNNING} ${i}"`);
});
afterEach(() => vi.restoreAllMocks());

describe('a machine that starts', () => {
  it('writes the lines of its boot', () => {
    const lines = linesOf(bootLog(machine));
    expect(lines).toHaveLength(LINES_OF_A_BOOT);
    expect(lines[0]).toContain('SRV-WEB kernel: Linux version');
    expect(lines.at(-1)).toContain('SRV-WEB systemd[1]: systemd ');
  });

  it('adds one boot when it starts again', async () => {
    const before = bootLog(machine);
    await typed(machine, 'sudo reboot');
    const after = bootLog(machine);
    expect(after.startsWith(before)).toBe(true);
    expect(linesOf(after)).toHaveLength(2 * LINES_OF_A_BOOT);
  });

  it('keeps out what it logged while it was running', async () => {
    await typed(machine, 'sudo reboot');
    expect(bootLog(machine)).toContain('kernel: Linux version');
    expect(bootLog(machine)).not.toContain(RUNNING);
  });

  it('makes the file again when it was deleted', async () => {
    await typed(machine, `sudo rm ${BOOT_LOG}`);
    await typed(machine, 'sudo reboot');
    expect(await typed(machine, `stat -c "%a %U %G" ${BOOT_LOG}`)).toBe('640 root adm');
    expect(bootLog(machine)).toContain('kernel: Linux version');
  });
});

describe('a machine saved then opened later', () => {
  const opened = async (): Promise<Equipment> => {
    const topology = exportTopology('boot', new Map<string, Equipment>([[machine.getId(), machine]]), [], { moment: 'timePasses' });
    return [...(await importTopology(JSON.parse(JSON.stringify(topology)) as TopologyExport)).deviceInstances.values()][0];
  };

  it('adds the boot of the opening after the ones it had', async () => {
    const after = bootLog(await opened());
    expect(after.startsWith(bootLog(machine))).toBe(true);
    expect(linesOf(after)).toHaveLength(2 * LINES_OF_A_BOOT);
    expect(after).not.toContain(RUNNING);
  });

  it('finds every line in its journal', async () => {
    const journal = await typed(await opened(), 'sudo journalctl --no-pager -t systemd');
    expect(journal.split('\n').filter((line) => line.includes(RUNNING))).toHaveLength(40);
  });

  it('is opened without reading the old entries again', async () => {
    const read = vi.spyOn(JournalImage.prototype, 'entryFields');
    const again = await opened();
    const readByTheOpening = read.mock.calls.length;
    const entries = (again as unknown as { executor: { logMgr: { journald: { records(): readonly unknown[] } } } }).executor.logMgr.journald.records().length;
    expect(readByTheOpening).toBeLessThan(entries / 2);
  });
});
