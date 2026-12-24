/*
 * Probe: measured on the e-commerce lab, `sudo -u bob sqlplus -s / as sysdba` and `sudo -u bob rman target /` ran as if bob belonged to the dba group: the batch
 * runner and the rman launcher never told the engine who the caller was, so the engine kept its default identity (an OS user in dba). The interactive SQL*Plus
 * terminal already gates the bequeath logon on group membership. Oracle Database Administrator's Guide, OS authentication: a logon AS SYSDBA with no
 * credentials needs the OS user to belong to the OSDBA group (dba); RMAN reports the refusal under RMAN-00554 and RMAN-04005. The launcher
 * now passes the shell user (name, primary group, dba membership, host). Recorded limit: the
 * super-user (uid 0) is admitted as an OSDBA, because every test machine runs as root without a dba group (TODO.md).
 *
 * Discriminated with git stash on src: 3 of 6 fall before the fix (sqlplus refusal, rman refusal, audit row); the witnesses (root is admitted by sqlplus and by rman) and the dba member pass either way.
 *
 * The refusal itself was later measured on 19.9 (an OS user of oinstall outside dba, with and without a password file, remote_login_passwordfile EXCLUSIVE
 * and NONE): it is ORA-01017, not ORA-01031, and it is audited as a CONNECT record with PRIVILEGE NONE and STATUS 1017 in the server process's .aud file,
 * with no row in DBA_AUDIT_TRAIL even under AUDIT SESSION. The three refusal cases follow that capture.
 *
 * `dgmgrl /` by the same user, measured on 19.9.1: ORA-01017 after the welcome line, a blank line, then "not logged on" for every command. The simulator's
 * dgmgrl still looked for ORA-01031 and, once the refusal became ORA-01017, connected the user. That case fails before the fix; the dba member witness
 * (`dgmgrl /` reaches the broker) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';

beforeEach(() => { resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); });

const sqlAs = (server: LinuxServer, user: string, body: string) => server.executeCommand(`sudo -iu ${user} sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`);
const rmanAs = (server: LinuxServer, user: string, body: string) => server.executeCommand(`sudo -iu ${user} rman target / <<'EOF'\n${body}\nEOF`);

async function machine(): Promise<LinuxServer> {
  const server = new LinuxServer('linux-server', 'DB');
  await server.executeCommand('groupadd dba');
  await server.executeCommand('useradd -m -G dba dbaop');
  await server.executeCommand('useradd -m intern');
  return server;
}

describe('a bequeath logon needs the dba group', () => {
  it('witness: root is admitted by sqlplus', async () => {
    const server = await machine();
    expect(await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nSELECT 1 FROM dual;\nEOF")).toMatch(/-{10}\s+1\b/);
  });

  it('witness: root is admitted by rman', async () => {
    const server = await machine();
    expect(await server.executeCommand("rman target / <<'EOF'\nSHOW RETENTION POLICY;\nEOF")).toContain('connected to target database');
  });

  it('a member of dba is admitted by sqlplus', async () => {
    const server = await machine();
    expect(await sqlAs(server, 'dbaop', 'SELECT 1 FROM dual;')).toMatch(/-{10}\s+1\b/);
  });

  it('a user outside dba is refused by sqlplus with ORA-01017', async () => {
    const server = await machine();
    const output = await sqlAs(server, 'intern', 'SELECT 1 FROM dual;');
    expect(output).toContain('ORA-01017: invalid username/password; logon denied');
    expect(output).not.toMatch(/-{10}\s+1\b/);
  });

  it('a user outside dba is refused by rman with RMAN-04005 and ORA-01017', async () => {
    const server = await machine();
    const output = await rmanAs(server, 'intern', 'SHOW RETENTION POLICY;');
    expect(output).toContain('RMAN-04005');
    expect(output).toContain('ORA-01017');
    expect(output).not.toContain('connected to target database');
  });

  it('a user outside dba is refused by dgmgrl with ORA-01017, and every command answers not logged on', async () => {
    const server = await machine();
    const out = String(await server.executeCommand(`sudo -iu intern dgmgrl / <<'EOF'\nshow configuration;\nEOF`));
    expect(out).toContain('Welcome to DGMGRL, type "help" for information.\nORA-01017: invalid username/password; logon denied\n\n');
    expect(out).toContain('not logged on');
    expect(out).not.toContain('Connected');
    expect(out).not.toContain('ORA-01031');
  });

  it('witness: a member of dba reaches the broker with dgmgrl', async () => {
    const server = await machine();
    const out = String(await server.executeCommand(`sudo -iu dbaop dgmgrl / <<'EOF'\nshow configuration;\nEOF`));
    expect(out).toContain('Connected');
    expect(out).not.toContain('not logged on');
  });

  it('the refusal is audited in the OS audit trail, not in DBA_AUDIT_TRAIL', async () => {
    const server = await machine();
    await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nAUDIT SESSION;\nEOF");
    await sqlAs(server, 'intern', 'SELECT 1 FROM dual;');
    const adump = String(await server.executeCommand('cat /u01/app/oracle/admin/ORCL/adump/*.aud'));
    expect(adump).toMatch(/CLIENT USER:\[6\] 'intern'\nCLIENT TERMINAL:\[\d+\] '[^']*'\nSTATUS:\[4\] '1017'/);
    const trail = await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nSELECT COUNT(*) FROM dba_audit_trail WHERE os_username = 'intern';\nEOF");
    expect(trail).toMatch(/-+\s+0\b/);
  });
});
