/**
 * Probe - what a topology saved then opened still does.
 *
 * Measured first, on the checkpoint labs of the Syslog book: the scheduled tasks of a Windows machine were not in the file,
 * so a script that forwarded its events every five minutes never ran again; and a Linux machine listed before its log
 * collector booted before it, was refused, and forwarded nothing for the 30 seconds of action.resumeInterval.
 * A computer that took more than a second to build a machine dated the files of its distribution one second late, and AIDE,
 * in the Linux security book, reported 137 changed files in /etc.
 *
 * Discrimination (run on the parent commit): "a scheduled task", "a missed one-shot task", "a modified file", "the dates of
 * the distribution" and both "forwards at once" cases fall. "forwards before the save" is the witness that the lab itself forwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __setDefaultScheduler, RealTimeScheduler, VirtualTimeScheduler } from '@/events/Scheduler';
import { createDevice } from '@/network';
import type { DeviceType } from '@/network/core/types';
import type { Equipment } from '@/network/equipment/Equipment';
import { WindowsPC } from '@/network/devices/WindowsPC';
import { useNetworkStore } from '@/store/networkStore';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const MINUTE = 60_000;
let clock: VirtualTimeScheduler;

const type = async (device: Equipment, ...lines: string[]): Promise<string> => {
  let output = '';
  for (const line of lines) output = String(await (device as Equipment & { executeCommand(line: string): Promise<string> }).executeCommand(line));
  return output;
};

const reopened = async (moment: 'frozen' | 'timePasses', closedForMs = 0): Promise<Map<string, Equipment>> => {
  const { deviceInstances, connections } = useNetworkStore.getState();
  const saved = JSON.stringify(exportTopology('lab', deviceInstances, connections, { moment }));
  clock.advance(closedForMs);
  const opened = await importTopology(JSON.parse(saved));
  expect(opened.warnings).toEqual([]);
  return new Map([...opened.deviceInstances.values()].map((device) => [device.getName(), device]));
};

const add = (kind: DeviceType, name: string): Equipment => {
  const { id } = useNetworkStore.getState().addDevice(kind, 0, 0);
  useNetworkStore.getState().updateDevice(id, { name });
  const device = useNetworkStore.getState().deviceInstances.get(id)!;
  device.setHostname(name);
  if (!device.getIsPoweredOn()) device.powerOn();
  return device;
};

beforeEach(() => {
  clock = new VirtualTimeScheduler();
  clock.setEpochOrigin(Date.UTC(2027, 0, 4, 8, 5));
  __setDefaultScheduler(clock);
  restoreProductionDefaults();
  useNetworkStore.getState().clearAll();
});

describe('a Windows machine', () => {
  const task = (device: Equipment) => (device as WindowsPC).scheduledTasks.get('relais');

  it.each(['frozen', 'timePasses'] as const)('keeps a scheduled task and its next run (%s)', async (moment) => {
    const windows = add('windows-server', 'WIN');
    await type(windows, 'schtasks /create /tn Relais /tr "cmd.exe /c ver" /sc minute /mo 5');
    clock.advance(11 * MINUTE);
    const before = task(windows)!;
    const after = (await reopened(moment)).get('WIN')!;
    expect(task(after)).toMatchObject({ taskName: 'Relais', command: before.command, intervalMs: 5 * MINUTE });
    expect(task(after)!.runAt!.getTime()).toBe(before.runAt!.getTime());
    const lastRun = task(after)!.lastRunTime!.getTime();
    clock.advance(6 * MINUTE);
    expect(task(after)!.lastRunTime!.getTime()).toBeGreaterThan(lastRun);
  });

  it('counts a missed one-shot task and does not run it late', async () => {
    const windows = add('windows-server', 'WIN');
    await type(windows, 'schtasks /create /tn Relais /tr "cmd.exe /c ver" /sc once /st 08:30');
    expect(task(windows)!.runAt).toBeDefined();
    const after = (await reopened('timePasses', 60 * MINUTE)).get('WIN')!;
    expect(task(after)).toMatchObject({ runAt: undefined, missedRuns: 1 });
  });

  it('keeps the date of a modified file', async () => {
    const windows = add('windows-server', 'WIN') as WindowsPC;
    await type(windows, 'echo un > C:\\un.txt');
    const written = windows.getFileSystem().resolve('C:\\un.txt')!.mtime.getTime();
    const after = (await reopened('timePasses', 60 * MINUTE)).get('WIN') as WindowsPC;
    expect(after.getFileSystem().resolve('C:\\un.txt')!.mtime.getTime()).toBe(written);
  });
});

describe('a Linux machine that comes before its collector', () => {
  const lab = async (action: string): Promise<{ client: Equipment; collector: Equipment }> => {
    const client = add('linux-server', 'client');
    const collector = add('linux-server', 'collector');
    const [from, to] = [client, collector].map((device) => device.getPorts()[0].getName());
    useNetworkStore.getState().addConnection(client.getId(), from, collector.getId(), to);
    await type(client, `ip addr add 10.0.0.1/24 dev ${from}`, `ip link set ${from} up`);
    await type(collector, `ip addr add 10.0.0.2/24 dev ${to}`, `ip link set ${to} up`,
      `printf 'module(load="imtcp")\\ninput(type="imtcp" port="514")\\n' > /etc/rsyslog.d/10-in.conf`, 'systemctl restart rsyslog');
    await type(client, `echo '*.* action(type="omfwd" target="10.0.0.2" port="514" protocol="tcp" ${action})' > /etc/rsyslog.d/90-out.conf`, 'systemctl restart rsyslog');
    return { client, collector };
  };

  it('forwards before the save', async () => {
    const { client, collector } = await lab('');
    await type(client, 'logger MARK-avant');
    clock.advance(1_000);
    expect(await type(collector, 'grep -c MARK-avant /var/log/syslog')).toContain('1');
  });

  it.each(['', 'queue.type="LinkedList" action.resumeRetryCount="-1"'])('forwards at once after the opening (%s)', async (action) => {
    await lab(action);
    clock.advance(1_000);
    const devices = await reopened('frozen');
    await type(devices.get('client')!, 'logger MARK-apres');
    clock.advance(1_000);
    expect(await type(devices.get('collector')!, 'grep -c MARK-apres /var/log/syslog')).toContain('1');
  });
});

describe('a computer slow to build the machines', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it('keeps the dates of the files of the distribution', async () => {
    const dates = "find /etc -type f -printf '%p %T@\\n' | sort";
    const before = await type(add('linux-server', 'SRV'), dates);
    const { deviceInstances, connections } = useNetworkStore.getState();
    const saved = JSON.stringify(exportTopology('lab', deviceInstances, connections, { moment: 'frozen' }));
    let wall = Date.UTC(2027, 5, 1);
    vi.spyOn(Date, 'now').mockImplementation(() => (wall += 50));
    __setDefaultScheduler(new RealTimeScheduler());
    const opened = await importTopology(JSON.parse(saved));
    expect(before.split('\n').length).toBeGreaterThan(100);
    expect(await type([...opened.deviceInstances.values()][0], dates)).toBe(before);
  });
});
