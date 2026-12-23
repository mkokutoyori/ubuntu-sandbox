/**
 * orapwd and the password file measured on Oracle Database 19c 19.9 (docker, throwaway instance). Before: the shell answered "interactive Oracle utility", the terminal printed an
 * invented "created successfully" without writing anything, and the roster of V$PWFILE_USERS lived in memory, so deleting or recreating $ORACLE_HOME/dbs/orapw<SID> changed nothing:
 * SYS still connected through the listener with its old password. Discrimination (this file run against the sources of the parent commit): 19 of 20 cases fail. The one that passes either way is the witness: SYS connects through the listener with the shipped file and not with a wrong password.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { exportTopology, importTopology } from '@/store/topologySerializer';
import { restoreProductionDefaults } from '@/__tests__/support/productionDefaults';

const DBS = '/u01/app/oracle/product/19c/dbhome_1/dbs';
let server: LinuxServer;
let file: string;

const shOn = async (target: LinuxServer, command: string) => {
  const text = await target.executeCommand(`${command}; echo "rc=$?"`);
  return { text, lines: text.trimEnd().split('\n'), rc: Number(/rc=(\d+)\s*$/.exec(text)?.[1]) };
};
const sh = (command: string) => shOn(server, command);
const asOracle = (command: string) => sh(`su - oracle -c "${command.replace(/(["$])/g, '\\$1')}"`);
const sql = (text: string) => asSysdbaOn(server, text);
const asSysdbaOn = (target: LinuxServer, text: string) => target.executeCommand(`sqlplus -s / as sysdba <<'E'\nset feed off lines 200\n${text}\nE`);
const remote = async (logon: string) => (await sh(`echo 'select user from dual;' | sqlplus -L -s ${logon}@localhost:1521/ORCL as sysdba`)).text;
const roster = async () => (await sql("set head off\nselect username||' '||sysdba||' '||sysoper||' '||sysbackup from v$pwfile_users order by 1;")).split('\n').filter(Boolean);
const size = async () => Number((await sh(`stat -c %s ${file}`)).lines[0]);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'ORA');
  await sql('select 1 from dual;');
  const home = (await server.executeCommand('find / -name "orapwORCL" 2>/dev/null')).trim();
  file = home || `${DBS}/orapwORCL`;
});

describe('orapwd', () => {
  it('without argument, with an unknown keyword or without file= prints the usage and exits 1', async () => {
    const bare = await sh('orapwd');
    expect(bare.rc).toBe(1);
    expect(bare.lines[0]).toBe('Usage 1: orapwd file=<fname> force={y|n} asm={y|n}');
    expect(bare.lines.at(-2)).toBe('  There must be no spaces around the equal-to (=) character.');
    for (const wrong of ['bogus=1 file=/tmp/p password=Zz_2026pw', 'password=Zz_2026pw', 'file=/tmp/p password=Zz_2026pw format=11', 'file = /tmp/p']) expect((await sh(`orapwd ${wrong}`)).text).toBe(bare.text);
  });

  it('creates a file silently, 0640, whose size and format are those of 19c', async () => {
    expect(await sh('orapwd file=/tmp/p password=Zz_2026pw')).toMatchObject({ text: expect.stringMatching(/^rc=0\s*$/), rc: 0 });
    expect((await sh('stat -c "%a %s" /tmp/p; orapwd describe file=/tmp/p')).lines).toEqual(['640 6144', 'Password file Description : format=12.2 ', 'rc=0']);
    await sh('orapwd file=/tmp/q password=Zz_2026pw format=12');
    expect((await sh('stat -c "%a %s" /tmp/q; orapwd DESCRIBE FILE=/tmp/q')).lines).toEqual(['640 2048', 'Password file Description : format=12 ', 'rc=0']);
  });

  it('refuses an existing file, a missing directory and a file that is not one of its own', async () => {
    await sh('orapwd file=/tmp/p password=Zz_2026pw');
    expect((await sh('orapwd file=/tmp/p password=abc')).lines).toEqual(['', 'OPW-00005: File with same name exists - please delete or rename', 'rc=255']);
    expect((await sh('orapwd file=/tmp/p password=Zz_2026pw force=y')).rc).toBe(0);
    expect((await sh('orapwd file=/nope/p password=Zz_2026pw')).lines).toEqual(['', 'OPW-00001: Unable to open password-file', 'rc=255']);
    await sh('echo hello > /tmp/h');
    expect((await sh('orapwd describe file=/tmp/h')).lines).toEqual(['', 'OPW-00003: Unable to read password-file', 'rc=255']);
    expect((await sh('orapwd file=/tmp/n input_file=/tmp/h')).lines).toEqual(['', 'OPW-00025: Unable to read input_file /tmp/h.', 'rc=255']);
  });

  it.each([
    ['abc', 'contain at least 8 characters'], ['12345678_', 'contain at least 1 letter'], ['nodigits_x', 'contain at least 1 digit'],
    ['alllower1x', 'contain at least 1 special character'], ['sysSYS_12', 'not contain the username'],
  ])('refuses the password %s', async (password, reason) => {
    expect((await sh(`orapwd file=/tmp/p password=${password}`)).lines).toEqual(['', `OPW-00029: Password complexity failed for SYS user : Password must ${reason}.`, 'rc=255']);
  });

  it('asks for the password it was not given', async () => {
    expect((await sh('echo Zz_2026pw | orapwd file=/tmp/p')).lines).toEqual(['', 'Enter password for SYS: ', 'rc=0']);
    expect((await sh('orapwd file=/tmp/q < /dev/null')).rc).toBe(1);
  });
});

describe('orapwd typed in a terminal', () => {
  it('asks for the password at its own prompt and never shows it', async () => {
    const session = new LinuxTerminalSession('t', server);
    const enter = { key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false };
    for (const line of ['su - oracle', 'cd /tmp', 'orapwd file=p']) {
      session.setInput(line);
      session.handleKey(enter);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    const mode = session.currentInputMode as { type: string; promptText?: string };
    expect(mode).toMatchObject({ type: 'password', promptText: 'Enter password for SYS: ' });
    session.setPasswordBuf('Zz_2026pw');
    session.handleKey(enter);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(session.lines.map(line => line.text).join('\n')).not.toContain('Zz_2026pw');
    expect((await sh('stat -c "%U %a" /tmp/p')).lines[0]).toBe('oracle 640');
    expect((await sh('orapwd describe file=/tmp/p')).lines[0]).toBe('Password file Description : format=12.2 ');
  });
});

describe('the file decides, not the memory of the instance', () => {
  it('GRANT, ALTER USER and DROP USER write it; slots are added and never given back', async () => {
    await sh(`orapwd file=${file} password=Zz_2026pw force=y; chown oracle:oinstall ${file}`);
    await sql('create user zza identified by zza;\ngrant create session, sysdba to zza;');
    expect(await size()).toBe(11264);
    expect(await roster()).toEqual(['SYS TRUE TRUE FALSE', 'ZZA TRUE FALSE FALSE']);
    expect(await remote('zza/zza')).toContain('SYS');
    await sql('alter user zza identified by other1;');
    expect(await remote('zza/zza')).toContain('ORA-01017');
    expect(await remote('zza/other1')).toContain('SYS');
    await sql('grant sysbackup to zza;\nrevoke sysdba from zza;');
    expect(await roster()).toContain('ZZA FALSE FALSE TRUE');
    await sql('drop user zza;');
    expect(await roster()).toEqual(['SYS TRUE TRUE FALSE']);
    expect(await size()).toBe(11264);
  });

  it('without the file nobody is listed, nobody connects AS SYSDBA through the listener, GRANT is ORA-01994', async () => {
    await sql('create user zza identified by zza;\ngrant sysdba to zza;');
    await sh(`mv ${file} /tmp/saved`);
    expect(await roster()).toEqual([]);
    expect(await remote('sys/oracle')).toContain('ORA-01017');
    expect(await sql('grant sysoper to zza;')).toContain('ORA-01994: Password file missing or disabled');
    expect(await sql('revoke sysdba from zza;')).not.toContain('ORA-');
    await sh(`mv /tmp/saved ${file}`);
    expect(await roster()).toEqual(['SYS TRUE TRUE FALSE', 'ZZA TRUE FALSE FALSE']);
  });

  it('orapwd recreates it with SYS alone and the password given to orapwd', async () => {
    await sql('create user zza identified by zza;\ngrant sysdba to zza;');
    await sh(`rm ${file}`);
    await asOracle(`orapwd file=${file} password=Zz_2026pw`);
    expect(await roster()).toEqual(['SYS TRUE TRUE FALSE']);
    expect(await remote('sys/Zz_2026pw')).toContain('SYS');
    expect(await remote('sys/oracle')).toContain('ORA-01017');
    expect(await remote('zza/zza')).toContain('ORA-01017');
    expect(await sql('set head off\nselect 1 from v$pwfile_users where last_login is not null;')).toContain('1');
  });

  it('a file that is not a password file counts as missing', async () => {
    await sh(`echo hello > ${file}`);
    expect(await roster()).toEqual([]);
    expect(await sql('create user zza identified by zza;\ngrant sysdba to zza;')).toContain('ORA-01994');
  });

  it('format 12 knows neither the lock nor the profile, 12.2 shows both; a locked account is refused either way', async () => {
    for (const [format, expected] of [['12', 'OPEN|'], ['12.2', 'LOCKED|DEFAULT']]) {
      await asOracle(`orapwd file=${file} password=Zz_2026pw format=${format} force=y`);
      await sql('create user zza identified by zza;\ngrant sysdba to zza;\nalter user zza account lock;');
      expect(await sql("set head off\nselect account_status||'|'||password_profile from v$pwfile_users where username='ZZA';")).toContain(expected);
      expect(await remote('zza/zza')).toContain('ORA-28000: The account is locked.');
      await sql('drop user zza;');
    }
  });

  it('REMOTE_LOGIN_PASSWORDFILE=NONE disables it', async () => {
    await sql('alter system set remote_login_passwordfile=none scope=spfile;\nshutdown immediate\nstartup');
    expect(await roster()).toEqual([]);
    expect(await remote('sys/oracle')).toContain('ORA-01017');
  });

  it('external and global administrators are listed as such and need the 12.2 format', async () => {
    await asOracle(`orapwd file=${file} force=y password=Zz_2026pw 'sysdg=global(cn=x)'`);
    expect(await sql("set head off\nselect username||' '||sysdg||' '||external_name||' '||authentication_type from v$pwfile_users where username='SYSDG';")).toContain('SYSDG TRUE cn=x GLOBAL');
    expect((await sh("orapwd file=/tmp/p password=Zz_2026pw 'sysdg=external(bob)' format=12")).lines).toContain('OPW-00031: Specify 12.2 format for creating external user in the password file.');
  });

  it('a local user outside the dba group connects AS SYSDBA with the password of the file, not without', async () => {
    await sh('useradd -m zzu');
    const local = (logon: string) => sh(`su - zzu -c "echo 'select user from dual;' | sqlplus -L -s ${logon} as sysdba"`);
    expect((await local('sys/oracle')).text).toContain('SYS');
    expect((await local('sys/bad')).text).toContain('ORA-01017');
    expect((await local('/')).text).toContain('ORA-01017');
  });

  it('a saved topology keeps the file as it was left', async () => {
    restoreProductionDefaults();
    await asOracle(`orapwd file=${file} password=Zz_2026pw force=y`);
    await sql('create user zza identified by zza;\ngrant sysdba to zza;');
    const saved = JSON.parse(JSON.stringify(exportTopology('lab', new Map([[server.getId(), server]]), [])));
    const restored = [...(await importTopology(saved)).deviceInstances.values()][0] as LinuxServer;
    expect(await asSysdbaOn(restored, "set head off\nselect username||' '||sysdba from v$pwfile_users order by 1;")).toMatch(/SYS TRUE\s+ZZA TRUE/);
    expect((await shOn(restored, "echo 'select user from dual;' | sqlplus -L -s sys/Zz_2026pw@localhost:1521/ORCL as sysdba")).text).toContain('SYS');
    expect((await shOn(restored, "echo 'select user from dual;' | sqlplus -L -s sys/oracle@localhost:1521/ORCL as sysdba")).text).toContain('ORA-01017');
  });
});

describe('witness', () => {
  it('SYS connects AS SYSDBA through the listener with the shipped file, and a wrong password does not', async () => {
    expect(await remote('sys/oracle')).toContain('SYS');
    expect(await remote('sys/bad')).toContain('ORA-01017');
  });
});
