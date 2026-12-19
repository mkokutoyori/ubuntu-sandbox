/**
 * Without auditd, the kernel never writes /var/log/audit/audit.log. Sources, read outside the repository: Linux v5.15 kernel/audit.c and
 * lib/ratelimit.c, and the jammy package systemd_249.11-0ubuntu3 (archive.ubuntu.com). audit.c:1346 drops a user message (types 1100-1199
 * and 2100-2999, AUDIT_USER_AVC excepted) while audit_enabled is 0. kauditd_hold_skb (audit.c:567) hands a record that no auditd claims to
 * kauditd_printk_skb, which prints `audit: type=%d %s` at KERN_NOTICE behind printk_ratelimit() - 10 messages per 5 s (printk.c:3283), the
 * overflow reported as `kauditd_printk_skb: %d callbacks suppressed` at KERN_WARNING when the next window opens (ratelimit.c) - and drops it
 * since audit= is not on the command line. Only auditd creates the log file. The jammy journald.conf ships `#Audit=no` and its manual says
 * Audit= "Defaults to off": journald turns kernel auditing off when it starts, auditd turns it back on.
 * Measured before the fix, on the Syslog book's lab: after `apt purge -y auditd` and a reopening, `ls /var/log` still listed `audit`, and
 * /var/log/audit/audit.log held the SERVICE_START records of the boot, appended by the simulator itself while no daemon ran.
 * Discriminated with git stash on src/network: 4 of the 6 cases fall (the record in the kernel ring, the rate limit, journald turning auditing
 * off, the shipped journald.conf). Pass either way: the WITNESS that a running auditd still writes its file and leaves the ring alone, and the
 * WITNESS that auditd enables auditing at start although journald disabled it first.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); EquipmentRegistry.resetInstance(); Logger.reset();
});

const MISSING_AUDIT_DIRECTORY = "ls: cannot access '/var/log/audit': No such file or directory";

async function withoutAuditd(): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  await machine.executeCommand('apt purge -y auditd');
  return machine;
}

const auditLines = async (machine: LinuxServer): Promise<string[]> =>
  (await machine.executeCommand('dmesg')).split('\n').filter((line) => /audit: type=|kauditd_printk_skb/.test(line));

describe('the kernel audit records that no auditd claims', () => {
  it('a user record goes to the kernel ring, and /var/log/audit is not recreated', async () => {
    const machine = await withoutAuditd();
    await machine.executeCommand('useradd probeuser');
    expect(await machine.executeCommand('ls -d /var/log/audit')).toBe(MISSING_AUDIT_DIRECTORY);
    const lines = await auditLines(machine);
    expect(lines.some((line) => /audit: type=1116 audit\(\d+\.\d{3}:\d+\): pid=\d+ uid=0 .*msg='op=adding group acct="probeuser" exe="\/usr\/sbin\/useradd"/.test(line))).toBe(true);
    expect(lines.some((line) => /audit: type=1114 audit\(\d+\.\d{3}:\d+\): pid=\d+ uid=0 .*msg='op=adding user id=\d+ exe="\/usr\/sbin\/useradd"/.test(line))).toBe(true);
  });

  it('the ring keeps ten of them in five seconds, and the next window says how many were dropped', async () => {
    const machine = await withoutAuditd();
    await machine.executeCommand('for i in 1 2 3 4 5 6 7 8 9 10 11 12; do useradd user$i; done');
    const burst = await auditLines(machine);
    expect(burst).toHaveLength(10);
    await machine.executeCommand('sleep 6');
    await machine.executeCommand('useradd last');
    const after = (await auditLines(machine)).slice(10);
    expect(after[0]).toMatch(/kauditd_printk_skb: \d+ callbacks suppressed$/);
    expect(after.slice(1).some((line) => line.includes('last'))).toBe(true);
  });

  it('journald turns auditing off when it starts, so the records are dropped', async () => {
    const machine = await withoutAuditd();
    await machine.executeCommand('systemctl stop systemd-journald');
    await machine.executeCommand('systemctl start systemd-journald');
    const before = (await auditLines(machine)).length;
    await machine.executeCommand('useradd probeuser');
    expect((await auditLines(machine)).length).toBe(before);
    expect(await machine.executeCommand('ls -d /var/log/audit')).toBe(MISSING_AUDIT_DIRECTORY);
  });

  it('the shipped journald.conf shows the compiled default of jammy', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    expect(await machine.executeCommand('grep "^#Audit=" /etc/systemd/journald.conf')).toBe('#Audit=no');
  });

  it('WITNESS: a running auditd writes the record to its file and the ring stays quiet', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    await machine.executeCommand('useradd probeuser');
    expect(await machine.executeCommand('grep -c "type=ADD_USER.*probeuser" /var/log/audit/audit.log')).toBe('1');
    expect(await auditLines(machine)).toEqual([]);
  });

  it('WITNESS: auditd enables auditing at start although journald disabled it first', async () => {
    const machine = new LinuxServer('linux-server', 'SRV');
    expect((await machine.executeCommand('auditctl -s')).split('\n')[0]).toBe('enabled 1');
  });
});
