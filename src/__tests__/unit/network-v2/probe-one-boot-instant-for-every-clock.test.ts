/*
 * One boot instant per Linux machine. Measured on a fresh server and after an import: `/proc/uptime` said `0.00 0.00` and `uptime -s` the
 * present, while `journalctl -o short-monotonic` dated the same lines 30 s after the start of the kernel, because LinuxLogManager kept its
 * own boot date. The saved clock was also resumed on top of the simulated waits (`sleep 600`), which counted them twice. systemd v249 reads both from the kernel (src/basic/time-util.c, `now(CLOCK_MONOTONIC)`), so they cannot differ.
 * Discriminated on the parent commit: 5 of the 8 cases fall. Pass either way: the WITNESS that the journal of a boot starts at 0, the reboot and the import of a saved lab, whose boot date was already passed to the journal.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';

let server: LinuxServer;
const run = async (machine: LinuxServer, command: string): Promise<string> => String(await machine.executeCommand(command)).trim();

async function instants(machine: LinuxServer): Promise<{ uptime: number; logged: number; boot: string; kernel: string }> {
  await run(machine, 'logger -t probe now');
  const logged = Number(/\[ *([\d.]+)\]/.exec(await run(machine, 'journalctl -b -o short-monotonic -t probe -n 1'))?.[1]);
  const uptime = Number((await run(machine, 'cat /proc/uptime')).split(' ')[0]);
  const kernel = /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/.exec(await run(machine, 'journalctl -b -o short-iso -k | head -1 | tr T " "'))?.[0] ?? '';
  return { uptime, logged, boot: await run(machine, 'uptime -s'), kernel };
}

async function reopened(moment: 'timePasses' | undefined, poweredOn = true): Promise<LinuxServer> {
  if (!poweredOn) server.powerOff();
  const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [], { moment })));
  EquipmentRegistry.resetInstance();
  return [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
}

function agree({ uptime, logged, boot, kernel }: Awaited<ReturnType<typeof instants>>): void {
  expect(Math.abs(uptime - logged)).toBeLessThan(1);
  expect(uptime).toBeGreaterThanOrEqual(3);
  expect(boot).toBe(kernel);
}

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the first kernel line of a boot is at 0', async () => {
  expect(await run(server, 'journalctl -b -o short-monotonic -k | head -1')).toMatch(/^\[ {4}0\.000000\] SRV kernel: Linux version/);
});

describe('/proc/uptime, uptime -s and the monotonic clock of the journal agree', () => {
  it('on a machine just placed', async () => { agree(await instants(server)); });

  it('after a reboot', async () => {
    server.advanceTime(60_000);
    await run(server, 'reboot');
    agree(await instants(server));
  });

  it.each([['a file of a book', undefined], ['a saved lab', 'timePasses']] as const)('after the import of %s', async (_file, moment) => {
    server.advanceTime(600_000);
    const machine = await reopened(moment);
    const measured = await instants(machine);
    agree(measured);
    expect(measured.uptime).toBeLessThan(10);
  });

  it('and the clock of a saved lab resumes where it was, without counting the time spent waiting twice', async () => {
    await run(server, 'sleep 600');
    const saved = Number(await run(server, 'date +%s'));
    expect(Number(await run(await reopened('timePasses'), 'date +%s')) - saved).toBeLessThan(60);
  });

  it('when the wall clock is stepped, which the monotonic clock ignores', async () => {
    const before = await instants(server);
    await run(server, 'timedatectl set-ntp false');
    await run(server, "date -s '+2 hours'");
    const after = await instants(server);
    expect(Math.abs(after.uptime - after.logged)).toBeLessThan(1);
    expect(after.logged - before.logged).toBeLessThan(60);
  });

  it('and a machine saved powered off stays off', async () => {
    const machine = await reopened('timePasses', false);
    expect(machine.getIsPoweredOn()).toBe(false);
    expect(machine.getLifecycle().getState()).toBe('off');
    machine.powerOn();
    agree(await instants(machine));
  });
});
