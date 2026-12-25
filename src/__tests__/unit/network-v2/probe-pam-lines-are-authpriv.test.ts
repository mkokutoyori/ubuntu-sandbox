/**
 * A line a PAM module writes goes out in the authpriv facility, whatever the program that called PAM. Authority: Linux-PAM v1.4.0,
 * libpam/pam_syslog.c, `pam_vsyslog` ends with `syslog (LOG_AUTHPRIV|priority, "%s %s", ...)` (raw.githubusercontent.com, read outside the
 * repository); the facility the caller gave `openlog` (LOG_AUTH for sshd) does not apply to these lines.
 * Measured before the fix, on the Syslog book's lab: `journalctl -g 'user=root' -o verbose --output-fields=SYSLOG_FACILITY,PRIORITY,MESSAGE`
 * printed `SYSLOG_FACILITY=4` for `pam_unix(sshd:auth): authentication failure; ...`, where a real Ubuntu prints 10.
 * Discriminated with git stash on src/network: 2 of the 5 cases fall (the facility of the pam_unix failure and of `check pass; user unknown`).
 * Pass either way: the WITNESS that sshd's own "Failed password" line stays auth (4), and the two NON-REGRESSIONS of the rsyslog rules of
 * Ubuntu (`auth,authpriv.*` writes the PAM line to auth.log, `*.*;auth,authpriv.none` keeps it out of syslog).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { GenericSwitch } from '@/network/devices/GenericSwitch';

async function lab() {
  const srv = new LinuxPC('linux-pc', 'SRV');
  const cli = new LinuxPC('linux-pc', 'CLI');
  const sw = new GenericSwitch('switch-generic', 'SW1', 8, 0, 0);
  new Cable('c1').connect(srv.getPort('eth0')!, sw.getPort('eth0')!);
  new Cable('c2').connect(cli.getPort('eth0')!, sw.getPort('eth1')!);
  const mask = new SubnetMask('255.255.255.0');
  srv.configureInterface('eth0', new IPAddress('10.0.0.1'), mask);
  cli.configureInterface('eth0', new IPAddress('10.0.0.2'), mask);
  await srv.executeCommand('sudo useradd -m -s /bin/bash carol');
  await srv.executeCommand('echo "carol:secret" | sudo chpasswd');
  await srv.executeCommand('sudo systemctl start ssh');
  await cli.executeCommand('sshpass -p wrong ssh -o StrictHostKeyChecking=no carol@10.0.0.1 true');
  await cli.executeCommand('sshpass -p wrong ssh -o StrictHostKeyChecking=no ghost@10.0.0.1 true');
  const facilityOf = async (pattern: string): Promise<string> =>
    String(await srv.executeCommand(`journalctl -g '${pattern}' -o verbose --output-fields=SYSLOG_FACILITY | grep SYSLOG_FACILITY | tail -n 1`)).trim();
  return { srv, facilityOf };
}

describe('PAM writes its lines in the authpriv facility (libpam pam_vsyslog)', () => {
  it('WITNESS: sshd\'s own "Failed password" line is auth', async () => {
    const { facilityOf } = await lab();
    expect(await facilityOf('Failed password for carol')).toBe('SYSLOG_FACILITY=4');
  });

  it('the pam_unix authentication failure is authpriv', async () => {
    const { facilityOf } = await lab();
    expect(await facilityOf('authentication failure.*user=carol')).toBe('SYSLOG_FACILITY=10');
  });

  it('"check pass; user unknown" is authpriv as well', async () => {
    const { facilityOf } = await lab();
    expect(await facilityOf('check pass; user unknown')).toBe('SYSLOG_FACILITY=10');
  });

  it('NON-REGRESSION: the PAM line still lands in auth.log', async () => {
    const { srv } = await lab();
    expect(String(await srv.executeCommand('grep -c "pam_unix(sshd:auth): authentication failure" /var/log/auth.log'))).toBe('2');
  });

  it('NON-REGRESSION: and stays out of syslog', async () => {
    const { srv } = await lab();
    expect(String(await srv.executeCommand('grep -c pam_unix /var/log/syslog'))).toBe('0');
  });
});
