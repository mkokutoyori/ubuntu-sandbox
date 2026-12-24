/**
 * Save then Open, as the two buttons do it (moment 'timePasses'): the logs of every machine come back
 * and the reopening is one more boot at the end of them, dated by the clock of the reopening.
 *
 * Measured before the change in the browser: /var/log and the journal restarted from the boot lines,
 * the IOS and VRP buffers, the FortiGate disk log and the Windows event logs were empty.
 *
 * On the parent tree 11 of the 12 cases fall. "the lab is sound ..." passes either way: it is the witness
 * that the marks are in the logs before the save. "a frozen moment ..." falls there only because the option
 * was a boolean named differently; the tutorials' checkpoints it protects behaved the same.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { __setDefaultScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { createDevice } from '@/network';
import type { DeviceType } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const HOUR = 3_600_000;
const LAB: ReadonlyArray<readonly [DeviceType, string]> = [
  ['linux-server', 'SRV'], ['router-cisco', 'R1'], ['switch-cisco', 'SW1'], ['windows-server', 'WIN'],
  ['firewall-fortinet', 'FGT'], ['router-huawei', 'AR1'], ['switch-huawei', 'SWH'],
];

type Lab = ReadonlyMap<string, Equipment>;

async function type(lab: Lab, name: string, ...lines: string[]): Promise<string> {
  let output = '';
  for (const line of lines) output = String(await (lab.get(name) as Equipment & { executeCommand(line: string): Promise<string> }).executeCommand(line));
  return output;
}

function byName(names: readonly string[], devices: Iterable<Equipment>): Lab {
  return new Map([...devices].map((device, index) => [names[index], device]));
}

async function work(lab: Lab): Promise<void> {
  await type(lab, 'SRV', 'logger MARK-before');
  await type(lab, 'R1', 'enable', 'configure terminal', 'logging buffered 64000', 'interface Loopback7', 'end');
  await type(lab, 'SW1', 'enable', 'configure terminal', 'logging buffered 64000', 'interface vlan 7', 'end');
  await type(lab, 'WIN', 'eventcreate /ID 77 /L APPLICATION /T INFORMATION /SO MARK /D "MARK windows"');
  await type(lab, 'FGT', 'config system global', 'set hostname FGT-EDGE', 'end');
  await type(lab, 'AR1', 'system-view', 'interface LoopBack7', 'ip address 7.7.7.7 32', 'shutdown', 'undo shutdown', 'return');
}

describe('a topology saved then opened', () => {
  let clock: VirtualTimeScheduler;
  let before: Lab;
  let after: Lab;
  let frozen: Lab;
  let savedBuffers: Record<string, string>;
  let serial: string;

  beforeAll(async () => {
    restoreProductionDefaults();
    clock = new VirtualTimeScheduler();
    __setDefaultScheduler(clock);
    const names = LAB.map(([, name]) => name);
    before = byName(names, LAB.map(([deviceType, name]) => {
      const device = createDevice(deviceType, 0, 0, name);
      if (!device.getIsPoweredOn()) device.powerOn();
      return device;
    }));
    clock.advance(60_000);
    await work(before);
    clock.advance(5_000);
    savedBuffers = {
      R1: await type(before, 'R1', 'show logging'), SW1: await type(before, 'SW1', 'show logging'), AR1: await type(before, 'AR1', 'display logbuffer'),
      SWH: await type(before, 'SWH', 'display logbuffer'),
    };
    serial = await type(before, 'FGT', 'get system status | grep Serial');
    const devices = new Map([...before.values()].map((device) => [device.getId(), device]));
    const saved = JSON.stringify(exportTopology('lab', devices, [], { moment: 'timePasses' }));
    const still = JSON.stringify(exportTopology('lab', devices, [], { moment: 'frozen' }));
    frozen = byName(names, (await importTopology(JSON.parse(still))).deviceInstances.values());
    clock.advance(3 * HOUR);
    const reopened = await importTopology(JSON.parse(saved));
    expect(reopened.warnings).toEqual([]);
    after = byName(names, reopened.deviceInstances.values());
    clock.advance(2_000);
  }, 120_000);

  it('the lab is sound: each mark was in its log before the save', async () => {
    expect(await type(before, 'SRV', 'grep -c MARK-before /var/log/syslog')).toBe('1');
    expect(savedBuffers.R1).toContain('%SYS-5-CONFIG_I');
    expect(savedBuffers.AR1).toContain('LoopBack7');
  });

  it('keeps the text logs of a Linux machine and appends the new boot', async () => {
    const syslog = (await type(after, 'SRV', 'cat /var/log/syslog')).split('\n');
    const mark = syslog.findIndex((line) => line.includes('MARK-before'));
    expect(mark).toBeGreaterThan(0);
    expect(syslog.slice(mark + 1).some((line) => line.includes('Linux version'))).toBe(true);
  });

  it('keeps the journal: the earlier boot is still there, whole and valid', async () => {
    const boots = (await type(after, 'SRV', 'journalctl --list-boots')).trim().split('\n');
    expect(boots.map((line) => line.trim().split(/\s+/)[0])).toEqual(['IDX', '-1', '0']);
    expect(await type(after, 'SRV', 'journalctl -b -1 --no-pager | grep -c MARK-before')).toBe('1');
    expect(await type(after, 'SRV', 'journalctl -b 0 --no-pager | grep -c MARK-before')).toBe('0');
    expect(await type(after, 'SRV', 'journalctl --verify')).toMatch(/^PASS: /);
  });

  it('goes on writing in the same journal', async () => {
    await type(after, 'SRV', 'logger MARK-after');
    expect((await type(after, 'SRV', 'journalctl --no-pager | grep -o "MARK-[a-z]*"')).split('\n')).toEqual(['MARK-before', 'MARK-after']);
    expect(await type(after, 'SRV', 'journalctl --verify')).toMatch(/^PASS: /);
  });

  it('dates the new boot at the reopening', async () => {
    expect(await type(after, 'SRV', 'uptime')).toMatch(/up 0 min/);
    expect((await type(after, 'SRV', 'last reboot | grep -c "system boot"')).trim()).toBe('2');
    expect(await type(after, 'SRV', 'who')).toMatch(/tty1/);
  });

  it.each(['R1', 'SW1'])('keeps the IOS buffer of %s, then says that the system restarted', async (name) => {
    const lines = (await type(after, name, 'enable', 'show logging')).split('\n');
    const old = savedBuffers[name].split('\n').filter((line) => /%[A-Z_]+-\d-/.test(line));
    expect(old.length).toBeGreaterThan(0);
    const last = lines.lastIndexOf(old[old.length - 1]);
    expect(last).toBeGreaterThan(0);
    expect(lines.slice(last).join('\n')).toContain('%SYS-5-RESTART');
  });

  it('keeps the VRP buffer, without inventing interfaces that go down', async () => {
    const messages = (text: string): string[] => text.split('\n').filter((line) => line.includes('%01'));
    expect(messages(await type(after, 'AR1', 'display logbuffer')).slice(0, messages(savedBuffers.AR1).length)).toEqual(messages(savedBuffers.AR1));
    expect(await type(after, 'AR1', 'display logbuffer')).not.toMatch(/GE0\/0\/\d, changed state to administratively down/);
  });

  it('reads the real buffer on a VRP switch', async () => {
    expect(savedBuffers.SWH).toContain('Current messages : 0');
    expect(savedBuffers.SWH).not.toContain('PORT_STATE');
  });

  it('keeps the disk log and the serial number of a FortiGate', async () => {
    await type(after, 'FGT', 'execute log filter category event');
    expect(await type(after, 'FGT', 'execute log display')).toContain('FGT-EDGE');
    expect(await type(after, 'FGT', 'get system status | grep Serial')).toBe(serial);
  });

  it('keeps the event logs of Windows and adds one boot', async () => {
    expect(await type(after, 'WIN', 'wevtutil qe Application /q:"*[System[(EventID=77)]]" /f:text')).toContain('MARK windows');
    const starts = await type(after, 'WIN', 'wevtutil qe System /q:"*[System[(EventID=6005)]]" /f:text | findstr Date');
    expect(starts.trim().split('\n')).toHaveLength(2);
  });

  it('a frozen moment comes back as it was, with no new boot', async () => {
    expect(await type(frozen, 'SRV', 'grep -c MARK-before /var/log/syslog')).toBe('1');
    expect(await type(frozen, 'SRV', 'grep -c "Linux version" /var/log/syslog')).toBe('1');
  });
});
