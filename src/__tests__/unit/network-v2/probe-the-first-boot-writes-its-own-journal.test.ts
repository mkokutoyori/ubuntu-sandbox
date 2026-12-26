/**
 * Probe - the journal of a machine that has just been created.
 *
 * Measured first on a new linux-server: journalctl named the machine "localhost" where /var/log/syslog gave its name, the
 * boot announced five services written in advance (cron, ssh, ...) and none of the others, and systemd-logind[456] was a
 * process ps did not know. After a reboot each unit announced itself, but auditd started before systemd-tmpfiles-setup and
 * apparmor.service, loaded at the first boot, failed its assertion. Units started in the order of a table: ssh before the
 * network, journald after rsyslog, and the lines of systemd-journald carried no process.
 *
 * Authority: systemd v249, man/systemd.unit.xml (After=: the unit waits until the listed units have finished starting up) and
 * src/core/unit.c (unit_add_default_target_dependency: no implicit order with a unit without default dependencies); Linux v5.15,
 * security/apparmor/apparmorfs.c (.load); Ubuntu 22.04 /etc/rsyslog.d/50-default.conf for what syslog leaves to auth.log.
 *
 * Discrimination (run on the parent commit, c4660a4ab): 6 of the 8 cases fall. "leaves the authentication to auth.log" and
 * "names nothing twice" pass either way: the first is the witness, the second guards the fix.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let server: LinuxServer;
const run = async (line: string): Promise<string[]> => String(await server.executeCommand(line)).split('\n').filter((each) => each !== '');

beforeEach(() => {
  restoreProductionDefaults();
  __setDefaultScheduler(new VirtualTimeScheduler());
  server = new LinuxServer('linux-server', 'srv-neuf');
});

describe('the first boot', () => {
  it('writes its name on every line of the journal', async () => {
    const names = new Set((await run('journalctl --no-pager -o short-unix')).map((line) => line.split(' ')[1]));
    expect([...names]).toEqual(['srv-neuf']);
  });

  it('announces every running service in the journal and in syslog', async () => {
    const running = (await run('systemctl list-units --type=service --state=running --no-legend --plain')).map((line) => line.split(/\s+/)[0]);
    expect(running.length).toBeGreaterThan(8);
    const syslog = (await run('cat /var/log/syslog')).join('\n');
    for (const unit of running) {
      const [description] = await run(`systemctl show -P Description ${unit}`);
      expect((await run(`journalctl --no-pager -u ${unit}`)).join('\n'), unit).toContain(`systemd[1]: Started ${description}.`);
      expect(syslog, unit).toContain(`systemd[1]: Started ${description}.`);
    }
  });

  it('writes the seat lines from the process of logind', async () => {
    const [pid] = await run('pidof systemd-logind');
    expect(await run('grep -c "systemd-logind\\[' + pid + '\\]" /var/log/auth.log')).toEqual(['2']);
  });

  it('writes the lines of journald from its process', async () => {
    const [pid] = await run('pidof systemd-journald');
    const names = (await run('journalctl --no-pager -t systemd-journald')).map((line) => line.split(/\s+/)[4]);
    expect(names).toEqual([`systemd-journald[${pid}]:`, `systemd-journald[${pid}]:`]);
  });

  it('starts each service after the ones it is ordered after', async () => {
    const running = (await run('systemctl list-units --type=service --state=running --no-legend --plain')).map((line) => line.split(/\s+/)[0]);
    const lines = await run('journalctl --no-pager -o cat -t systemd');
    const started = async (unit: string): Promise<number> => lines.indexOf(`Started ${(await run(`systemctl show -P Description ${unit}`))[0]}.`);
    for (const unit of running) expect(await started(unit), unit).toBeGreaterThanOrEqual(0);
    const misplaced: string[] = [];
    let compared = 0;
    for (const unit of running) {
      const after = (await run(`systemctl show -P After ${unit}`)).join(' ').split(' ').filter((other) => running.includes(other));
      compared += after.length;
      for (const other of after) if (await started(other) > await started(unit)) misplaced.push(`${unit} before ${other}`);
    }
    expect(compared).toBeGreaterThan(1);
    expect(misplaced).toEqual([]);
    expect(lines.indexOf('Reached target Network.')).toBeLessThan(await started('ssh.service'));
  });

  it('tells the same story after a reboot', async () => {
    const units = async (): Promise<string[]> => (await run('journalctl -b --no-pager -o cat _PID=1')).filter((line) => !line.startsWith('systemd 249'));
    const first = await units();
    expect(first).toContain('Finished Load AppArmor profiles.');
    expect(first.indexOf('Started Journal Service.')).toBeLessThan(first.indexOf('Finished Create Volatile Files and Directories.'));
    expect(first.indexOf('Finished Create Volatile Files and Directories.')).toBeLessThan(first.indexOf('Started Security Auditing Service.'));
    await run('reboot');
    expect(await units()).toEqual(first);
  });

  it('leaves the authentication to auth.log', async () => {
    expect(await run('grep -c "Server listening" /var/log/auth.log')).toEqual(['2']);
    expect(await run('grep -c "Server listening" /var/log/syslog')).toEqual(['0']);
  });

  it('names nothing twice', async () => {
    const lines = (await run('journalctl --no-pager -o cat -t systemd')).filter((line) => /^(Started|Reached)/.test(line));
    expect(new Set(lines).size).toBe(lines.length);
  });
});
