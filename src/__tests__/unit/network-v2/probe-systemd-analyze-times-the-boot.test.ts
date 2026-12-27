/*
 * Probe: a boot takes time, and systemd-analyze says which unit took it (time, blame, critical-chain, plot, unit-files).
 *
 * Measured first: every unit entered `active` at the instant the boot ended, journalctl gave its lines another instant, UserspaceTimestamp and FinishTimestamp were the instant of the power-on and
 * these verbs answered `Unknown command verb`.
 *
 * Authority: systemd v249 src/analyze/analyze.c (pretty_boot_time, analyze_blame, list_dependencies_one, analyze_plot, do_unit_files), src/basic/unit-file.c (unit_file_build_name_map),
 * src/core/manager.c (manager_notify_finished). A unit of Type=notify, dbus, forking or oneshot is activating while its programs are read from the disk, at the rate `hdparm -t` prints for it; a unit
 * of Type=simple is active once forked, as service.c says. No capture gives the durations of a real jammy, so the probe pins relations between them and never a figure.
 *
 * Discrimination (the probe run on the parent commit): 10 of the 12 cases fall. Passing either way: the WITNESS, and "a unit starts once those it comes after
 * are done" (one instant satisfies it).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (line: string): Promise<string> => (await server.executeCommand(line)).replace(/\n$/, '');
const stamp = async (name: string, unit = ''): Promise<number> => Number(await run(`systemctl show -p ${name} --value ${unit}`));
const millis = (text: string): number => (text.endsWith('ms') ? Number.parseFloat(text) : Number.parseFloat(text) * 1000);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('a boot that takes time', () => {
  it('WITNESS: the units of the boot are active', async () => {
    expect(await run('systemctl is-active ssh cron multi-user.target')).toBe('active\nactive\nactive');
  });

  it('a unit waits for its program to be read, a simple one does not', async () => {
    expect(await stamp('ActiveEnterTimestampMonotonic', 'ssh')).toBeGreaterThan(await stamp('InactiveExitTimestampMonotonic', 'ssh'));
    expect(await stamp('ActiveEnterTimestampMonotonic', 'cron')).toBe(await stamp('InactiveExitTimestampMonotonic', 'cron'));
  });

  it('a unit starts once those it comes after are done', async () => {
    expect(await stamp('InactiveExitTimestampMonotonic', 'systemd-resolved')).toBeGreaterThanOrEqual(await stamp('ActiveEnterTimestampMonotonic', 'systemd-networkd'));
    expect(await stamp('ActiveEnterTimestampMonotonic', 'multi-user.target')).toBeGreaterThanOrEqual(await stamp('ActiveEnterTimestampMonotonic', 'ssh'));
  });

  it('the kernel, the userspace and the end of the boot follow each other', async () => {
    const [kernel, userspace, finish] = [await stamp('KernelTimestampMonotonic'), await stamp('UserspaceTimestampMonotonic'), await stamp('FinishTimestampMonotonic')];
    expect(kernel).toBe(0);
    expect(userspace).toBeGreaterThan(0);
    expect(finish).toBeGreaterThan(userspace);
  });

  it('the journal dates a unit as systemctl does, and ends with the line of the startup', async () => {
    await run('reboot');
    const line = await run('journalctl -b -u ssh -o short-monotonic --no-pager | grep "Started OpenBSD"');
    const journalled = Number(/\[\s*([\d.]+)\]/.exec(line)?.[1]) * 1000;
    expect(Math.abs(journalled - await stamp('ActiveEnterTimestampMonotonic', 'ssh') / 1000)).toBeLessThan(50);
    expect(await run('journalctl -b -o cat --no-pager | grep "Startup finished"')).toMatch(/^Startup finished in \S+ \(kernel\) \+ \S+ \(userspace\) = \S+\.$/);
  });
});

describe('systemd-analyze', () => {
  it('time, the default verb', async () => {
    const said = await run('systemd-analyze');
    expect(said).toMatch(/^Startup finished in \S+ \(kernel\) \+ \S+ \(userspace\) = \S+ \nmulti-user\.target reached after \S+ in userspace$/);
    expect(await run('systemd-analyze time')).toBe(said);
    const [kernel, userspace, total] = [.../ (\S+) \(kernel\) \+ (\S+) \(userspace\) = (\S+) /.exec(said)!.slice(1).map(millis)];
    expect(Math.abs(kernel + userspace - total)).toBeLessThan(3);
  });

  it('blame sorts the units that took time, the longest first', async () => {
    const rows = (await run('systemd-analyze blame')).split('\n').map((row) => row.trim().split(' '));
    const times = rows.map(([time]) => millis(time));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const names = rows.map(([, name]) => name);
    expect(names).toContain('ssh.service');
    expect(names).not.toContain('cron.service');
    expect(names).not.toContain('multi-user.target');
  });

  it('critical-chain climbs from the default target', async () => {
    const lines = (await run('systemd-analyze critical-chain')).split('\n');
    expect(lines.slice(0, 3)).toEqual(['The time when unit became active or started is printed after the "@" character.', 'The time the unit took to start is printed after the "+" character.', '']);
    expect(lines[3]).toMatch(/^multi-user\.target @\d/);
    expect(lines[4]).toMatch(/^└─\S+\.service @\S+ \+\S+$/);
    expect(await run('systemd-analyze critical-chain ssh.service | sed -n 4p')).toMatch(/^ssh\.service \+\S+$/);
  });

  it('--fuzz adds the units that finished a little earlier', async () => {
    const siblings = async (option: string): Promise<number> => (await run(`systemd-analyze critical-chain ${option} ssh.service`)).split('\n').filter((line) => /^[├└]/.test(line)).length;
    expect(await siblings('--fuzz=10s')).toBeGreaterThan(await siblings(''));
  });

  it('plot draws a bar per unit', async () => {
    const drawing = await run('systemd-analyze plot');
    expect(drawing).toMatch(/^<\?xml version="1\.0" standalone="no"\?>\n<!DOCTYPE svg PUBLIC/);
    expect(drawing).toMatch(/<rect class="activating" x="[\d.]+" y="[\d.]+" width="[1-9]\d*\.\d{3}|<rect class="activating" x="[\d.]+" y="[\d.]+" width="0\.[^0]/);
    expect(drawing).toMatch(/>ssh\.service \(\d+ms\)<\/text>/);
    expect(drawing).toContain('Ubuntu 22.04');
    expect(drawing.endsWith('</svg>')).toBe(true);
  });

  it('unit-files maps the names to the files and the files to the names', async () => {
    const map = await run("systemd-analyze unit-files 'nfs-*server*'");
    expect(map).toContain('ids: nfs-kernel-server.service → nfs-server.service');
    expect(map).toContain('ids: nfs-server.service → /lib/systemd/system/nfs-server.service');
    expect(map).toMatch(/^aliases: nfs-server\.service ← .*nfs-kernel-server\.service/m);
  });

  it('refuses the arguments these verbs do not take', async () => {
    expect(await run('systemd-analyze blame ssh 2>&1')).toBe('Too many arguments.');
  });
});
