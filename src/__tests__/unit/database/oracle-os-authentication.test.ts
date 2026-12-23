/**
 * OS authentication for bequeath connections (`sqlplus / as sysdba`).
 *
 * Real Oracle gates `AS SYSDBA` / `AS SYSOPER` on the operating-system
 * group of the calling process (the `dba` group set up by
 * oracle-database-preinstall), not on any database password. Before this
 * suite, the terminal layer never told the engine who the OS user was:
 * every `sqlplus / as sysdba` silently used a hardcoded privileged
 * context and always succeeded, regardless of the shell user.
 *
 * Covered here:
 *  - engine: connectAsSysdba/-Sysoper refuse a non-dba OS context with
 *    ORA-01017 and write a CONNECT record with PRIVILEGE NONE and STATUS
 *    1017 to the OS audit trail, nothing to AUD$ (measured on 19.9 with an
 *    OS user of oinstall outside dba, password file present or not, and
 *    remote_login_passwordfile EXCLUSIVE or NONE);
 *  - provisioning: initOracleFilesystem creates the oracle:oinstall+dba
 *    identity on the host (visible via `id`), as the preinstall RPM does;
 *  - terminal: the sub-shell snapshots the *real* shell user/groups, so
 *    `su` to an unprivileged account breaks `/ as sysdba` and dba-group
 *    membership restores it — and V$SESSION.OSUSER shows the real user.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { OracleDatabase } from '@/database/oracle/OracleDatabase';
import type { OsSecurityContext } from '@/database/oracle/security/types';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  resetAllOracleInstances();
  Logger.reset();
});

const nonDbaCtx: OsSecurityContext = {
  osUser: 'eve', osGroup: 'eve', isDbaGroup: false,
  hostname: 'dbsrv', terminal: 'pts/1', program: 'sqlplus@dbsrv',
};
const dbaCtx: OsSecurityContext = {
  osUser: 'oracle', osGroup: 'oinstall', isDbaGroup: true,
  hostname: 'dbsrv', terminal: 'pts/0', program: 'sqlplus@dbsrv',
};

describe('engine — OS group gate on privileged connections', () => {
  let db: OracleDatabase;
  beforeEach(() => {
    db = new OracleDatabase();
    db.instance.startup();
  });

  it('refuses SYSDBA for an OS user outside the dba group', () => {
    expect(() => db.connectAsSysdba(nonDbaCtx)).toThrow(/ORA-01017/);
  });

  it('refuses SYSOPER for an OS user outside the dba group', () => {
    expect(() => db.connectAsSysoper(nonDbaCtx)).toThrow(/ORA-01017/);
  });

  it('accepts SYSDBA for a dba-group member and records the real OS user in the OS audit trail', () => {
    const written: string[] = [];
    db.instance.getBus().subscribe('oracle.audit.os-file-appended', e => { written.push(e.payload.text); });
    const { sid } = db.connectAsSysdba(dbaCtx);
    expect(sid).toBeGreaterThan(0);
    const connect = written.join('');
    expect(connect).toContain("ACTION :[7] 'CONNECT'");
    expect(connect).toContain("CLIENT USER:[6] 'oracle'");
    expect(connect).toContain("USERHOST:[5] 'dbsrv'");
  });

  it('a refused SYSDBA attempt writes CONNECT, PRIVILEGE NONE, STATUS 1017 to the OS trail and nothing to AUD$', () => {
    db.catalog.addStmtAuditOption({ auditOption: 'SESSION', userName: null, success: 'BY ACCESS', failure: 'BY ACCESS' });
    const written: string[] = [];
    db.instance.getBus().subscribe('oracle.audit.os-file-appended', e => { written.push(e.payload.text); });
    expect(() => db.connectAsSysdba(nonDbaCtx)).toThrow();
    const connect = written.join('');
    expect(connect).toContain("DATABASE USER:[1] '/'");
    expect(connect).toContain("PRIVILEGE :[4] 'NONE'");
    expect(connect).toContain("CLIENT USER:[3] 'eve'");
    expect(connect).toContain("STATUS:[4] '1017'");
    expect(connect).toContain("SESSIONID:[10] '4294967295'");
    expect(db.catalog.getAuditTrail().filter(e => e.actionName === 'LOGON')).toEqual([]);
    expect(db.instance.getAlertLog().some(l => /Failed SYSDBA logon/.test(l))).toBe(false);
  });
});

describe('terminal — bequeath authentication follows the real shell user', () => {
  function makeServer(name: string): LinuxServer {
    return new LinuxServer('linux-server', name, 0, 0);
  }

  it('provisions the oracle software owner (oracle:oinstall, member of dba)', () => {
    const srv = makeServer('dbsrv1');
    const { subShell } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    const id = srv.executeShellCommandSync('id oracle');
    expect(id).toMatch(/uid=54321\(oracle\)/);
    expect(id).toMatch(/oinstall/);
    expect(id).toMatch(/dba/);
    subShell.dispose();
  });

  it('root (provisioned as DBA staff) connects with / as sysdba', () => {
    const srv = makeServer('dbsrv2');
    const { subShell, loginOutput } = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    expect(loginOutput.join('\n')).toContain('Connected to:');
    subShell.dispose();
  });

  it('an unprivileged user gets ORA-01017, dba membership restores access', async () => {
    const srv = makeServer('dbsrv3');
    // First sqlplus run installs the Oracle FS + OS identity.
    SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell.dispose();

    srv.executeShellCommandSync('useradd -m eve');
    await srv.executeCommand('su - eve');
    expect(srv.getCurrentUser()).toBe('eve');

    const refused = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    expect(refused.loginOutput.join('\n')).toMatch(/ORA-01017/);
    refused.subShell.dispose();

    // Back to root, enrol eve in dba, retry as eve: bequeath now works.
    await srv.executeCommand('exit');
    expect(srv.getCurrentUser()).toBe('root');
    srv.executeShellCommandSync('usermod -aG dba eve');
    await srv.executeCommand('su - eve');

    const granted = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    expect(granted.loginOutput.join('\n')).toContain('Connected to:');

    // The session carries the real OS identity into V$SESSION.
    const osusers = granted.subShell
      .processLine("SELECT osuser FROM v$session;").output.join('\n');
    expect(osusers).toContain('eve');
    granted.subShell.dispose();
  });

  it('password logins also audit the real OS user', () => {
    const srv = makeServer('dbsrv4');
    const boot = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']);
    boot.subShell.processLine('AUDIT SESSION;');
    boot.subShell.processLine('CREATE USER appuser IDENTIFIED BY secret;');
    boot.subShell.processLine('GRANT CREATE SESSION TO appuser;');
    boot.subShell.dispose();

    const app = SqlPlusSubShell.create(srv, ['appuser/secret']);
    expect(app.loginOutput.join('\n')).toContain('Connected to:');
    app.subShell.dispose();

    const audit = SqlPlusSubShell.create(srv, ['/', 'as', 'sysdba']).subShell
      .processLine("SELECT os_username, username FROM dba_audit_trail WHERE action_name = 'LOGON' AND username = 'APPUSER';");
    // Engine-level default would have been 'oracle'; the shell user is root.
    expect(audit.output.join('\n')).toMatch(/root/i);
  });
});
