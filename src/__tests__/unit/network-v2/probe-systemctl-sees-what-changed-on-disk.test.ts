/*
 * Probe — systemctl and the unit files that changed under it, and service(8), which is only a wrapper.
 *
 * Measured first: a unit file written a second ago was "not found" until `systemctl daemon-reload`; a unit whose file had
 * changed was restarted without a word; `is-enabled rien` answered `disabled`; `start rien` ended with 1; the templates
 * (`wg-quick@.service`) were missing from `list-unit-files`; `systemctl status` of a stopped unit went to stderr;
 * `service cron status` printed a text of its own and no init script was ever run.
 *
 * Authority: systemd v249, src/systemctl/systemctl-util.c (warn_unit_file_changed, translate_bus_error_to_exit_status),
 * systemctl-start-unit.c, systemctl-show.c, systemctl-edit.c, systemctl-enable.c, systemctl-is-enabled.c,
 * src/core/unit.c (unit_need_daemon_reload), src/core/manager.c, src/shared/install.c; init-system-helpers 1.62,
 * /usr/sbin/service.
 *
 * Discrimination (the probe run on the parent commit): 9 of the 10 cases fall. The one that passes either way is the
 * WITNESS: after daemon-reload the unit starts.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

const UNIT = '/etc/systemd/system/neuf.service';
const WARNING = "\u001b[0;1;31mWarning:\u001b[0m The unit file, source configuration file or drop-ins of neuf.service changed on disk. Run 'systemctl daemon-reload' to reload units.";
let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);
const sleeping = async (): Promise<string> => (await run('ps -eo args | grep "^/bin/sleep"')).trim();

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
  await run(`printf '[Unit]\\nDescription=N\\n[Service]\\nExecStart=/bin/sleep 100\\n[Install]\\nWantedBy=multi-user.target\\n' > ${UNIT}`);
});

describe('unit files and the disk', () => {
  it('WITNESS: after daemon-reload the unit starts', async () => {
    await run('systemctl daemon-reload; systemctl start neuf');
    expect(await sleeping()).toBe('/bin/sleep 100');
  });

  it('a unit never loaded is read from the disk, without daemon-reload', async () => {
    expect(await run('systemctl start neuf; echo $?')).toBe('0');
    expect(await sleeping()).toBe('/bin/sleep 100');
  });

  it('a running unit keeps its loaded version, and the restart says so', async () => {
    await run('export SYSTEMD_COLORS=1');
    await run(`systemctl start neuf; sed -i s/100/200/ ${UNIT}`);
    expect(await run('systemctl restart neuf')).toBe(WARNING);
    expect(await sleeping()).toBe('/bin/sleep 100');
    expect(await run('systemctl show -p NeedDaemonReload neuf')).toBe('NeedDaemonReload=yes');
    expect((await run('systemctl status neuf')).split('\n').pop()).toBe(WARNING);
    expect(await run('systemctl cat neuf')).toContain('# Warning: neuf.service changed on disk, the version systemd has loaded is outdated.');
    await run('systemctl daemon-reload');
    expect(await run('systemctl restart neuf')).toBe('');
    expect(await sleeping()).toBe('/bin/sleep 200');
  });

  it('a new drop-in counts as a change, and enable reloads by itself', async () => {
    await run('systemctl start neuf; mkdir /etc/systemd/system/neuf.service.d; printf "[Service]\\nNice=5\\n" > /etc/systemd/system/neuf.service.d/a.conf');
    expect(await run('systemctl show -p NeedDaemonReload neuf')).toBe('NeedDaemonReload=yes');
    await run('systemctl enable neuf');
    expect(await run('systemctl show -p NeedDaemonReload neuf')).toBe('NeedDaemonReload=no');
  });

  it('a unit that does not exist: the words and the exit statuses', async () => {
    expect(await run('systemctl start rien; echo $?')).toBe('Failed to start rien.service: Unit rien.service not found.\n5');
    expect(await run('systemctl enable rien; echo $?')).toBe('Failed to enable unit: Unit file rien.service does not exist.\n1');
    expect(await run('systemctl is-enabled rien; echo $?')).toBe('Failed to get unit file state for rien.service: No such file or directory\n1');
  });

  it('mask goes ahead for an absent unit', async () => {
    expect(await run('systemctl mask rien')).toBe('Unit rien.service does not exist, proceeding anyway.\nCreated symlink /etc/systemd/system/rien.service → /dev/null.');
    expect(await run('systemctl start rien; echo $?')).toBe('Failed to start rien.service: Unit rien.service is masked.\n1');
    expect(await run('systemctl unmask rien')).toBe('Removed /etc/systemd/system/rien.service.');
  });

  it('list-unit-files shows the templates; an enabled instance makes them indirect', async () => {
    expect(await run("systemctl list-unit-files 'wg-quick@*'")).toMatch(/^wg-quick@\.service disabled enabled$/m);
    await run('systemctl enable wg-quick@wg0');
    expect(await run("systemctl list-unit-files 'wg-quick@*'")).toMatch(/^wg-quick@\.service indirect enabled$/m);
    expect(await run('systemctl is-enabled wg-quick@.service wg-quick@wg0; echo $?')).toBe('indirect\nenabled\n0');
  });

  it('the status of a stopped unit is on the standard output', async () => {
    await run('systemctl stop cron');
    expect(await run('systemctl status cron 2>/dev/null | sed -n 3p')).toMatch(/^ +Active: inactive \(dead\)/);
  });
});

describe('service', () => {
  it('hands the usual verbs to systemctl', async () => {
    expect(await run('service cron status | sed -n 1p')).toBe('● cron.service - Regular background program processing daemon');
    expect(await run('service rien start')).toBe('Failed to start rien.service: Unit rien.service not found.');
  });

  it('runs the init script for the others, or says there is none', async () => {
    await run("mkdir -p /etc/init.d; printf '#!/bin/sh\\necho got \"$@\"\\n' > /etc/init.d/moi; chmod +x /etc/init.d/moi");
    expect(await run('service moi save x')).toBe('got save x');
    expect(await run('service rien save')).toBe('rien: unrecognized service');
  });
});
