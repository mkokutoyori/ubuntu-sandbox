/**
 * `sqlplus user/pwd@//localhost:1521/ORCL` measured on a 19c 19.9 listener: a real loopback connection, seen the same way by V$SESSION
 * (PORT, PROCESS), ss (sqlplus on one end, the dedicated server on the other), ps (logon string blanked) and listener.log; tnsping sends
 * a ping, which is no connection; SQL*Plus bind variables work through Oracle Net.
 *
 * Discriminated against bbc20d8e3: 9 of the 12 cases fail before the change. The three that pass either way are the RMAN one
 * (the path was in memory; over a really remote target the tablespace names were lost), "leaves neither process
 * nor connection behind" (non-regression: nothing existed, so nothing was left) and the REFCURSOR one (non-regression of the in-memory
 * path the connection used to take).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const LOG = '/u01/app/oracle/diag/tnslsnr/*/listener/trace/listener.log';
let server: LinuxServer;

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
});

const script = async (logon: string, ...lines: string[]): Promise<string[]> => {
  await server.executeCommand(`cat > /tmp/q.sql <<'Q'\nset pages 0 lines 300 trims on feed off\n${lines.join('\n')}\nexit\nQ`);
  return (await server.executeCommand(`su - oracle -c 'sqlplus -s ${logon} @/tmp/q.sql'`)).split('\n').map(line => line.trimEnd()).filter(line => line !== '');
};
const SESSION = "select s.port||' '||s.process||' '||p.spid from v$session s, v$process p where p.addr = s.paddr and s.sid = sys_context('userenv','sid');";
const LOOPBACK = '"system/oracle@//localhost:1521/ORCL"';

describe('a loopback session', () => {
  it('V$SESSION and ss agree on the port, the client and the dedicated server', async () => {
    const [session, ...sockets] = await script(LOOPBACK, SESSION, 'host ss -tnp | grep 1521');
    const [port, client, spid] = session.split(' ');
    expect(Number(port)).toBeGreaterThan(1024);
    expect(sockets).toHaveLength(2);
    expect(sockets.find(line => line.includes('"sqlplus"'))).toMatch(new RegExp(`127\\.0\\.0\\.1:${port}\\s+127\\.0\\.0\\.1:1521\\s+users:\\(\\("sqlplus",pid=${client},`));
    expect(sockets.find(line => line.includes('"oracle_'))).toMatch(new RegExp(`127\\.0\\.0\\.1:1521\\s+127\\.0\\.0\\.1:${port}\\s+users:\\(\\("oracle_${spid}_orcl",pid=${spid},`));
  });

  it('ps shows both processes, the logon string blanked', async () => {
    const [session, ...processes] = await script(LOOPBACK, SESSION, "host ps -eo pid,args | grep 'sqlplus\\|LOCAL=NO' | grep -v grep");
    const [, client, spid] = session.split(' ');
    expect(processes.map(line => line.trimStart())).toEqual([`${client} sqlplus -s ${' '.repeat(LOOPBACK.length - 2)} @/tmp/q.sql`, `${spid} oracleORCL (LOCAL=NO)`]);
  });

  it('leaves neither process nor connection behind', async () => {
    await script(LOOPBACK, SESSION);
    expect(await server.executeCommand("ps -eo args | grep 'sqlplus\\|LOCAL=NO' | grep -v grep; ss -tn | grep 1521")).toBe('');
  });

  it('a bequeath session has no port, and the PROCESS that ps shows', async () => {
    const [session, listed] = await script('/ as sysdba', SESSION, 'host ps -eo pid,comm | grep sqlplus');
    expect(session.split(' ')[0]).toBe('0');
    expect(listed.trim()).toBe(`${session.split(' ')[1]} sqlplus`);
  });

  it('a background process is its own client process', async () => {
    const rows = await script('/ as sysdba', "select s.process||' '||p.spid from v$session s, v$process p where p.addr = s.paddr and s.type = 'BACKGROUND';");
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.filter(row => new Set(row.split(' ')).size !== 1)).toEqual([]);
  });
});

describe('listener.log', () => {
  it('names the client program, its user, its port and the service as typed', async () => {
    const [session] = await script(LOOPBACK, SESSION);
    await server.executeCommand("su - oracle -c 'echo exit | sqlplus -s -l a/b@//localhost:1521/nosuch'");
    const lines = (await server.executeCommand(`cat ${LOG}`)).split('\n');
    const stamp = String.raw`\d{2}-[A-Z]{3}-\d{4} \d{2}:\d{2}:\d{2}`;
    const from = String.raw`\(CID=\(PROGRAM=sqlplus\)\(HOST=ORA\)\(USER=oracle\)\)\) \* \(ADDRESS=\(PROTOCOL=tcp\)\(HOST=127\.0\.0\.1\)\(PORT=`;
    const established = lines.findIndex(line => line.includes('* establish * ORCL * 0'));
    expect(lines.slice(0, established).findLast(line => /^\d{4}-/.test(line))).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}[+-]\d{2}:\d{2}$/);
    expect(lines[established]).toMatch(new RegExp(`^${stamp} \\* \\(CONNECT_DATA=\\(SERVICE_NAME=ORCL\\)${from}${session.split(' ')[0]}\\)\\) \\* establish \\* ORCL \\* 0$`));
    const refused = lines.findIndex(line => new RegExp(`^${stamp} \\* \\(CONNECT_DATA=\\(SERVICE_NAME=nosuch\\)${from}\\d+\\)\\) \\* establish \\* nosuch \\* 12514$`).test(line));
    expect(lines[refused + 1]).toBe('TNS-12514: TNS:listener does not currently know of service requested in connect descriptor');
  });

  it('a tnsping is a ping, not a connection', async () => {
    expect(await server.executeCommand("su - oracle -c 'tnsping //localhost:1521/nosuch'")).toMatch(/OK \(\d+ msec\)/);
    expect(await server.executeCommand(`cat ${LOG}`)).toMatch(/ \* ping \* 0$/m);
    expect(await server.executeCommand(`grep -c establish ${LOG}`)).toMatch(/^0/);
    expect(await server.executeCommand('lsnrctl services')).toContain('"DEDICATED" established:0 refused:0');
  });
});

describe('a database link', () => {
  const LINK = "create database link l connect to system identified by oracle using '//localhost:1521/ORCL';";

  it('is a connection of the dedicated server, not of sqlplus', async () => {
    const [own, , linked, socket] = await script('/ as sysdba', SESSION, `${LINK}\nselect 'link' from dual@l;`,
      "select s.port||' '||s.process||' '||s.program||' '||s.username from v$session s where s.port > 0;", 'host ss -tnp | grep "127.0.0.1:1521  *users.*oracle\\|:1521 .*oracle" | grep -v "127.0.0.1:1521  *127"');
    const spid = own.split(' ')[2];
    expect(linked).toMatch(new RegExp(`^\\d+ ${spid} oracle@ORA \\(TNS V1-V3\\) SYSTEM$`));
    expect(socket).toContain(`127.0.0.1:${linked.split(' ')[0]}`);
    expect(socket).toContain(`("oracle_${spid}_orcl",pid=${spid},`);
    expect(await server.executeCommand(`cat ${LOG}`)).toContain('(CID=(PROGRAM=oracle)(HOST=ORA)(USER=oracle))');
    expect(await server.executeCommand('ss -tn | grep 1521')).toBe('');
  });

  it('belongs to one session, and its connection serves the next one that opens it', async () => {
    const opened = await script('/ as sysdba', LINK, 'select 1 from dual@l;', 'host echo "select count(*) from v\\$dblink;" | sqlplus -s / as sysdba | grep 0',
      "select db_link||' '||in_transaction from v$dblink;");
    expect(opened.map(line => line.trim())).toEqual(['1', '0', 'L YES']);
    expect((await script('/ as sysdba', 'select 2 from dual@l;')).map(line => line.trim())).toEqual(['2']);
  });
});

describe('RMAN through Oracle Net', () => {
  it('names the tablespace of each datafile', async () => {
    const output = await server.executeCommand("su - oracle -c \"echo 'report schema; backup tablespace users;' | rman target sys/oracle@//localhost:1521/ORCL\"");
    expect(output).toMatch(/^4\s+\d+\s+USERS\s+NO\s/m);
    expect(output).toContain('Finished backup at');
  });
});

describe('bind variables through Oracle Net', () => {
  it('a block reads and writes them, RETURNING too', async () => {
    const output = await script(LOOPBACK,
      'variable v number', 'variable c varchar2(20)', 'exec :v := 41', "begin :v := :v + 1; :c := 'net'; end;", '/', 'print v c',
      'create table tb (a number);', 'insert into tb values (:v) returning a * 2 into :v;', 'print v', 'drop table tb purge;');
    expect(output.map(line => line.trim())).toEqual(['42', 'net', '84']);
  });

  it('a REFCURSOR comes back with its rows, an infinite BINARY_DOUBLE unharmed', async () => {
    const output = await script(LOOPBACK, 'variable r refcursor', "begin open :r for select 'row '||level from dual connect by level <= 2; end;", '/', 'print r', "select to_binary_double('INF') from dual;");
    expect(output.map(line => line.trim())).toEqual(['row 1', 'row 2', 'Inf']);
  });
});
