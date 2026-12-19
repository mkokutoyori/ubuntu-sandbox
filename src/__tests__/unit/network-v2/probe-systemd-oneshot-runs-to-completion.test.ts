/*
 * A Type=oneshot unit runs its command to completion, as systemd 249 runs it.
 *
 * Authority: systemd v249.11.
 * - src/core/service.c `service_enter_running()`: once the start process has exited, a unit with no live main process goes
 *   to SERVICE_EXITED when RemainAfterExit= is set (ActiveState=active, SubState=exited), else it is stopped and reaches
 *   SERVICE_DEAD, whose entry logs unit.c `unit_log_success()`: "<unit>: Deactivated successfully.".
 * - src/core/service.c `service_finished_job()`: the start job of a Type=oneshot unit that completes writes "Finished %s."
 *   instead of the generic "Started %s.".
 * - src/systemctl/systemctl-show.c `print_status_info()`: an exited ExecStart= is printed "Process: PID ExecStart=ARGV
 *   (code=exited, status=0/SUCCESS)", and ExecMainPID gives "Main PID: PID (code=exited, status=0/SUCCESS)".
 *
 * Measured before the fix (git stash of src/network, linux-server): a oneshot stayed `active (running)` behind a process
 * that never ended (`ps` listed `/lib/ufw/ufw-init start quiet`), so `systemctl list-units --state=running` listed ufw,
 * apparmor, networking and netfilter-persistent; its start wrote "Started ..."; a oneshot without RemainAfterExit= stayed
 * active, so the timer that triggers it never ran it a second time; `systemctl status` printed "Process: ExecStart=..."
 * without the pid and no "Main PID" line for an exited process.
 *
 * 8 cases, 6 fall before the fix. Pass either way: the WITNESS (a Type=simple unit stays `active (running)` with its main
 * process), and `systemctl show -p SubState ufw`, which `OSService` already answered `exited`; `status` and `list-units`
 * now read that same function instead of their own table.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';

let scheduler: VirtualTimeScheduler;

beforeEach(() => {
  scheduler = new VirtualTimeScheduler();
  __setDefaultScheduler(scheduler);
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
});

const DAY_MS = 24 * 3600 * 1000;

async function unit(srv: LinuxServer, name: string, lines: string[]): Promise<void> {
  await srv.executeCommand(`printf '${lines.join('\\n')}\\n' | sudo tee /etc/systemd/system/${name}.service`);
  await srv.executeCommand('sudo systemctl daemon-reload');
}

describe('a Type=oneshot unit runs to completion (systemd 249.11)', () => {
  it('WITNESS: a Type=simple unit stays active (running) with its main process', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    await unit(srv, 'worker', ['[Unit]', 'Description=Worker', '[Service]', 'Type=simple', 'ExecStart=/usr/bin/sleep infinity']);
    await srv.executeCommand('sudo systemctl start worker');
    const status = await srv.executeCommand('systemctl status worker --no-pager | cat');
    expect(status).toContain('Active: active (running)');
    expect(status).toMatch(/Main PID: \d+ \(sleep\)/);
  });

  it('a started oneshot writes "Starting ..." then "Finished ."', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    await srv.executeCommand('sudo systemctl stop ufw');
    await srv.executeCommand('sudo systemctl start ufw');
    const journal = (await srv.executeCommand('journalctl -u ufw -o cat --no-pager')).split('\n');
    expect(journal.slice(-2)).toEqual(['Starting Uncomplicated firewall...', 'Finished Uncomplicated firewall.']);
  });

  it('RemainAfterExit=yes leaves it active (exited), with its exited process and main PID', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    const status = await srv.executeCommand('systemctl status ufw --no-pager | cat');
    expect(status).toContain('Active: active (exited)');
    const pid = /Process: (\d+) ExecStart=\/lib\/ufw\/ufw-init start quiet \(code=exited, status=0\/SUCCESS\)/.exec(status)?.[1];
    expect(pid).toBeDefined();
    expect(status).toContain(`Main PID: ${pid} (code=exited, status=0/SUCCESS)`);
  });

  it('no oneshot is listed among the running units; they are the exited ones', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    const running = await srv.executeCommand('systemctl list-units --type=service --state=running --no-pager');
    const exited = await srv.executeCommand('systemctl list-units --type=service --state=exited --no-pager');
    expect(running).not.toMatch(/^\s*(ufw|apparmor|networking|netfilter-persistent)\.service /m);
    expect(exited).toMatch(/^\s*ufw\.service\s+loaded active exited\s+Uncomplicated firewall$/m);
  });

  it('the command of a oneshot does not linger in the process table', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect(await srv.executeCommand('ps -eo args')).not.toContain('ufw-init');
  });

  it('without RemainAfterExit=, it is deactivated once its command has exited', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    await unit(srv, 'stamp', ['[Unit]', 'Description=Stamp the disk', '[Service]', 'Type=oneshot', 'ExecStart=/usr/bin/touch /tmp/stamp']);
    await srv.executeCommand('sudo systemctl start stamp');
    expect(await srv.executeCommand('journalctl -u stamp -o cat --no-pager'))
      .toBe('Starting Stamp the disk...\nstamp.service: Deactivated successfully.\nFinished Stamp the disk.');
    expect(await srv.executeCommand('systemctl is-active stamp')).toBe('inactive');
  });

  it('a timer runs its oneshot service again at every period', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    scheduler.advance(2 * DAY_MS + 3600 * 1000);
    const runs = (await srv.executeCommand('journalctl -u systemd-tmpfiles-clean -o cat --no-pager'))
      .split('\n').filter((line) => line === 'Finished Cleanup of Temporary Directories.');
    expect(runs.length).toBeGreaterThanOrEqual(3);
  });

  it('systemctl show reads the same sub-state', async () => {
    const srv = new LinuxServer('linux-server', 'SRV');
    expect((await srv.executeCommand('systemctl show -p SubState ufw')).trim()).toBe('SubState=exited');
  });
});
