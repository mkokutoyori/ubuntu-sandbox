/**
 * RMAN channels measured on a 19c 19.9: `rman target /` holds two sessions, each channel is one more session whose SID is the one RMAN
 * prints, CLIENT_INFO names the channel, MODULE the last kind of work; a released channel keeps its session for the next allocation.
 * HOST takes a single or a double-quoted command and reports a failing one with RMAN-06135 and the wait status.
 *
 * Discriminated against 58781cad9: 7 of the 8 cases fail before the change. "end with it" passes either way (non-regression: with no
 * channel session there was none to leave behind).
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let server: LinuxServer;

beforeEach(async () => {
  resetAllOracleInstances();
  server = new LinuxServer('linux-server', 'ORA');
  await server.executeCommand('echo exit | sqlplus -s / as sysdba');
  await server.executeCommand(`cat > /tmp/s.sql <<'Q'
set pages 0 lines 300 trims on feed off
select '#'||s.sid||'|'||s.module||'|'||s.client_info||'|'||s.process||'|'||s.port||'|'||s.username from v$session s where s.program like 'rman%' order by s.sid;
exit
Q`);
  await server.executeCommand('chmod 644 /tmp/s.sql');
});

const LOOK = 'host "sqlplus -s / as sysdba @/tmp/s.sql";';
const DEFAULT_MODULE = 'rman@ORA (TNS V1-V3)';

interface Look { readonly sid: number; readonly module: string; readonly clientInfo: string; readonly process: string; readonly port: number; readonly user: string }

const rman = async (target: string, ...commands: string[]): Promise<{ output: string; looks: Look[][] }> => {
  await server.executeCommand(`cat > /tmp/c.rman <<'R'\n${commands.join('\n')}\nR`);
  const output = await server.executeCommand(`su - oracle -c 'rman target ${target} cmdfile=/tmp/c.rman'`);
  const looks: Look[][] = [];
  let previous = false;
  for (const line of output.split('\n')) {
    const row = /^#(\d+)\|(.*)\|(.*)\|(\d+)\|(\d+)\|(\w+)$/.exec(line.trim());
    if (row === null) { previous = false; continue; }
    if (!previous) looks.push([]);
    looks.at(-1)!.push({ sid: Number(row[1]), module: row[2], clientInfo: row[3], process: row[4], port: Number(row[5]), user: row[6] });
    previous = true;
  }
  return { output, looks };
};
const channelsOf = (look: Look[]): string[] => look.filter(row => row.clientInfo.includes('channel=')).map(row => `${row.sid} ${row.module} ${row.clientInfo}`);
const printedSid = (output: string, channel: string): number[] => [...output.matchAll(new RegExp(`channel ${channel}: SID=(\\d+)`, 'g'))].map(match => Number(match[1]));

describe('the sessions of RMAN', () => {
  it('are two at connection time, both of the rman process that ps shows without its arguments', async () => {
    const { output, looks } = await rman('/', LOOK, "host 'ps -eo pid,args | grep [r]man';");
    expect(looks[0].map(row => [row.module, row.clientInfo, row.port, row.user])).toEqual([[DEFAULT_MODULE, '', 0, 'SYS'], [DEFAULT_MODULE, '', 0, 'SYS']]);
    expect(output).toMatch(new RegExp(`^\\s*${looks[0][0].process} rman\\s*$`, 'm'));
    expect(looks[0][1].process).toBe(looks[0][0].process);
  });

  it('end with it', async () => {
    await rman('/', 'backup datafile 1;');
    expect(await server.executeCommand("su - oracle -c 'sqlplus -s / as sysdba @/tmp/s.sql'")).toBe('');
  });
});

describe('an automatic channel', () => {
  it('is the session whose SID is printed, kept between commands with the MODULE of its last work', async () => {
    const { output, looks } = await rman('/', 'backup datafile 1;', LOOK, 'backup incremental level 0 datafile 1;', LOOK, 'crosscheck backup;', LOOK, 'restore datafile 1 validate;', LOOK);
    const [sid, ...others] = printedSid(output, 'ORA_DISK_1');
    expect(others).toEqual([]);
    expect(looks.map(channelsOf)).toEqual([
      [`${sid} backup full datafile rman channel=ORA_DISK_1`], [`${sid} backup incr datafile rman channel=ORA_DISK_1`],
      [`${sid} backup incr datafile rman channel=ORA_DISK_1`], [`${sid} restore full datafile rman channel=ORA_DISK_1`],
    ]);
  });

  it('is released and allocated again on the same session by crosscheck archivelog', async () => {
    const { output, looks } = await rman('/', 'validate datafile 1;', 'crosscheck archivelog all;', LOOK);
    const sids = printedSid(output, 'ORA_DISK_1');
    expect(sids).toHaveLength(2);
    expect(new Set(sids).size).toBe(1);
    expect(channelsOf(looks[0])).toEqual([`${sids[0]} backup full datafile rman channel=ORA_DISK_1`]);
  });

  it('comes in as many sessions as the parallelism', async () => {
    const { output, looks } = await rman('/', 'configure device type disk parallelism 2;', 'backup datafile 1;', LOOK);
    const sids = [...printedSid(output, 'ORA_DISK_1'), ...printedSid(output, 'ORA_DISK_2')];
    expect(channelsOf(looks[0]).map(row => row.replace(/ .* rman/, ''))).toEqual([`${sids[0]} channel=ORA_DISK_1`, `${sids[1]} channel=ORA_DISK_2`]);
  });
});

describe('an allocated channel', () => {
  it('leaves its session to the next one, and carries the command id', async () => {
    const { output, looks } = await rman('/', 'run {', 'allocate channel c1 device type disk;', LOOK, "set command id to 'zzid';", 'backup datafile 1;', LOOK,
      'allocate channel c2 device type disk;', 'release channel c1;', LOOK, 'allocate channel c3 device type disk;', LOOK, '}', LOOK, 'validate datafile 1;');
    const [c1] = printedSid(output, 'c1');
    const [c2] = printedSid(output, 'c2');
    expect(c2).not.toBe(c1);
    expect(printedSid(output, 'c3')).toEqual([c1]);
    expect(printedSid(output, 'ORA_DISK_1')).toEqual([c1]);
    expect(looks.map(channelsOf)).toEqual([
      [`${c1} ${DEFAULT_MODULE} rman channel=c1`],
      [`${c1} backup full datafile id=zzid,rman channel=c1`],
      [`${c2} ${DEFAULT_MODULE} id=zzid,rman channel=c2`],
      [`${c1} backup full datafile id=zzid,rman channel=c3`, `${c2} ${DEFAULT_MODULE} id=zzid,rman channel=c2`],
      [],
    ]);
    expect(looks.at(-1)!.map(row => row.clientInfo).sort()).toEqual(['', '', '', 'id=zzid']);
  });
});

describe('HOST', () => {
  it('takes a double-quoted command, and a failing one is an error', async () => {
    const { output } = await rman('/', `host "echo it's";`, `host "echo 'a b'";`, "host 'exit 3';", "host 'echo never';");
    expect(output).toContain('RMAN-06135: error executing host command: Additional information: ');
    const { output: quoted } = await rman('/', `host "echo 'a b'";`, "host 'exit 3';", "host 'echo never';");
    expect(quoted).toContain('a b\nhost command complete\n');
    expect(quoted).toMatch(/host command complete\nRMAN-00571: =+\nRMAN-00569: =+ ERROR MESSAGE STACK FOLLOWS =+\nRMAN-00571: =+\nRMAN-06135: error executing host command: Additional information: 768$/m);
    expect(quoted.split('RMAN-06135')[1]).not.toContain('never');
  });
});

describe('through Oracle Net', () => {
  it('each session has its own connection', async () => {
    const { output, looks } = await rman('"sys/oracle@//localhost:1521/ORCL"', 'backup datafile 1;', LOOK);
    const [sid] = printedSid(output, 'ORA_DISK_1');
    expect(looks[0]).toHaveLength(3);
    expect(new Set(looks[0].map(row => row.port)).size).toBe(3);
    expect(looks[0].every(row => row.port > 1024 && row.process === looks[0][0].process)).toBe(true);
    expect(channelsOf(looks[0])).toEqual([`${sid} backup full datafile rman channel=ORA_DISK_1`]);
    expect(await server.executeCommand('ss -tn | grep 1521')).toBe('');
  });
});
