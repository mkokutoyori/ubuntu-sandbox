/*
 * Probe — SET ROLE ALL EXCEPT and the failed-login lock against Oracle Database Free 23.26.4 (docker), same script on both sides.
 * Measured gaps, closed here: (1) SET ROLE ALL EXCEPT <role> answered ORA-01979 for an excepted role that has a password, where the real
 * database does not look at the excepted names at all (an ungranted role and a role that does not exist are accepted too) and answers
 * "Role set."; (2) with FAILED_LOGIN_ATTEMPTS 3 the third wrong password answered ORA-28000 where the real database answers ORA-01017
 * and locks the account, ORA-28000 coming from the next attempt; (3) an account locked by failed logins under a finite PASSWORD_LOCK_TIME is
 * LOCKED(TIMED) in DBA_USERS, a DBA lock stays LOCKED.
 * Discrimination (git stash of the sources): 5 of 7 cases fall before the fix; the witnesses (a password role still demands its password,
 * a DBA lock stays LOCKED) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let shell: SqlPlusSubShell;
const run = (sql: string): string => shell.processLine(sql).output.join('\n');
const status = (user: string): string => run(`SELECT account_status FROM dba_users WHERE username = '${user}';`);

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); resetAllOracleInstances(); Logger.reset();
  const server = new LinuxServer('linux-server', 'sec', 100, 100);
  shell = SqlPlusSubShell.create(server, ['system/oracle']).subShell;
  run('CREATE PROFILE p_lock LIMIT FAILED_LOGIN_ATTEMPTS 3 PASSWORD_LOCK_TIME 1;');
  run('CREATE USER u1 IDENTIFIED BY "Passw0rd#1" PROFILE p_lock;');
  run('CREATE USER u2 IDENTIFIED BY "Passw0rd#2";');
  run('GRANT CREATE SESSION TO u1, u2;');
  run('CREATE ROLE r_pw IDENTIFIED BY "Rolepw#1";');
  run('CREATE ROLE r_plain;');
  run('GRANT r_pw, r_plain TO u2;');
});

describe('SET ROLE ALL EXCEPT', () => {
  const asU2 = (): void => { run('CONNECT u2/Passw0rd#2'); };
  it('WITNESS: a role with a password still demands it', () => {
    asU2();
    expect(run('SET ROLE r_pw;')).toContain('ORA-01979');
  });
  it('an excepted role that has a password is accepted', () => {
    asU2();
    expect(run('SET ROLE ALL EXCEPT r_pw;')).toContain('Role set.');
  });
  it('an excepted role that is not granted is accepted', () => {
    run('CREATE ROLE r_other;');
    asU2();
    expect(run('SET ROLE ALL EXCEPT r_other;')).toContain('Role set.');
  });
  it('an excepted role that does not exist is accepted', () => {
    asU2();
    expect(run('SET ROLE ALL EXCEPT nosuch;')).toContain('Role set.');
  });
});

describe('failed-login lock', () => {
  it('the attempt that reaches the limit answers ORA-01017, the next one ORA-28000', () => {
    const answers = [1, 2, 3].map(() => run('CONNECT u1/wrong'));
    expect(answers.every((text) => text.includes('ORA-01017'))).toBe(true);
    expect(run('CONNECT u1/Passw0rd#1')).toContain('ORA-28000');
  });
  it('the account is LOCKED(TIMED) while PASSWORD_LOCK_TIME is finite', () => {
    for (let i = 0; i < 3; i++) run('CONNECT u1/wrong');
    run('CONNECT system/oracle');
    expect(status('U1')).toContain('LOCKED(TIMED)');
  });
  it('WITNESS: a DBA lock stays LOCKED', () => {
    run('ALTER USER u2 ACCOUNT LOCK;');
    expect(status('U2')).not.toContain('(TIMED)');
    expect(status('U2')).toContain('LOCKED');
  });
});
