/**
 * What a machine lets whom do must be the same after a topology is saved and opened again: accounts, groups, passwords,
 * privileges, locks, file rights, audit. Measured by typing the same read-backs on both sides of an export/import, on
 * Linux, Windows, Active Directory, FortiGate, Cisco, Huawei and Oracle.
 *
 * Already kept: Linux (shadow, sudoers, ACLs, attributes, capabilities), Windows accounts, groups and ACLs, AD, FortiGate
 * administrators, the Cisco vocabulary of `username`, `privilege`, `aaa`, `parser view` and `line`.
 *
 * Lost, and closed with this probe:
 * - a factory account removed from a Cisco or Huawei router came back with its password: the saved configuration was
 *   replayed over a router that still had it;
 * - Huawei `local-user` `state block`, `idle-timeout`, `access-limit` and `ftp-directory` were never written, so a blocked
 *   account was active again; the AAA schemes after the first one and the domains were replayed in the wrong view and lost;
 *   the console line of a router was accepted and dropped;
 * - Oracle: an altered DEFAULT profile made the whole topology refuse to open (ORA-02379); expired passwords, timed locks,
 *   default roles, proxy users, statement, object, unified and fine-grained auditing, row-level policies, network ACLs,
 *   redaction and database links were not saved.
 *
 * 11 cases, 6 fall on the commit before (a40aa0454). The five that pass either way are witnesses of what was already kept (Linux,
 * Windows, FortiGate, the Cisco vocabulary) and the untouched database, which must still write nothing.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { createDevice } from '@/network/devices/DeviceFactory';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { Router } from '@/network/devices/Router';
import type { Equipment } from '@/network';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';
import { PowerShellSubShell } from '@/terminal/subshells/PowerShellSubShell';
import { restoreProductionDefaults } from '../../support/productionDefaults';

beforeEach(() => { restoreProductionDefaults(); EquipmentRegistry.getInstance().clear(); resetAllOracleInstances(); });

type Run = (command: string) => Promise<string>;

function saved(device: Equipment) {
  return JSON.parse(JSON.stringify(exportTopology('lab', new Map([[device.getId(), device]]), [])));
}

async function opened<T extends Equipment>(json: ReturnType<typeof saved>): Promise<T> {
  const back = await importTopology(json);
  expect(back.warnings).toEqual([]);
  return [...back.deviceInstances.values()][0] as T;
}

const cli = (device: Equipment): Run => (command) => device.executeCommand(command);

async function answers(run: Run, commands: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const command of commands) out.push(await run(command));
  return out;
}

async function sameAnswers(device: Equipment, setup: readonly string[], reads: readonly string[], shell = cli): Promise<string[]> {
  await answers(shell(device), setup);
  const json = saved(device);
  const before = await answers(shell(device), reads);
  const after = await answers(shell(await opened(json)), reads);
  expect(after).toEqual(before);
  return after;
}

describe('access rights survive save and open', () => {
  it('Linux: accounts, passwords, locks, sudo and file rights', async () => {
    const [id, , locked, sudo, denied] = await sameAnswers(createDevice('linux-server', 0, 0), [
      'sudo userdel -r carl', 'sudo groupadd -g 2200 proj', 'sudo useradd -m -u 2100 -G proj zoe', `sudo sh -c "echo 'zoe:Zoe12345' | chpasswd"`,
      'sudo usermod -L bob', 'sudo chage -M 90 zoe', `sudo sh -c "echo '%proj ALL=(root) NOPASSWD: /usr/bin/id' > /etc/sudoers.d/proj"`,
      'sudo mkdir -p /srv/p', `sudo sh -c "echo secret > /srv/p/f"`, 'sudo chown -R zoe:proj /srv/p', 'sudo chmod 2750 /srv/p', 'sudo setfacl -m u:bob:x /srv/p',
    ], ['id zoe', 'sudo cat /etc/shadow', 'sudo passwd -S bob', 'sudo -u zoe sudo -n id', 'sudo -u nobody cat /srv/p/f', 'sudo getfacl /srv/p', 'id carl', 'sudo chage -l zoe']);
    expect(id).toContain('2200(proj)');
    expect(locked).toMatch(/^bob L/);
    expect(sudo).toContain('uid=0(root)');
    expect(denied).toContain('Permission denied');
  }, 30000);

  it('Windows: accounts, groups, password policy and ACLs', async () => {
    const powershell = (device: Equipment): Run => {
      (device as unknown as { setCurrentUser(name: string): void }).setCurrentUser('Administrator');
      const { subShell } = PowerShellSubShell.create(device as never);
      return async (line) => (await subShell.processLine(line)).output.join('\n');
    };
    const [zoe, , members, acl] = await sameAnswers(createDevice('windows-server', 0, 0), [
      '$p = ConvertTo-SecureString "Passw0rd!" -AsPlainText -Force', 'New-LocalUser -Name zoe -Password $p -PasswordNeverExpires', 'New-LocalGroup Compta',
      'Add-LocalGroupMember Compta zoe', 'Disable-LocalUser bob', 'Remove-LocalUser carl', 'net accounts /minpwlen:12 /lockoutthreshold:4',
      'New-Item -ItemType Directory C:\\Compta', 'icacls C:\\Compta /inheritance:r /grant "Administrators:(OI)(CI)F" "Compta:(OI)(CI)M"',
    ], ['Get-LocalUser zoe | Format-List *', 'Get-LocalUser', 'Get-LocalGroupMember Compta', 'icacls C:\\Compta', 'net accounts'], powershell);
    expect(zoe).toContain('zoe');
    expect(members).toContain('zoe');
    expect(acl).not.toContain('BUILTIN\\Users');
  }, 30000);

  it('FortiGate: administrators, access profiles and users', async () => {
    const [admins] = await sameAnswers(createDevice('firewall-fortinet', 0, 0), [
      'config system accprofile', 'edit audit', 'set sysgrp read', 'next', 'end', 'config system admin', 'edit zoe', 'set accprofile audit',
      'set password Zoe12345!', 'set trusthost1 10.0.0.0 255.255.255.0', 'next', 'end', 'config user local', 'edit bob', 'set type password', 'set passwd Bobby123', 'next', 'end',
    ], ['show system admin', 'show system accprofile', 'show user local']);
    expect(admins).toContain('set accprofile "audit"');
  }, 30000);

  for (const [type, enter, removal] of [
    ['router-cisco', ['enable', 'configure terminal'], 'no username carl'],
    ['router-huawei', ['system-view', 'aaa'], 'undo local-user carl'],
  ] as const) {
    it(`${type}: a removed account does not come back, the others keep their password`, async () => {
      const router = createDevice(type, 0, 0) as Router;
      expect(router.getCredentialStore().authenticate('carl', 'carl')).toBe(true);
      await answers(cli(router), [...enter, removal]);
      const store = (await opened<Router>(saved(router))).getCredentialStore();
      expect(store.has('carl')).toBe(false);
      expect(store.authenticate('bob', 'bob')).toBe(true);
    });
  }

  it('Cisco: enable secret, privilege levels, views and lines', async () => {
    const router = createDevice('router-cisco', 0, 0);
    await answers(cli(router), [
      'enable', 'configure terminal', 'enable secret Ena123', 'aaa new-model', 'aaa authentication login default local', 'username zoe privilege 7 secret Zoe12345',
      'privilege exec level 7 show running-config', 'line vty 0 4', 'access-class 10 in', 'privilege level 7', 'exit', 'parser view AUDIT', 'secret Vue123', 'commands exec include show version', 'end',
    ]);
    const json = saved(router);
    const again = saved(await opened(json));
    const lines = (text: string) => text.split('\n').filter((line) => !/^(!|Current configuration)/.test(line));
    expect(lines(json.devices[0].runningConfigText)).toContain('privilege exec level 7 show running-config');
    expect(lines(again.devices[0].runningConfigText)).toEqual(lines(json.devices[0].runningConfigText));
  });

  it('Huawei: a blocked account stays blocked, with its limits, schemes, domain and console line', async () => {
    const router = createDevice('router-huawei', 0, 0) as Router;
    await answers(cli(router), [
      'system-view', 'aaa', 'local-user bob state block', 'local-user bob idle-timeout 5 30', 'local-user bob access-limit 2', 'local-user bob ftp-directory flash:/bob',
      'authentication-scheme SCH', 'authentication-mode radius local', 'quit', 'authorization-scheme AUT', 'authorization-mode local', 'quit',
      'domain corp', 'authentication-scheme SCH', 'authorization-scheme AUT', 'quit', 'quit',
      'user-interface console 0', 'authentication-mode password', 'set authentication password cipher Cons@1234', 'return',
    ]);
    const before = await router.executeCommand('display current-configuration');
    const back = await opened<Router>(saved(router));
    expect(await back.executeCommand('display current-configuration')).toBe(before);
    expect(back.getCredentialStore().get('bob')).toMatchObject({ disabled: true, idleTimeoutSeconds: 330, maxConcurrentSessions: 2, ftpDirectory: 'flash:/bob' });
    expect(back.getCredentialStore().authenticate('bob', 'bob')).toBe(false);
    expect(before).toMatch(/domain corp\n\s+authentication-scheme SCH\n\s+authorization-scheme AUT/);
    expect(before).toMatch(/user-interface console 0\n authentication-mode password/);
  });
});

describe('an Oracle database keeps who may do what', () => {
  const sql = (server: LinuxServer, login: string, statements: string) => server.executeCommandInSession(
    `sqlplus -s ${login} <<'EOF'\nSET HEADING OFF\nSET PAGESIZE 0\n${statements}\nEOF`, server.openShellSession({ user: 'oracle' }));
  const sysdba = (server: LinuxServer, statements: string) => sql(server, '/ as sysdba', statements);

  async function reopened(statements: readonly string[], prepare?: (server: LinuxServer) => Promise<void>) {
    const server = new LinuxServer('linux-server', 'ORA');
    getOracleDatabase(server.getId());
    for (const statement of statements) expect(await sysdba(server, statement)).not.toContain('ORA-');
    await prepare?.(server);
    const json = saved(server);
    return { server, open: async () => { resetAllOracleInstances(); return opened<LinuxServer>(json); } };
  }

  it('an altered DEFAULT profile does not stop the topology from opening', async () => {
    const { open } = await reopened(['ALTER PROFILE default LIMIT PASSWORD_REUSE_MAX 5;']);
    expect(await sysdba(await open(), "SELECT limit FROM dba_profiles WHERE profile='DEFAULT' AND resource_name='PASSWORD_REUSE_MAX';")).toContain('5');
  }, 30000);

  it('accounts: status, roles, proxies and the lock of a profile', async () => {
    const { server, open } = await reopened([
      'CREATE PROFILE strict LIMIT FAILED_LOGIN_ATTEMPTS 2 PASSWORD_LOCK_TIME 1;', 'CREATE USER zoe IDENTIFIED BY Zoe12345 PROFILE strict;', 'CREATE USER yan IDENTIFIED BY Yan12345;',
      'CREATE USER expi IDENTIFIED BY Expi1234 PASSWORD EXPIRE;', 'CREATE ROLE readers;', 'CREATE ROLE writers;', 'GRANT CREATE SESSION, readers, writers TO zoe;', 'GRANT CREATE SESSION TO yan;',
      'ALTER USER zoe DEFAULT ROLE readers;', 'ALTER USER zoe GRANT CONNECT THROUGH yan;', 'REVOKE CREATE SESSION FROM hr;',
    ], async (live) => { for (let attempt = 0; attempt < 2; attempt++) await sql(live, '-L zoe/wrong', 'SELECT 1 FROM dual;'); });
    const reads = [
      "SELECT username||' '||account_status FROM dba_users WHERE username IN ('ZOE','YAN','EXPI') ORDER BY 1;", "SELECT granted_role||' '||default_role FROM dba_role_privs WHERE grantee='ZOE' ORDER BY 1;",
      "SELECT proxy||'>'||client FROM proxy_users;",
    ];
    const before = await answers((statement) => sysdba(server, statement), reads);
    const back = await open();
    expect(await answers((statement) => sysdba(back, statement), reads)).toEqual(before);
    expect(before[0]).toMatch(/EXPI EXPIRED[^]*YAN OPEN[^]*ZOE LOCKED\(TIMED\)/);
    expect(before[2]).toContain('YAN>ZOE');
    expect(await sql(back, 'yan/Yan12345', 'SELECT user FROM dual;')).toContain('YAN');
    expect(await sql(back, 'zoe/Zoe12345', 'SELECT user FROM dual;')).toContain('ORA-28000');
  }, 60000);

  it('auditing and row-level security', async () => {
    const { server, open } = await reopened([
      'AUDIT CREATE SESSION;', 'AUDIT SELECT ON hr.employees BY ACCESS;', 'CREATE AUDIT POLICY pol1 ACTIONS SELECT ON hr.employees;', 'AUDIT POLICY pol1;',
      "BEGIN DBMS_RLS.ADD_POLICY('HR','EMPLOYEES','P1','SYS','F1','SELECT'); END;\n/", "BEGIN DBMS_FGA.ADD_POLICY('HR','EMPLOYEES','FGA1','salary>1','SALARY'); END;\n/",
    ]);
    const reads = [
      'SELECT audit_option FROM dba_stmt_audit_opts;', 'SELECT object_name FROM dba_obj_audit_opts;', "SELECT policy_name FROM audit_unified_enabled_policies WHERE policy_name='POL1';",
      'SELECT policy_name FROM dba_policies;', 'SELECT policy_name FROM dba_audit_policies;',
    ];
    const before = await answers((statement) => sysdba(server, statement), reads);
    const back = await open();
    expect(await answers((statement) => sysdba(back, statement), reads)).toEqual(before);
    for (const [index, expected] of ['CREATE SESSION', 'EMPLOYEES', 'POL1', 'P1', 'FGA1'].entries()) expect(before[index]).toContain(expected);
  }, 60000);

  it('witness: an untouched database writes nothing', async () => {
    const server = new LinuxServer('linux-server', 'ORA');
    getOracleDatabase(server.getId());
    expect(saved(server).devices[0].oracle).toBeUndefined();
  });
});
