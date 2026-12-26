/**
 * Journalization & audit-trail enhancement — tests.
 *
 * Covers:
 *   - LinuxAuditLog / LinuxAuditRecord — the auditd record model, query and
 *     `/var/log/audit/audit.log` rendering
 *   - AuditTrailProjection — security events recorded reactively
 *   - ausearch / aureport / auditctl — the audit query commands
 *   - rsyslog coherence — stopping the syslog daemon freezes /var/log/*
 *     while journald (journalctl) keeps recording
 *   - Windows — the Service Control Manager journals 7036 events
 */

import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxAuditLog, LinuxAuditRecord } from '@/network/devices/linux/audit/LinuxAuditLog';
import { AuditTrailProjection } from '@/network/devices/linux/audit/AuditTrailProjection';
import { LinuxAuditRules } from '@/network/devices/linux/audit/LinuxAuditRules';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { EventBus } from '@/events/EventBus';
import { WindowsServiceManager } from '@/network/devices/windows/WindowsServiceManager';
import { WindowsUserManager } from '@/network/devices/windows/WindowsUserManager';
import { WindowsProcessManager } from '@/network/devices/windows/WindowsProcessManager';
import { WindowsSecurityAudit } from '@/network/devices/windows/WindowsSecurityAudit';
import { WindowsSecurityAuditProjection } from '@/network/devices/windows/WindowsSecurityAuditProjection';
import { WindowsEventLogProjection } from '@/network/devices/windows/WindowsEventLogProjection';
import { PSEventLogProvider } from '@/network/devices/windows/PSEventLogProvider';

// ═══════════════════════════════════════════════════════════════════
// LinuxAuditRecord / LinuxAuditLog
// ═══════════════════════════════════════════════════════════════════

describe('LinuxAuditRecord', () => {
  it('renders the canonical auditd line format', () => {
    const rec = new LinuxAuditRecord('ADD_USER', 42, { uid: 0, acct: 'bob', res: 'success' }, 1_600_000_000_000);
    const line = rec.render();
    expect(line).toMatch(/^type=ADD_USER msg=audit\(1600000000\.000:42\): /);
    expect(line).toContain('acct=bob');
    expect(line).toContain('res=success');
  });

  it('quotes values containing whitespace', () => {
    const rec = new LinuxAuditRecord('USER_CMD', 1, { cmd: 'rm -rf /tmp' });
    expect(rec.render()).toContain('cmd="rm -rf /tmp"');
  });

  it('reports success from the res field', () => {
    expect(new LinuxAuditRecord('X', 1, { res: 'success' }).succeeded).toBe(true);
    expect(new LinuxAuditRecord('X', 1, { res: 'failed' }).succeeded).toBe(false);
  });
});

describe('LinuxAuditLog', () => {
  it('hands each record to the daemon sink, and to the kernel when no daemon listens', () => {
    const log = new LinuxAuditLog();
    const written: string[] = [];
    const unclaimed: string[] = [];
    log.setUnclaimedSink((record) => unclaimed.push(record.type));
    log.record('ADD_USER', { acct: 'bob' });
    log.setSink((line) => written.push(line));
    log.record('DEL_USER', { acct: 'bob' });

    expect(log.all()).toHaveLength(2);
    expect(log.all()[0].serial).toBe(1);
    expect(log.all()[1].serial).toBe(2);
    expect(unclaimed).toEqual(['ADD_USER']);
    expect(written).toEqual([expect.stringMatching(/^type=DEL_USER msg=audit\(\d+\.\d{3}:2\): acct=bob$/)]);
  });

  it('queries by record type', () => {
    const log = new LinuxAuditLog();
    log.record('ADD_USER', { acct: 'bob' });
    log.record('USER_CHAUTHTOK', { acct: 'bob' });
    expect(log.query({ type: 'ADD_USER' })).toHaveLength(1);
  });

  it('queries by field key/value and by success', () => {
    const log = new LinuxAuditLog();
    log.record('USER_LOGIN', { acct: 'bob', res: 'success' });
    log.record('USER_LOGIN', { acct: 'eve', res: 'failed' });
    expect(log.query({ key: 'acct', value: 'bob' })).toHaveLength(1);
    expect(log.query({ success: false })).toHaveLength(1);
  });

  it('counts records by type for aureport', () => {
    const log = new LinuxAuditLog();
    log.record('ADD_USER', {});
    log.record('ADD_USER', {});
    log.record('SERVICE_START', {});
    expect(log.countByType().get('ADD_USER')).toBe(2);
  });
});

// ═══════════════════════════════════════════════════════════════════
// AuditTrailProjection
// ═══════════════════════════════════════════════════════════════════

describe('AuditTrailProjection', () => {
  function wired() {
    const bus = new EventBus();
    const log = new LinuxAuditLog();
    new AuditTrailProjection(bus, log, 'dev-1').followServices();
    return { bus, log };
  }

  it('records an ADD_USER event when an account is created', () => {
    const { bus, log } = wired();
    bus.publish({
      topic: 'linux.iam.user.created',
      payload: {
        deviceId: 'dev-1', username: 'bob', uid: 1001, gid: 1001,
        home: '/home/bob', shell: '/bin/bash', kind: 'regular',
        supplementaryGroups: [], userPrivateGroupCreated: true, homeCreated: true,
      },
    });
    expect(log.query({ type: 'ADD_USER' })).toHaveLength(2);
    expect(log.all()[0].get('msg')).toContain('op=adding user id=1001');
  });

  it('leaves USER_CHAUTHTOK to PAM on a password change, so that it is recorded once', () => {
    const { bus, log } = wired();
    bus.publish({
      topic: 'linux.iam.user.password-changed',
      payload: { deviceId: 'dev-1', username: 'bob', uid: 1001, disabled: false },
    });
    expect(log.query({ type: 'USER_CHAUTHTOK' })).toHaveLength(0);
  });

  it('records a SERVICE_START event on service activation', () => {
    const { bus, log } = wired();
    bus.publish({
      topic: 'linux.service.started',
      payload: { deviceId: 'dev-1', name: 'nginx', state: 'active', type: 'forking' },
    });
    expect(log.query({ type: 'SERVICE_START' })).toHaveLength(1);
  });

  it('ignores events from another device', () => {
    const { bus, log } = wired();
    bus.publish({
      topic: 'linux.iam.user.deleted',
      payload: { deviceId: 'other', username: 'bob', uid: 1001, homeRemoved: true, privateGroupRemoved: true, memberOf: [] },
    });
    expect(log.all()).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════
// Audit query commands
// ═══════════════════════════════════════════════════════════════════

describe('ausearch / aureport / auditctl', () => {
  function seeded(): LinuxAuditLog {
    const log = new LinuxAuditLog();
    log.record('ADD_USER', { acct: 'bob', res: 'success' });
    log.record('USER_CHAUTHTOK', { acct: 'bob', res: 'success' });
    return log;
  }

  it('auditctl -s shows the subsystem status', async () => {
    const pc = new LinuxPC('SecurityHost', 0, 0);
    await pc.executeCommand('sudo su -');
    expect(await pc.executeCommand('auditctl -s')).toContain('enabled 1');
  });
});

// ═══════════════════════════════════════════════════════════════════
// End-to-end — Linux
// ═══════════════════════════════════════════════════════════════════

describe('Linux audit trail — end to end', () => {
  // bob is in the auto-provisioned cast (alice/bob/carl/dave); use a
  // fresh name so useradd actually fires the ADD_USER audit record.
  it('writes an ADD_USER record to /var/log/audit/audit.log on useradd', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('useradd -m zoe');
    const auditLog = await srv.executeCommand('cat /var/log/audit/audit.log');
    expect(auditLog).toContain('type=ADD_USER');
    expect(auditLog).toContain('acct="zoe"');
  });

  it('answers ausearch queries over real account activity', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('useradd -m zoe');
    const out = await srv.executeCommand('ausearch -m ADD_USER');
    expect(out).toContain('op=adding user id=');
  });

  it('ausearch -m filters by record type', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('useradd -m zoe');
    const out = await srv.executeCommand('ausearch -m ADD_USER');
    expect(out).toContain('type=ADD_USER');
    expect(out).not.toContain('type=ADD_GROUP');
  });

  it('ausearch reports no matches on stderr with exit status 1', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('useradd -m zoe');
    const out = await srv.executeCommand('ausearch -m USER_ACCT; echo status=$?');
    expect(out).toContain('<no matches>');
    expect(out).toContain('status=1');
  });

  it('aureport summarises the audit trail', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('useradd -m zoe');
    const out = await srv.executeCommand('aureport');
    expect(out).toContain('Summary Report');
    expect(out).toContain('Number of events:');
  });
});

describe('rsyslog coherence', () => {
  it('freezes /var/log/syslog when rsyslog is stopped, journald keeps recording', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');

    await srv.executeCommand('logger -t test before-stop');
    expect(await srv.executeCommand('cat /var/log/syslog')).toContain('before-stop');

    await srv.executeCommand('systemctl stop rsyslog');
    await srv.executeCommand('logger -t test after-stop');

    // The on-disk file froze...
    expect(await srv.executeCommand('cat /var/log/syslog')).not.toContain('after-stop');
    // ...but journald (journalctl) kept the entry.
    expect(await srv.executeCommand('journalctl')).toContain('after-stop');
  });

  it('resumes file logging once rsyslog is started again', async () => {
    const srv = new LinuxServer('linux-server', 'SRV1');
    await srv.executeCommand('systemctl stop rsyslog');
    await srv.executeCommand('systemctl start rsyslog');
    await srv.executeCommand('logger -t test resumed-entry');
    expect(await srv.executeCommand('cat /var/log/syslog')).toContain('resumed-entry');
  });
});

// ═══════════════════════════════════════════════════════════════════
// Windows — event-driven journalisation (pub/sub)
// ═══════════════════════════════════════════════════════════════════

/** A Windows device wired to a bus with both reactive log projections. */
function wiredWindows() {
  const bus = new EventBus();
  const events: Array<{ log: string; id: number; type: string; message: string }> = [];
  const sink = {
    writeEventLog: (log: string, _src: string, id: number, type: string, message: string) => {
      events.push({ log, id, type, message });
      return '';
    },
  };
  const userMgr = new WindowsUserManager();
  userMgr.currentUser = 'Administrator';
  userMgr.attachBus(bus, 'win-1');
  const svcMgr = new WindowsServiceManager();
  svcMgr.attachBus(bus, 'win-1');
  const procMgr = new WindowsProcessManager();
  procMgr.attachBus(bus, 'win-1');
  new WindowsSecurityAuditProjection(bus, new WindowsSecurityAudit(sink), 'win-1');
  new WindowsEventLogProjection(bus, sink, 'win-1');
  return { events, userMgr, svcMgr, procMgr };
}

describe('Windows service journalisation (reactive)', () => {
  it('journals a 7036 System-log event on service stop and start', () => {
    const { events, svcMgr } = wiredWindows();
    svcMgr.stopService('LanmanServer', true);
    svcMgr.startService('LanmanServer', true);

    const scm = events.filter((e) => e.id === 7036 && e.log === 'System');
    expect(scm.some((e) => e.message.includes('stopped'))).toBe(true);
    expect(scm.some((e) => e.message.includes('running'))).toBe(true);
  });
});

describe('Windows Security audit trail (reactive)', () => {
  it('journals event 4720 when a user account is created', () => {
    // bob is in the WindowsUserManager built-in cast — pick a fresh name
    // so createUser actually creates (and emits 4720) rather than
    // bouncing with "The account already exists.".
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('zoe', 'P@ssw0rd!2024', {});
    expect(events.some((e) => e.id === 4720 && e.log === 'Security')).toBe(true);
  });

  it('journals event 4726 when a user account is deleted', () => {
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('bob', 'P@ssw0rd!2024', {});
    userMgr.deleteUser('bob');
    expect(events.some((e) => e.id === 4726)).toBe(true);
  });

  it('journals event 4724 when a password is reset', () => {
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('bob', 'P@ssw0rd!2024', {});
    userMgr.setUserProperty('bob', 'password', 'New@Pass!2024');
    expect(events.some((e) => e.id === 4724)).toBe(true);
  });

  it('journals 4722 / 4725 on account enable and disable', () => {
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('bob', 'P@ssw0rd!2024', {});
    userMgr.disableUser('bob');
    userMgr.enableUser('bob');
    expect(events.some((e) => e.id === 4725)).toBe(true);
    expect(events.some((e) => e.id === 4722)).toBe(true);
  });

  it('journals 4731 / 4732 on group creation and membership', () => {
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('bob', 'P@ssw0rd!2024', {});
    userMgr.createGroup('Engineers');
    userMgr.addGroupMember('Engineers', 'bob');
    expect(events.some((e) => e.id === 4731)).toBe(true);
    expect(events.some((e) => e.id === 4732)).toBe(true);
  });

  it('journals a 4624 success / 4625 failure logon audit', () => {
    const { events, userMgr } = wiredWindows();
    userMgr.createUser('zoe', 'P@ssw0rd!2024', {});
    userMgr.checkPassword('zoe', 'P@ssw0rd!2024');
    userMgr.checkPassword('zoe', 'wrong');
    expect(events.some((e) => e.id === 4624 && e.type === 'SuccessAudit')).toBe(true);
    expect(events.some((e) => e.id === 4625 && e.type === 'FailureAudit')).toBe(true);
  });

  it('journals 4688 / 4689 on process creation and termination', () => {
    const { events, procMgr } = wiredWindows();
    const proc = procMgr.spawnProcess('notepad.exe', 100, 'User');
    procMgr.killProcess(proc.pid, true, true);
    expect(events.some((e) => e.id === 4688)).toBe(true);
    expect(events.some((e) => e.id === 4689)).toBe(true);
  });

  it('does not react to events from another device', () => {
    const bus = new EventBus();
    const events: number[] = [];
    new WindowsSecurityAuditProjection(
      bus,
      new WindowsSecurityAudit({ writeEventLog: (_l, _s, id) => { events.push(id); return ''; } }),
      'win-1',
    );
    bus.publish({
      topic: 'windows.account.changed',
      payload: { deviceId: 'other', account: 'bob', change: 'created' },
    });
    expect(events).toHaveLength(0);
  });
});

describe('Windows event-log filesystem materialisation', () => {
  it('materialises the event logs as .evtx files under winevt\\Logs', async () => {
    const { WindowsPC } = await import('@/network/devices/WindowsPC');
    const pc = new WindowsPC('windows-pc', 'WIN1');
    const system = await pc.executeCommand('type C:\\Windows\\System32\\winevt\\Logs\\System.evtx');
    expect(system).toContain('Windows Event Log: System');
    const security = await pc.executeCommand('type C:\\Windows\\System32\\winevt\\Logs\\Security.evtx');
    expect(security).toContain('Windows Event Log: Security');
  });

  it('reflects a freshly written event in the .evtx file', () => {
    const fsCalls: Record<string, string> = {};
    const fakeFs = {
      mkdirp: () => { /* noop */ },
      createFile: (path: string, content: string) => { fsCalls[path] = content; return { ok: true }; },
      createDeferredFile: (path: string, produce: () => string) => { fsCalls[path] = produce(); return { ok: true }; },
    };
    const provider = new PSEventLogProvider();
    provider.attachFilesystem(fakeFs);
    provider.writeEventLog(
      'System', 'Service Control Manager', 7036, 'Information',
      'The Print Spooler service entered the stopped state.',
    );
    expect(fsCalls['C:\\Windows\\System32\\winevt\\Logs\\System.evtx']).toContain('Print Spooler');
  });
});
