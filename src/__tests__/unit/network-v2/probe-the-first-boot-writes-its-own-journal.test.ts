/**
 * Probe - the journal of a machine that has just been created.
 *
 * Measured first on a new linux-server: journalctl named the machine "localhost" where /var/log/syslog gave its name, the
 * boot announced five services written in advance (cron, ssh, ...) and none of the others, and systemd-logind[456] was a
 * process ps did not know. After a reboot each unit announced itself.
 *
 * Authority: the lines a reboot of the same machine writes; Ubuntu 22.04 /etc/rsyslog.d/50-default.conf for what syslog leaves
 * to auth.log.
 *
 * Discrimination (run on the parent commit): "its name", "every running service" and "the process of logind" fall. "leaves
 * the authentication to auth.log" and "names nothing twice" pass either way: the first is the witness, the second guards the fix.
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

  it('leaves the authentication to auth.log', async () => {
    expect(await run('grep -c "Server listening" /var/log/auth.log')).toEqual(['2']);
    expect(await run('grep -c "Server listening" /var/log/syslog')).toEqual(['0']);
  });

  it('names nothing twice', async () => {
    const lines = (await run('journalctl --no-pager -o cat -t systemd')).filter((line) => /^(Started|Reached)/.test(line));
    expect(new Set(lines).size).toBe(lines.length);
  });
});
