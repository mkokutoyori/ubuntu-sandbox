/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-package-execute holds three scripts typed at SQL*Plus and what the real server
 * answered: packages.sql (who may call the SYS packages: a CREATE SESSION user, a DBA whose role does not count inside a stored unit, a user
 * granted EXECUTE then revoked), grant-revoke.sql (GRANT and REVOKE on packages and directories by a plain user, by a DBA, by the owner of a
 * synonym) and resource-manager.sql (DBMS_RESOURCE_MANAGER without ADMINISTER RESOURCE MANAGER).
 * src/database/oracle/packages/sysPackageAccess.json is DBA_TAB_PRIVS and DBA_SYNONYMS of that server, for its 701 packages.
 *
 * Discriminated with git stash: 5 of 6 cases fall before the change. Passes either way: the WITNESS (the administrator removes the policy).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-package-execute');
const PASSWORD = 'Zmv#2026x';

let server: LinuxServer;

async function sqlplus(script: string): Promise<string[]> {
  const output = String(await server.executeCommand(`su - oracle -c "sqlplus -s / as sysdba" <<'EOF'\n${script}\nEOF`));
  return output.split('\n').filter(line => line.trim() !== '');
}

const layout = (lines: readonly string[]): string[] => lines.map(line => line.replace(/\t/g, ' ').replace(/ +/g, match => (line.trim() === '*' ? match : ' ')).trimEnd());
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');

beforeEach(() => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['packages', 'resource-manager', 'grant-revoke'])('%s.sql gets the same lines', async name => {
    const expected = layout(captured(`${name}.txt`).split('\n').filter(line => line.trim() !== ''));
    expect(layout(await sqlplus(`set pages 100 lines 160\n${captured(`${name}.sql`)}`))).toEqual(expected);
  });
});

describe('a security policy a plain user tries to remove', () => {
  const PROTECTED = [
    `create user zmv identified by "${PASSWORD}";`, 'grant create session to zmv;', 'create table hr.pay(id number, amount number) tablespace users;',
    'insert into hr.pay values (1, 100);', 'commit;', 'grant select on hr.pay to zmv;',
    "create function hr.nothing(s varchar2, o varchar2) return varchar2 as begin return '1=0'; end;\n/", "exec dbms_rls.add_policy('HR','PAY','HIDE','HR','NOTHING')",
  ].join('\n');
  const COUNTED = 'select count(*) c from hr.pay;';

  it('stays in place: DBMS_RLS is out of reach, the rows stay hidden', async () => {
    const out = await sqlplus(`set pages 0\n${PROTECTED}\nconnect zmv/"${PASSWORD}"\nexec dbms_rls.drop_policy('HR','PAY','HIDE')\n${COUNTED}`);
    expect(out.join('\n')).toContain("PLS-00201: identifier 'DBMS_RLS' must be declared");
    expect(out[out.length - 1].trim()).toBe('0');
  });

  it('WITNESS: the administrator removes it and the row comes back', async () => {
    const out = await sqlplus(`set pages 0\n${PROTECTED}\nexec dbms_rls.drop_policy('HR','PAY','HIDE')\nconnect zmv/"${PASSWORD}"\n${COUNTED}`);
    expect(out[out.length - 1].trim()).toBe('1');
  });
});

describe('EXECUTE taken back from PUBLIC', () => {
  it('closes a package everyone could call, and DBA_TAB_PRIVS says so', async () => {
    const out = await sqlplus(`set pages 0\ncreate user zmv identified by "${PASSWORD}";\ngrant create session to zmv;\nrevoke execute on dbms_random from public;\nselect 'left '||count(*) from dba_tab_privs where table_name='DBMS_RANDOM' and grantee='PUBLIC';\nconnect zmv/"${PASSWORD}"\nexec dbms_random.seed(1)`);
    expect(out).toContain('left 0');
    expect(out.join('\n')).toContain("PLS-00201: identifier 'DBMS_RANDOM' must be declared");
  });
});
