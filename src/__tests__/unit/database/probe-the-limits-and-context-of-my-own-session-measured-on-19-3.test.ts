/*
 * USER_PASSWORD_LIMITS, USER_RESOURCE_LIMITS and SESSION_CONTEXT did not exist (ORA-00942) although the Oracle
 * administration book sends its reader to them. Measured on 19.3 (container ora19): the two limit views read the
 * profile of the current schema and replace DEFAULT by the value of the DEFAULT profile, days cut at four decimals,
 * a missing verify function shown as the word NULL; SESSION_CONTEXT is V$CONTEXT without CON_ID.
 *
 * Before the change 4 of the 5 cases fall. Passes either way: DBA_PROFILES still says DEFAULT (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;

const sqlplus = async (logon: string, ...lines: string[]): Promise<string> => {
  await server.executeCommand(`cat > /tmp/q.sql <<'X'\nSET LINESIZE 200 PAGESIZE 50 FEEDBACK OFF\nCOLUMN limit FORMAT a12\n${lines.join('\n')}\nX`);
  return server.executeCommand(`su - oracle -c "sqlplus -s ${logon} < /tmp/q.sql"`);
};

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'db1');
  await sqlplus('/ as sysdba',
    'CREATE PROFILE zprof LIMIT FAILED_LOGIN_ATTEMPTS 3 PASSWORD_LIFE_TIME 90 SESSIONS_PER_USER 2 PASSWORD_LOCK_TIME 1/24;',
    'CREATE USER zlim IDENTIFIED BY "Zlim_2026_abc" PROFILE zprof;',
    'GRANT CREATE SESSION TO zlim;');
});

const mine = (...lines: string[]): Promise<string> => sqlplus('/ as sysdba', 'CONNECT zlim/"Zlim_2026_abc"', ...lines);

describe('the limits and the context of my own session, as measured on 19.3', () => {
  it('USER_PASSWORD_LIMITS resolves DEFAULT, for an account that holds CREATE SESSION alone', async () => {
    const output = await mine('SELECT * FROM user_password_limits;');
    expect(output.split('\n').filter(line => /^[A-Z_]+ +\S+$/.test(line)).map(line => line.trim().split(/\s+/))).toEqual([
      ['RESOURCE_NAME', 'LIMIT'], ['FAILED_LOGIN_ATTEMPTS', '3'], ['PASSWORD_LIFE_TIME', '90'], ['PASSWORD_REUSE_TIME', 'UNLIMITED'],
      ['PASSWORD_REUSE_MAX', 'UNLIMITED'], ['PASSWORD_VERIFY_FUNCTION', 'NULL'], ['PASSWORD_LOCK_TIME', '.0416'],
      ['PASSWORD_GRACE_TIME', '7'], ['INACTIVE_ACCOUNT_TIME', 'UNLIMITED'],
    ]);
  });

  it('USER_RESOURCE_LIMITS lists the nine resources in the order of the resource map', async () => {
    const output = await mine('SELECT * FROM user_resource_limits;');
    expect([...output.matchAll(/^([A-Z_]+) +(\d+|UNLIMITED)$/gm)].map(([, name, limit]) => `${name} ${limit}`)).toEqual([
      'COMPOSITE_LIMIT UNLIMITED', 'SESSIONS_PER_USER 2', 'CPU_PER_SESSION UNLIMITED', 'CPU_PER_CALL UNLIMITED',
      'LOGICAL_READS_PER_SESSION UNLIMITED', 'LOGICAL_READS_PER_CALL UNLIMITED', 'IDLE_TIME UNLIMITED', 'CONNECT_TIME UNLIMITED',
      'PRIVATE_SGA UNLIMITED',
    ]);
  });

  it('an altered DEFAULT profile reaches the account that inherits from it', async () => {
    await sqlplus('/ as sysdba', 'ALTER PROFILE DEFAULT LIMIT IDLE_TIME 30;');
    expect(await mine("SELECT limit FROM user_resource_limits WHERE resource_name = 'IDLE_TIME';")).toMatch(/^30$/m);
  });

  it('SESSION_CONTEXT shows the attributes the session has set, and nothing before', async () => {
    const output = await sqlplus('/ as sysdba',
      'CREATE CONTEXT zbadge USING sys.zset;',
      "CREATE OR REPLACE PROCEDURE sys.zset IS BEGIN DBMS_SESSION.SET_CONTEXT('ZBADGE', 'SERVICE', 'compta'); END;", '/',
      'SET FEEDBACK ON', 'COLUMN namespace FORMAT a10', 'COLUMN attribute FORMAT a10', 'COLUMN value FORMAT a10',
      'SELECT * FROM session_context;', 'EXEC sys.zset', 'SELECT * FROM session_context;');
    expect(output).toMatch(/no rows selected[\s\S]*^NAMESPACE +ATTRIBUTE +VALUE *$[\s\S]*^ZBADGE +SERVICE +compta *$/m);
  });

  it('DBA_PROFILES keeps the word DEFAULT', async () => {
    expect(await sqlplus('/ as sysdba', "SELECT limit FROM dba_profiles WHERE profile = 'ZPROF' AND resource_name = 'IDLE_TIME';")).toMatch(/^DEFAULT$/m);
  });
});
