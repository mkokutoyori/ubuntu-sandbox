/*
 * systemd-run and transient units, which did not exist (`command not found`). Ported from systemd v249: src/run/run.c, src/core/dbus-manager.c
 * (StartTransientUnit), src/core/unit.c (unit_make_transient, unit_write_setting, unit_concat_strv), src/shared/bus-unit-util.c (the
 * property names each unit type takes) and src/core/service.c for Type=exec.
 * Discriminated on the parent commit: 15 of the 16 cases fall. Passes either way: the WITNESS that a unit file written by hand runs, which
 * is the machinery the transient units go through.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: a unit file written by hand runs and is journalled', async () => {
  await run("printf '[Service]\\nExecStart=/usr/bin/echo bonjour\\n' > /etc/systemd/system/main.service; systemctl daemon-reload; systemctl start main");
  expect(await run('journalctl -u main -o cat --no-pager | grep -c "^bonjour$"')).toBe('1');
});

describe('a transient service', () => {
  it('runs, is journalled under its unit, and leaves nothing behind', async () => {
    const said = await run('systemd-run echo bonjour');
    const unit = /^Running as unit: (run-r[0-9a-f]{32}\.service)$/.exec(said)?.[1];
    expect(unit).toBeDefined();
    expect(await run(`journalctl -u ${unit} -o cat --no-pager`)).toBe(`Started /usr/bin/echo bonjour.\nbonjour\n${unit}: Deactivated successfully.`);
    expect(await run('ls /run/systemd/transient')).toBe('session-1.scope');
  });

  it('is a unit like any other while it runs, with the file the manager wrote', async () => {
    expect(await run("systemd-run --unit=essai --description='Mon 100%' -E 'A=b c' -p MemoryMax=10M sleep 100")).toBe('Running as unit: essai.service');
    expect(await run('cat /run/systemd/transient/essai.service')).toBe([
      '# This is a transient unit file, created programmatically via the systemd API. Do not edit.',
      '[Unit]', 'Description=Mon 100%%', '', '[Service]', 'MemoryMax=10485760', 'Environment="A=b c"', 'ExecStart=', 'ExecStart="/usr/bin/sleep" "100"',
    ].join('\n'));
    const status = await run('systemctl status essai');
    expect(status).toContain('● essai.service - Mon 100%\n     Loaded: loaded (/run/systemd/transient/essai.service; transient)\n  Transient: yes\n     Active: active (running)');
    expect(await run('systemctl show -p UnitFileState,Transient essai')).toBe('UnitFileState=transient\nTransient=yes');
    expect(await run('systemd-run -u essai true; echo $?')).toBe('Failed to start transient service unit: Unit essai.service already exists.\n1');
    await run('systemctl stop essai');
    expect(await run('systemctl status essai')).toBe('Unit essai.service could not be found.');
  });

  it('stays when it failed, until reset-failed or with --collect', async () => {
    await run('systemd-run --unit=echoue false; systemd-run -G --unit=ramasse false');
    expect(await run('systemctl is-failed echoue')).toBe('failed');
    expect(await run('systemctl status ramasse')).toBe('Unit ramasse.service could not be found.');
    await run('systemctl reset-failed echoue');
    expect(await run('systemctl status echoue')).toBe('Unit echoue.service could not be found.');
  });
});

describe('--wait and --pipe', () => {
  it('waits, sums up and gives back the status', async () => {
    const lines = (await run("systemd-run --wait sh -c 'sleep 2; exit 3'; echo $?")).split('\n');
    expect(lines[0]).toMatch(/^Running as unit: run-u\d+\.service$/);
    expect(lines.slice(1, 3)).toEqual(['Finished with result: exit-code', 'Main processes terminated with: code=exited/status=3']);
    expect(lines[3]).toMatch(/^Service runtime: 2(\.\d+)?s$/);
    expect(lines.at(-1)).toBe('3');
  });

  it('connects the standard streams of the caller', async () => {
    expect(await run('echo salut | systemd-run -P -q tr a-z A-Z')).toBe('SALUT');
    expect(await run("systemd-run -P -q --uid=nobody -d -E X=1 sh -c 'pwd; id -un; echo $X'")).toBe('/root\nnobody\n1');
    expect(await run('systemd-run -P -q ip -br link show lo')).toMatch(/^lo +UNKNOWN/);
    expect(await run('systemd-run -P -q --unit=soi cat /proc/self/cgroup')).toBe('0::/system.slice/soi.service');
  });
});

describe('the other transient units', () => {
  it('--on-active makes a timer that starts the service once and is collected with it', async () => {
    expect(await run('systemd-run --on-active=30 --unit=tard touch /tmp/fait')).toBe('Running timer as unit: tard.timer\nWill run service as unit: tard.service');
    expect(await run('tail -n 3 /run/systemd/transient/tard.timer')).toBe('[Timer]\nOnActiveSec=30s\nRemainAfterElapse=no');
    expect(await run('systemctl list-timers --no-pager | grep -c "tard.timer.*tard.service"')).toBe('1');
    expect(await run('ls /tmp/fait')).toContain('No such file');
    await run('sleep 95');
    expect(await run('ls /tmp/fait')).toBe('/tmp/fait');
    expect(await run('ls /run/systemd/transient')).toBe('session-1.scope');
  });

  it('--scope runs the command from the shell, in a control group of its own', async () => {
    expect(await run('systemd-run --scope --unit=portee cat /proc/self/cgroup')).toBe('Running scope as unit: portee.scope\n0::/system.slice/portee.scope');
    expect(await run('journalctl -u portee.scope -o cat --no-pager')).toBe('Started /usr/bin/cat /proc/self/cgroup.\nportee.scope: Deactivated successfully.');
  });
});

describe('what is refused', () => {
  it.each([
    ['systemd-run', 'Command line to execute required.'],
    ['systemd-run zut', 'Failed to find executable zut: No such file or directory'],
    ['systemd-run -p Zut=1 true', 'Unknown assignment: Zut=1'],
    ['systemd-run -p Type=zut true', 'Failed to start transient service unit: Invalid Type setting: zut'],
    ['systemd-run --nice=99 true', 'Failed to parse nice value: 99'],
    ['systemd-run --wait --on-active=1 true', '--wait may not be combined with path, socket or timer operations.'],
  ])('%s', async (command, answer) => {
    expect(await run(`${command}; echo $?`)).toBe(`${answer}\n1`);
  });

  it('Type=exec fails the start job when the program could not be spawned, where Type=simple does not', async () => {
    expect(await run('systemd-run -q -p Type=exec -p User=personne true; echo $?')).toMatch(/^Job for run-r\w+\.service failed because the control process exited with error code\.\n.*\n1$/);
    expect(await run('systemd-run -q -p User=personne true; echo $?')).toBe('0');
  });

  it('an unprivileged user needs manage-units', async () => {
    await run('useradd -m carol');
    expect(await run("su carol -c 'systemd-run --no-ask-password true'; echo $?")).toBe('Failed to start transient service unit: Interactive authentication required.\n1');
  });
});
