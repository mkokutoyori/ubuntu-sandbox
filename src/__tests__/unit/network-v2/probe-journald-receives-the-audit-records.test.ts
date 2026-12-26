/*
 * The kernel multicasts its audit records (AUDIT_NLGRP_READLOG) and journald stores them, with auditd or without. Measured before: no entry with
 * `_TRANSPORT=audit`, although jammy ships sockets.target.wants/systemd-journald-audit.socket and the socket was listening.
 * Ported from systemd v249: src/journal/journald-audit.c (process_audit_string, the field maps) and audit-type.h (AUDITnnnn).
 * Also covers two defects met on the way: `systemctl mask --now` left the unit running, and restarting a service started its masked socket.
 * The units come from src/core/unit.c (unit_emit_audit_start, unit_emit_audit_stop) and manager.c (manager_send_unit_audit): services only, in pairs. Before,
 * timers, sockets and targets had records too, a failed service had none, and the first boot of a machine had none at all.
 * Discriminated on the parent commit: 7 of the 9 cases fall. Pass either way: the WITNESS (auditd writes the same record) and the messages of auditd
 * itself, which the kernel does not relay.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\n$/, '');
const AUDIT = 'journalctl _TRANSPORT=audit -o cat';

beforeEach(async () => { server = new LinuxServer('linux-server', 'SRV'); });

it('WITNESS: auditd writes the creation of an account', async () => {
  await run('useradd kim');
  expect(await run("grep -c '^type=ADD_USER.*ID=\"kim\"' /var/log/audit/audit.log")).toBe('1');
});

describe('journalctl _TRANSPORT=audit', () => {
  it('shows the record auditd also got, under the name audit and the pid of the program', async () => {
    await run('useradd kim');
    const [, serial, pid] = /:(\d+)\): pid=(\d+)/.exec(await run('grep ADD_USER /var/log/audit/audit.log | tail -1')) ?? [];
    expect(await run('journalctl -t audit -n 1')).toMatch(new RegExp(`^\\w{3} \\d\\d [\\d:]{8} SRV audit\\[${pid}\\]: ADD_USER pid=${pid} uid=0 auid=0 .* msg='op=adding user id=\\d+ exe="/usr/sbin/useradd" .*res=success'$`));
    const entry = JSON.parse(await run('journalctl -t audit -n 1 -o json')) as Record<string, string>;
    expect(entry).toMatchObject({
      _TRANSPORT: 'audit', _AUDIT_TYPE: '1114', _AUDIT_TYPE_NAME: 'ADD_USER', _AUDIT_ID: serial, SYSLOG_FACILITY: '4', SYSLOG_IDENTIFIER: 'audit', _PID: pid, _UID: '0', _AUDIT_LOGINUID: '0',
      AUDIT_FIELD_OP: 'adding', AUDIT_FIELD_EXE: '/usr/sbin/useradd', AUDIT_FIELD_RES: 'success', _HOSTNAME: 'SRV',
    });
    expect(entry.PRIORITY).toBeUndefined();
    expect(entry._SYSTEMD_UNIT).toBeUndefined();
  });

  it('has the AppArmor records, whether auditd runs or not', async () => {
    await run("printf 'profile tool /opt/tool {\\n  include <abstractions/base>\\n  /opt/tool mr,\\n}\\n' | sed '1i include <tunables/global>' > /etc/apparmor.d/tool; cp /bin/cat /opt/tool");
    await run('apparmor_parser -r /etc/apparmor.d/tool');
    expect(await run(`${AUDIT} -n 1`)).toMatch(/^AVC apparmor="STATUS" operation="profile_load" profile="unconfined" name="tool" pid=\d+ comm="apparmor_parser"$/);
    await run('systemctl stop auditd; apparmor_parser -r /etc/apparmor.d/tool; apparmor_parser -R /etc/apparmor.d/tool');
    expect(await run(`${AUDIT} -n 1`)).toMatch(/^AVC apparmor="STATUS" operation="profile_remove"/);
    expect(await run('journalctl -k -o cat -n 1')).toMatch(/^audit: type=1400 audit\([\d.:]+\): apparmor="STATUS" operation="profile_remove"/);
    expect(await run('journalctl _AUDIT_FIELD_OPERATION=\'"profile_remove"\' -o cat | wc -l')).toBe('1');
  });

  it('does not reach /var/log/syslog', async () => {
    await run('useradd kim');
    expect(await run('journalctl _TRANSPORT=audit | grep -c ADD_USER; grep -c ADD_USER /var/log/syslog')).toBe('1\n0');
  });

  it('has nothing from auditd itself', async () => {
    await run('systemctl restart auditd');
    expect(await run('grep -c DAEMON_START /var/log/audit/audit.log')).not.toBe('0');
    expect(await run(`${AUDIT} | grep -c DAEMON_`)).toBe('0');
  });
});

describe('systemd-journald-audit.socket', () => {
  it('masked, leaves the records to auditd once journald restarted', async () => {
    await run('systemctl mask --now systemd-journald-audit.socket; systemctl restart systemd-journald');
    expect(await run('systemctl is-active systemd-journald-audit.socket')).toBe('inactive');
    await run('useradd kim');
    expect(await run(`${AUDIT} | grep -c ADD_USER; grep -c ADD_USER /var/log/audit/audit.log`)).toBe('0\n1');
  });

  it('mask --now stops every unit it names', async () => {
    expect(await run('systemctl mask --now cron atd')).toBe('Created symlink /etc/systemd/system/cron.service → /dev/null.\nCreated symlink /etc/systemd/system/atd.service → /dev/null.');
    expect(await run('systemctl is-active cron atd')).toBe('inactive\ninactive');
  });
});

describe('the services in the audit trail', () => {
  const units = async (filter: string): Promise<string[]> => (await run(`${AUDIT} | grep -E '${filter}' | sed -E 's/^(SERVICE_[A-Z]+).*unit=([^ ]+).*res=([a-z]+).*/\\1 \\2 \\3/'`)).split('\n');

  it('are recorded from the first boot on, and nothing but services is', async () => {
    const booted = await units('SERVICE_');
    expect(booted).toContain('SERVICE_START cron success');
    expect(booted.filter((line) => /\.(timer|socket|target)/.test(line))).toEqual([]);
    expect(await run("grep -c 'SERVICE_START.*unit=cron ' /var/log/audit/audit.log")).toBe('1');
  });

  it('come in pairs, a failure included', async () => {
    await run("printf '[Service]\\nType=oneshot\\nExecStart=/bin/true\\n' > /etc/systemd/system/once.service");
    await run("printf '[Service]\\nType=oneshot\\nExecStart=/bin/false\\n' > /etc/systemd/system/broken.service");
    await run('systemctl daemon-reload; systemctl start once; systemctl start broken');
    expect(await units('unit=(once|broken) ')).toEqual(['SERVICE_START once success', 'SERVICE_STOP once success', 'SERVICE_START broken failed']);
    await run('systemctl stop cron');
    expect((await units('unit=cron ')).at(-1)).toBe('SERVICE_STOP cron success');
  });
});
