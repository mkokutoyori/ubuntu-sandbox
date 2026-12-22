/**
 * Probe: the exit status of the main process decides whether systemd starts the unit again.
 * Authority: systemd v249 src/core/service.c service_shall_restart and src/shared/exit-status.c exit_status_set_test;
 * OpenSSH V_8_9_P1 sshd.c server_accept_loop (exit(received_sigterm == SIGTERM ? 0 : 255)); at 3.2.5 atd.c (SIGTERM and
 * SIGINT set term_signal, then exit(EXIT_SUCCESS)); Debian's policy that package accounts are made at image build,
 * where no /dev/log exists.
 * Measured before: sshd stopped by SIGTERM was shown "code=killed, signal=TERM"; RestartPreventExitStatus= and
 * RestartForceExitStatus= were ignored; on a workstation the package scripts ran as the desktop user, so syslog was
 * not a member of adm, kern.log belonged to group syslog, and auth.log opened with their groupadd lines.
 * 7 of 11 cases fail on the parent. The four that pass either way: the two WITNESS cases (the lab restarts what it must),
 * "prevented wins over forced" and "an empty value clears the list" (both directives ignored gives the same state).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';

let machine: LinuxServer;
const run = (line: string): Promise<string> => machine.executeCommand(line);

beforeEach(() => { machine = new LinuxServer('linux-server', 'SRV'); });

describe('a daemon that catches SIGTERM exits, it is not killed', () => {
  it.each([['ssh', 'sshd'], ['atd', 'atd']])('%s', async (unit, program) => {
    await run(`systemctl start ${unit}; pkill -x ${program}`);
    expect(await run(`systemctl is-active ${unit}`)).toBe('inactive');
    expect(await run(`systemctl status ${unit} | grep "Main PID"`)).toMatch(/\(code=exited, status=0\/SUCCESS\)$/);
    expect(await run(`journalctl -u ${unit} -o cat | tail -1`)).toBe(`${unit}.service: Deactivated successfully.`);
  });

  it('WITNESS: SIGKILL kills it and the unit starts again', async () => {
    await run('pkill -9 -x sshd');
    expect(await run('systemctl is-active ssh')).toBe('activating');
  });
});

describe('RestartPreventExitStatus= and RestartForceExitStatus=', () => {
  const unit = async (...lines: string[]): Promise<string> => {
    const text = ['[Service]', ...lines].join('\\n');
    await run(`printf '${text}\\n' > /etc/systemd/system/job.service; systemctl daemon-reload; systemctl start job; sleep 0.05`);
    return run('systemctl show job -p ActiveState --value');
  };
  it.each([
    ['WITNESS: on-failure restarts after 3', ['Restart=on-failure', 'RestartSec=60', "ExecStart=/bin/sh -c \"exit 3\""], 'activating'],
    ['3 is prevented', ['Restart=on-failure', 'RestartSec=60', 'RestartPreventExitStatus=3 SIGABRT', "ExecStart=/bin/sh -c \"exit 3\""], 'failed'],
    ['prevented wins over forced', ['RestartSec=60', 'RestartForceExitStatus=3', 'RestartPreventExitStatus=3', "ExecStart=/bin/sh -c \"exit 3\""], 'failed'],
    ['3 is forced with Restart=no', ['RestartSec=60', 'RestartForceExitStatus=3', "ExecStart=/bin/sh -c \"exit 3\""], 'activating'],
    ['a signal is prevented', ['Restart=always', 'RestartSec=60', 'RestartPreventExitStatus=SIGKILL', "ExecStart=/bin/sh -c \"kill -9 $$$$\""], 'failed'],
    ['an empty value clears the list', ['Restart=on-failure', 'RestartSec=60', 'RestartPreventExitStatus=3', 'RestartPreventExitStatus=', "ExecStart=/bin/sh -c \"exit 3\""], 'activating'],
  ])('%s', async (_what, lines, state) => {
    expect(await unit(...lines)).toBe(state);
  });
});

describe('the package accounts are made while the image is built, by root', () => {
  it.each([['a workstation', () => new LinuxPC('linux-pc', 'PC')], ['a server', () => new LinuxServer('linux-server', 'SRV2')]])('on %s', async (_what, build) => {
    const fresh = build();
    expect(await fresh.executeCommand('id -nG syslog')).toBe('syslog adm');
    expect(await fresh.executeCommand('stat -c "%U:%G" /var/log/kern.log /var/log/auth.log /var/log/syslog | sort -u')).toBe('syslog:adm');
    expect(await fresh.executeCommand('grep -cE "groupadd|useradd|gpasswd|chage" /var/log/auth.log')).toBe('0');
  });
});
