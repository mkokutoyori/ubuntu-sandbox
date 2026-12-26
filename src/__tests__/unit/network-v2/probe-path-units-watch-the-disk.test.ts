/*
 * `.path` units, ported from systemd v249: src/core/path.c (the five kinds of condition, waiting, running, the watch taken again when the service is over,
 * unit-start-limit-hit), src/core/dbus-path.c, load-fragment-gperf.gperf.in, and `systemd-run --path-property=` (src/run/run.c).
 * Measured before: the manager did not load a `.path` file ("Unit x.path not found.") and systemd-run answered "Unit type path does not support
 * transient units.".
 * Discriminated on the parent commit: 9 of the 10 cases fall. Passes either way: the WITNESS, the service the units start runs when it is started by hand.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const RUNS = 'cat /srv/runs 2>/dev/null | wc -l';

async function watch(settings: string, service = '/bin/sh -c "echo ran >> /srv/runs"'): Promise<void> {
  await run(`printf '[Unit]\\nDescription=Watch the inbox\\n[Path]\\n${settings}\\n[Install]\\nWantedBy=paths.target\\n' > /etc/systemd/system/inbox.path`);
  await run(`printf '[Service]\\nType=oneshot\\nExecStart=%s\\n' '${service}' > /etc/systemd/system/inbox.service`);
  await run('systemctl daemon-reload');
}

async function runsAfter(command: string): Promise<number> {
  await run(command);
  await run('sleep 1');
  return Number(await run(RUNS));
}

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: the triggered service runs when it is started by hand', async () => {
  await watch('PathChanged=/srv/in');
  expect(await runsAfter('systemctl start inbox.service')).toBe(1);
});

describe('a .path unit', () => {
  it('PathChanged= on a directory starts the service once per change: a new file, a write, a deletion', async () => {
    await watch('PathChanged=/srv/in\\nMakeDirectory=yes\\nDirectoryMode=0700');
    await run('systemctl start inbox.path');
    expect(await run('stat -c "%a %F" /srv/in')).toBe('700 directory');
    expect(await runsAfter('true')).toBe(0);
    expect(await runsAfter('touch /srv/in/a')).toBe(1);
    expect(await runsAfter('echo x >> /srv/in/a')).toBe(2);
    expect(await runsAfter('rm /srv/in/a')).toBe(3);
    expect(await runsAfter('touch /srv/elsewhere')).toBe(3);
  });

  it('PathModified= on a file sees its creation, its rewriting and its attributes', async () => {
    await watch('PathModified=/srv/conf');
    await run('systemctl start inbox.path');
    expect(await runsAfter('echo 1 > /srv/conf')).toBe(1);
    expect(await runsAfter('echo 2 > /srv/conf')).toBe(2);
    expect(await runsAfter('chmod 600 /srv/conf')).toBe(3);
  });

  it('DirectoryNotEmpty= waits for a file, and starts the service again as long as one stays', async () => {
    await watch('DirectoryNotEmpty=/srv/spool\\nMakeDirectory=yes', '/bin/sh -c "echo ran >> /srv/runs; rm /srv/spool/*"');
    await run('systemctl start inbox.path');
    expect(await runsAfter('true')).toBe(0);
    expect(await runsAfter('touch /srv/spool/1')).toBe(1);
    expect(await run('systemctl show inbox.path -p SubState --value')).toBe('waiting');
  });

  it('PathExistsGlob= matches a pattern', async () => {
    await watch('PathExistsGlob=/srv/*.job', '/bin/sh -c "echo ran >> /srv/runs; rm /srv/*.job"');
    await run('systemctl start inbox.path');
    expect(await runsAfter('touch /srv/a.txt')).toBe(0);
    expect(await runsAfter('touch /srv/a.job')).toBe(1);
  });

  it('stops at the start limit of the service when the condition stays true', async () => {
    await watch('PathExists=/srv/flag');
    await run('systemctl start inbox.path');
    expect(await runsAfter('touch /srv/flag')).toBe(5);
    expect(await run('systemctl show inbox.path -p ActiveState -p Result')).toBe('Result=unit-start-limit-hit\nActiveState=failed');
    expect(await run('journalctl -u inbox.path -o cat -n 1')).toBe("inbox.path: Failed with result 'unit-start-limit-hit'.");
  });

  it('is running as long as the service it triggers is', async () => {
    await watch('PathChanged=/srv/in');
    await run("printf '[Service]\\nExecStart=/bin/sleep 600\\n' > /etc/systemd/system/inbox.service; systemctl daemon-reload; systemctl start inbox.path");
    await runsAfter('touch /srv/in');
    expect(await run('systemctl status inbox.path | sed -n "3,4p"')).toMatch(/^ {5}Active: active \(running\) since .*\n {3}Triggers: ● inbox\.service$/);
    await runsAfter('systemctl stop inbox.service');
    expect(await run('systemctl show inbox.path -p SubState --value')).toBe('waiting');
  });

  it('has the properties of the Path interface and the dependencies of path_add_default_dependencies', async () => {
    await watch('PathChanged=/srv/in\\nDirectoryNotEmpty=/srv//out/');
    expect(await run('systemctl show inbox.path -p Unit,Paths,MakeDirectory,DirectoryMode')).toBe('Unit=inbox.service\nPaths=/srv/out (DirectoryNotEmpty)\nPaths=/srv/in (PathChanged)\nMakeDirectory=no\nDirectoryMode=0755');
    expect((await run('systemctl show inbox.path -p Before --value')).split(' ').sort()).toEqual(['inbox.service', 'paths.target', 'shutdown.target']);
  });

  it('without a path is refused, and enabled comes back with the machine', async () => {
    await watch('MakeDirectory=yes');
    expect(await run('systemctl start inbox.path')).toContain('Unit inbox.path has a bad unit file setting.');
    expect(await run('journalctl -u inbox.path -o cat -n 1')).toBe('inbox.path: Path unit lacks path setting. Refusing.');
    await watch('PathChanged=/srv/in\\nMakeDirectory=yes');
    expect(await run('systemctl enable inbox.path')).toBe('Created symlink /etc/systemd/system/paths.target.wants/inbox.path → /etc/systemd/system/inbox.path.');
    await run('reboot');
    expect(await runsAfter('touch /srv/in/a')).toBe(1);
  });
});

it('systemd-run --path-property= creates the pair of units', async () => {
  expect(await run("systemd-run --path-property=PathModified=/srv/conf --unit=conf /bin/sh -c 'echo ran >> /srv/runs' 2>&1")).toBe('Running path as unit: conf.path\nWill run service as unit: conf.service');
  expect(await run('tail -2 /run/systemd/transient/conf.path')).toBe('[Path]\nPathModified=/srv/conf');
  expect(await runsAfter('echo 1 > /srv/conf')).toBe(1);
  expect(await run('systemd-run --path-property=PathExists=rel /bin/true 2>&1')).toBe('Failed to start transient path unit: Path in PathExists is not absolute: rel');
});
