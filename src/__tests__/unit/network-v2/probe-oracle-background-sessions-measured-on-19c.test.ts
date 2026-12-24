/**
 * Background sessions measured on a 19c 19.9: every background process of V$PROCESS has its session in V$SESSION (SID, spid, SYS$BACKGROUND),
 * V$BGPROCESS names them with its PADDR, V$SYSSTAT `logons current` counts V$SESSION, V$RESOURCE_LIMIT `processes` counts V$PROCESS, and
 * V$LICENSE counts the user sessions only.
 *
 * Discriminated against the commit before: the 7 cases fail.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
});

const ask = async (...lines: string[]): Promise<string[]> => {
  await server.executeCommand(`cat > /tmp/q.sql <<'Q'\nset pages 0 lines 300 trims on feed off\n${lines.join('\n')}\nexit\nQ`);
  return (await server.executeCommand("su - oracle -c 'sqlplus -s / as sysdba @/tmp/q.sql'")).split('\n').map(line => line.trim()).filter(line => line !== '');
};
const NAMES_FROM_PROCESSES = "select pname||' '||spid from v$process where background = '1' order by pname;";
const NAMES_FROM_SESSIONS = "select p.pname||' '||s.process from v$session s, v$process p where p.addr = s.paddr and s.type = 'BACKGROUND' order by p.pname;";

describe('the sessions of the background processes', () => {
  it('are as many as the processes, which ps shows too', async () => {
    const processes = await ask(NAMES_FROM_PROCESSES);
    expect(processes.length).toBeGreaterThan(8);
    expect(await ask(NAMES_FROM_SESSIONS)).toEqual(processes);
    const listed = (await server.executeCommand('ps -eo args,pid | grep "^ora_"')).split('\n').map(line => /^ora_(\w+)_\w+\s+(\d+)$/.exec(line.trim())).map(row => `${row?.[1].toUpperCase()} ${row?.[2]}`);
    expect(listed.sort()).toEqual([...processes].sort());
  });

  it('have distinct SIDs, those of the user sessions included', async () => {
    const [count, distinct] = await ask('select count(*) from v$session;', 'select count(distinct sid) from v$session;');
    expect(Number(count)).toBeGreaterThan(9);
    expect(distinct).toBe(count);
  });

  it('gain one with a process started later', async () => {
    const [before, after, logged] = await ask(
      "select count(*) from v$session where type = 'BACKGROUND';", "alter database enable block change tracking using file '/u01/app/oracle/oradata/ORCL/bct.f';",
      "select count(*) from v$session where type = 'BACKGROUND';", "select substr(program, -6)||' '||service_name from v$session where program like '%(CTWR)';",
    );
    expect(Number(after)).toBe(Number(before) + 1);
    expect(logged).toBe('(CTWR) SYS$BACKGROUND');
  });

  it('logged on when the instance started', async () => {
    expect(await ask("select count(distinct s.logon_time - i.startup_time) from v$session s, v$instance i where s.type = 'BACKGROUND';",
      "select max(abs(s.logon_time - i.startup_time)) from v$session s, v$instance i where s.type = 'BACKGROUND';")).toEqual(['1', '0']);
  });
});

describe('the counts', () => {
  it('agree between V$SESSION, V$SYSSTAT, V$RESOURCE_LIMIT and V$PROCESS', async () => {
    const [sessions, logons, limited, processes, limitedProcesses] = await ask('select count(*) from v$session;', "select value from v$sysstat where name = 'logons current';",
      "select current_utilization from v$resource_limit where resource_name = 'sessions';", 'select count(*) from v$process;',
      "select current_utilization from v$resource_limit where resource_name = 'processes';");
    expect([logons, limited]).toEqual([sessions, sessions]);
    expect(limitedProcesses).toBe(processes);
  });

  it('V$LICENSE counts the user sessions, and has no limit by default', async () => {
    const [nested, own] = await ask('host echo "select sessions_current from v\\$license;" | sqlplus -s / as sysdba | grep "[0-9]"',
      "select sessions_max||' '||sessions_warning||' '||sessions_current||' '||sessions_highwater from v$license;");
    expect(nested).toBe('2');
    expect(own).toBe('0 0 1 2');
  });
});

describe('V$BGPROCESS', () => {
  it('points to the process, in the words of 19c', async () => {
    const rows = await ask("select b.name||'|'||b.description||'|'||b.pserial#||'|'||to_char(b.error) from v$bgprocess b, v$process p where p.addr = b.paddr and p.pname = b.name and b.name in ('PMON', 'LGWR', 'CKPT', 'MMNL') order by 1;",
      "select b.name||'|'||b.paddr||'|'||b.pserial# from v$bgprocess b where b.name = 'MRP0';");
    expect(rows).toEqual(['CKPT|checkpoint|1|448', 'LGWR|Redo etc.|1|448', 'MMNL|Manageability Monitor Process 2|1|448', 'PMON|process cleanup|1|448', 'MRP0|00|0']);
  });
});
