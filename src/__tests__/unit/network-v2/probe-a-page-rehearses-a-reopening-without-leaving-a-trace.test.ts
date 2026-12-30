/*
 * Probe — the page saves and reopens one machine of each common type, and builds the factory database of Oracle, in its idle time. Measured in Chromium
 * (production build, cpu/1, first opening of the page), daadea56f then this commit: lab 36 of the Linux book 1 590-1 900 ms, 1 307-1 367; lab 34 of the
 * Windows book 1 270-1 480, 1 056-1 159; chapter 30 of the Oracle book 2 150, 1 483-1 580.
 *
 * On daadea56f the module has neither rehearseSave, rehearseReopening nor rehearseFactoryDatabase: the nine cases of the first group fall. The two others
 * pass on both sides: base64 is decoded four characters at a time and must give the bytes Buffer gives and refuse what it refused, and the supplied objects of
 * the dictionary, whose date is now written once per reading, must keep it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import '@/network/devices/platforms/allPlatforms';
import { loadOraclePlatform } from '@/adapters/oracle/OraclePlatform';
import { base64ToBytes } from '@/crypto/encoding';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { Logger } from '@/network/core/Logger';
import { MACAddress, type DeviceType } from '@/network/core/types';
import { createDevice } from '@/network/devices/deviceFactoryCore';
import { factoryUnitsOf } from '@/network/devices/linux/systemd/RestoredBoot';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, rehearseReopening, rehearseSave } from '@/store/topologySerializer';

const REHEARSED: readonly DeviceType[] = ['linux-pc', 'linux-server', 'windows-pc', 'windows-server', 'router-cisco', 'switch-cisco'];

const registered = (): string[] => EquipmentRegistry.getInstance().getAll().map((device) => device.getId());
const macNumber = (): number => MACAddress.generate().getOctets().reduce((number, octet) => number * 256 + octet, 0);

describe('a page rehearses a reopening without leaving a trace', () => {
  it.each(REHEARSED)('%s is saved as a device of a topology, then reopened, and nothing of it stays', (type) => {
    const scheduler = new VirtualTimeScheduler();
    __setDefaultScheduler(scheduler);
    const open = createDevice('linux-pc', 0, 0);
    const devices = registered();
    const logs = Logger.getLogs().length;
    const tasks = scheduler.pendingCount();
    const mac = macNumber();

    const saved = rehearseSave(type);
    rehearseReopening(saved);

    expect(saved.type).toBe(type);
    expect(macNumber()).toBe(mac + 1);
    expect(registered()).toEqual(devices);
    expect(devices).toContain(open.getId());
    expect(Logger.getLogs().length).toBe(logs);
    expect(tasks).toBeGreaterThan(0);
    expect(scheduler.pendingCount()).toBe(tasks);
  });

  it('leaves the machines already on the canvas as they were', async () => {
    const pc = createDevice('linux-pc', 0, 0) as ReturnType<typeof createDevice> & { executeCommand(line: string): Promise<string> };
    await pc.executeCommand('echo kept > ~/note; mkdir ~/work');
    const files = (): unknown => exportTopology('atelier', new Map([[pc.getId(), pc]]), []).devices[0].files;
    const before = JSON.stringify(files());
    expect(before).toContain('/note');
    for (const type of ['linux-pc', 'windows-pc'] as const) rehearseReopening(rehearseSave(type));
    expect(JSON.stringify(files())).toBe(before);
    expect((await pc.executeCommand('cat ~/note; ls -d ~/work')).trim()).toMatch(/^kept\n\/home\/\w+\/work$/);
  });

  it('teaches the units a Linux server starts from its image, so that the first one of a lab starts its daemons once', () => {
    rehearseReopening(rehearseSave('linux-server'));
    expect(factoryUnitsOf('linux-server')).toContain('ssh');
  });

  it('builds the factory database step by step and registers no database', async () => {
    const platform = await loadOraclePlatform();
    const server = createDevice('linux-server', 0, 0);
    const steps = platform.rehearseFactoryDatabase();
    let taken = 0;
    while (steps.next().done !== true) taken++;
    expect(taken).toBeGreaterThanOrEqual(4);
    expect(platform.getRegisteredOracleDatabase(server.getId())).toBeUndefined();
  });
});

describe('what was made faster still answers the same', () => {
  let bytes: Uint8Array;
  beforeAll(() => { bytes = Uint8Array.from({ length: 300 }, (_, index) => (index * 73 + 11) % 256); });

  it('decodes base64 of every length, padded or not, and refuses a foreign character wherever it stands', () => {
    for (let length = 0; length <= 40; length++) {
      const text = Buffer.from(bytes.subarray(0, length)).toString('base64');
      expect(Array.from(base64ToBytes(text))).toEqual(Array.from(bytes.subarray(0, length)));
      expect(Array.from(base64ToBytes(text.replace(/=+$/, '')))).toEqual(Array.from(bytes.subarray(0, length)));
    }
    for (const foreign of ['*', ' ', '\u00e9', '\u20ac', '\uffff', '=']) {
      for (let at = 0; at < 8; at++) {
        const text = `${'QUJDREVGR0hJ'.slice(0, at)}${foreign}${'QUJDREVGR0hJ'.slice(at + 1)}`;
        expect(() => base64ToBytes(text)).toThrow(`invalid base64 character "${foreign}"`);
      }
    }
  });

  it('dates the supplied objects of the dictionary from the creation of the database', async () => {
    const { OracleDatabase } = await loadOraclePlatform();
    const database = new OracleDatabase();
    const { created, timestamp } = database.catalog.enumerateObjects().find((object) => object.name === 'DBA_TABLES')!;
    expect(timestamp).toBe(created.toISOString().slice(0, 19).replace('T', ':'));
    expect(created).toEqual(database.instance.createdAt);
  });
});
