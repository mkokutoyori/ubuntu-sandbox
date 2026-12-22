/**
 * ssh.service runs `sshd -t` before it starts and before it reloads (ExecStartPre and ExecReload of the jammy unit), so a bad option
 * in a drop-in of /etc/ssh/sshd_config.d refuses the job the way systemd 249 refuses it.
 * AUTHORITY: systemd v249. src/core/service.c logs a failing ExecStartPre/ExecReload through unit_log_process_exit
 * (src/core/unit.c: "%s exited, code=%s, status=%i/%s", kind "Control process", NOTICE for an exit()), src/shared/exit-status.c
 * names 255 EXCEPTION, src/core/job.c writes "Failed to start %s." for a start job and "Reload failed for %s." for a reload job, and
 * systemctl answers "Job for %s failed because the control process exited with error code." for a start; after a refused
 * reload the Result of the unit is still success, so bus-wait-for-jobs.c prints "Job for %s failed." alone. The lines sshd -t printed go to the
 * journal under the sshd identifier and one pid. openssh-portable V_8_9_P1 servconf.c gives those lines.
 * Discriminated with git stash on src/network: 3 of the 4 cases fall. Before the fix the pre-check read /etc/ssh/sshd_config alone,
 * so a bad drop-in was reloaded and restarted as a good one. Passes either way: the WITNESS, a bad option in sshd_config itself,
 * which the old pre-check saw as well (it refused the reload, in another wording).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { linuxPair } from '../../support/linuxPair';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const JOB_FAILED = 'Job for ssh.service failed because the control process exited with error code.\n'
  + 'See "systemctl status ssh.service" and "journalctl -xeu ssh.service" for details.';

const RELOAD_FAILED = JOB_FAILED.replace(' because the control process exited with error code', '');

const withBadDropIn = async () => {
  const { b } = linuxPair();
  await b.executeCommand("echo 'PermitRootLogn no' | sudo tee /etc/ssh/sshd_config.d/10-local.conf");
  return b;
};

describe('ssh.service tests the configuration its Include brings in', () => {
  it('a reload is refused and the running daemon stays active', async () => {
    const b = await withBadDropIn();
    expect(await b.executeCommand('sudo systemctl reload ssh; echo "status $?"')).toBe(`${RELOAD_FAILED}\nstatus 1`);
    expect((await b.executeCommand('systemctl is-active ssh')).trim()).toBe('active');
  });

  it('the journal holds what sshd -t said, the control process exit and the failed reload', async () => {
    const b = await withBadDropIn();
    await b.executeCommand('sudo systemctl reload ssh');
    const journal = await b.executeCommand('sudo journalctl -u ssh -n 4 --no-pager');
    const lines = journal.split('\n');
    const bad = /sshd\[(\d+)\]: \/etc\/ssh\/sshd_config\.d\/10-local\.conf: line 1: Bad configuration option: PermitRootLogn$/.exec(lines[0]);
    const terminating = /sshd\[(\d+)\]: \/etc\/ssh\/sshd_config\.d\/10-local\.conf: terminating, 1 bad configuration options$/.exec(lines[1]);
    expect(bad).not.toBeNull();
    expect(terminating?.[1]).toBe(bad?.[1]);
    expect(lines[2]).toMatch(/systemd\[1\]: ssh\.service: Control process exited, code=exited, status=255\/EXCEPTION$/);
    expect(lines[3]).toMatch(/systemd\[1\]: Reload failed for OpenBSD Secure Shell server\.$/);
  });

  it('a restart leaves the unit failed, and the journal says Failed to start', async () => {
    const b = await withBadDropIn();
    expect(await b.executeCommand('sudo systemctl restart ssh; echo "status $?"')).toBe(`${JOB_FAILED}\nstatus 1`);
    expect((await b.executeCommand('systemctl is-active ssh')).trim()).toBe('failed');
    const journal = await b.executeCommand('sudo journalctl -u ssh -n 3 --no-pager');
    expect(journal).toMatch(/ssh\.service: Control process exited, code=exited, status=255\/EXCEPTION\n.*ssh\.service: Failed with result 'exit-code'\.\n.*Failed to start OpenBSD Secure Shell server\.$/);
  });

  it('WITNESS: a bad option in sshd_config itself refuses the reload', async () => {
    const { b } = linuxPair();
    await b.executeCommand("echo 'PasswordAuthentification no' | sudo tee -a /etc/ssh/sshd_config");
    expect(await b.executeCommand('sudo systemctl reload ssh; echo "status $?"')).toMatch(/status 1$/);
  });
});
