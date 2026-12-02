/**
 * Coherence between the commands that change redo log groups and datafile state and the queries and files that must show them, measured against Oracle Database Free
 * 23.26.4 (docker): ALTER DATABASE ADD LOGFILE answered "Database altered." and changed nothing (V$LOG, V$LOGFILE and the disk ignored the group), DROP LOGFILE and the MEMBER
 * forms were not handled, V$LOGFILE.STATUS repeated the group status where a healthy member has none, and V$DATAFILE.ENABLED said AVAILABLE where Oracle says READ WRITE,
 * READ ONLY or DISABLED. Discrimination (git stash of the tracked sources): all 11 cases fall before the fix; the lab itself is proven sound by the first case, which reads the three
 * seeded groups through the same queries, and by the SWITCH LOGFILE and online-tablespace reads that the rest build on.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;
const ORADATA = '/u01/app/oracle/oradata/ORCL';

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const sh = (command: string) => server.executeCommand(command);
const groups = async () => (await sql('SELECT group# FROM v$log ORDER BY 1;')).split('\n').map((line) => line.trim()).filter((line) => /^\d+$/.test(line)).map(Number);

describe('online redo log groups', () => {
  it('the seeded database has three groups, one member each, and a healthy member has no status', async () => {
    expect(await groups()).toEqual([1, 2, 3]);
    const members = await sql('SELECT group#, type, status FROM v$logfile ORDER BY 1;');
    expect(members).toMatch(/1\s+ONLINE\s*\n/);
    expect(members).not.toMatch(/CURRENT|UNUSED/);
  });

  it('ADD LOGFILE GROUP shows in V$LOG with its size, in V$LOGFILE and on the disk', async () => {
    expect(await sql(`ALTER DATABASE ADD LOGFILE GROUP 4 ('${ORADATA}/redo04.log') SIZE 10M;`)).toContain('Database altered.');
    expect(await groups()).toEqual([1, 2, 3, 4]);
    expect(await sql('SELECT bytes, members, status FROM v$log WHERE group# = 4;')).toMatch(/10485760\s+1\s+UNUSED/);
    expect(await sql('SELECT member FROM v$logfile WHERE group# = 4;')).toContain(`${ORADATA}/redo04.log`);
    expect(await sh(`ls ${ORADATA}`)).toContain('redo04.log');
  });

  it('ADD LOGFILE without a number picks the next group', async () => {
    await sql(`ALTER DATABASE ADD LOGFILE ('${ORADATA}/redo04.log') SIZE 10M;`);
    expect(await groups()).toEqual([1, 2, 3, 4]);
  });

  it('adding a group that exists is refused with ORA-01184', async () => {
    expect(await sql(`ALTER DATABASE ADD LOGFILE GROUP 2 ('${ORADATA}/x.log') SIZE 10M;`)).toMatch(/ORA-01184: logfile group 2 already exists/);
    expect(await groups()).toEqual([1, 2, 3]);
  });

  it('a new group enters the rotation of log switches', async () => {
    await sql(`ALTER DATABASE ADD LOGFILE GROUP 4 ('${ORADATA}/redo04.log') SIZE 10M;`);
    await sql('ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;');
    expect(await sql('SELECT status FROM v$log WHERE group# = 4;')).toContain('CURRENT');
  });

  it('DROP LOGFILE GROUP removes the group from the views and keeps the file, as Oracle does', async () => {
    await sql(`ALTER DATABASE ADD LOGFILE GROUP 4 ('${ORADATA}/redo04.log') SIZE 10M;`);
    expect(await sql('ALTER DATABASE DROP LOGFILE GROUP 4;')).toContain('Database altered.');
    expect(await groups()).toEqual([1, 2, 3]);
    expect(await sql('SELECT COUNT(*) FROM v$logfile WHERE group# = 4;')).toMatch(/COUNT\(\*\)\s+-+\s+0\b/);
    expect(await sh(`ls ${ORADATA}`)).toContain('redo04.log');
  });

  it('DROP LOGFILE of the current group is ORA-01623, of an unknown group ORA-00359', async () => {
    expect(await sql('ALTER DATABASE DROP LOGFILE GROUP 1;')).toMatch(/ORA-01623: log 1 is current log for instance ORCL \(thread 1\)[\s\S]*ORA-00312: online log 1 thread 1/);
    expect(await sql('ALTER DATABASE DROP LOGFILE GROUP 9;')).toMatch(/ORA-00359: logfile group 9 does not exist/);
  });

  it('a second member shows in V$LOG.MEMBERS and V$LOGFILE, and the last member of a group cannot be dropped', async () => {
    await sql(`ALTER DATABASE ADD LOGFILE MEMBER '${ORADATA}/redo01b.log' TO GROUP 1;`);
    expect(await sql('SELECT members FROM v$log WHERE group# = 1;')).toMatch(/\b2\b/);
    expect(await sql('SELECT COUNT(*) FROM v$logfile WHERE group# = 1;')).toMatch(/COUNT\(\*\)\s+-+\s+2\b/);
    expect(await sql(`ALTER DATABASE DROP LOGFILE MEMBER '${ORADATA}/redo01b.log';`)).toContain('Database altered.');
    expect(await sql(`ALTER DATABASE DROP LOGFILE MEMBER '${ORADATA}/redo01.log';`)).toMatch(/ORA-00361: cannot remove last log member/);
    expect(await sql(`ALTER DATABASE DROP LOGFILE MEMBER '${ORADATA}/nope.log';`)).toMatch(/ORA-00360: not a logfile member/);
  });
});

describe('V$DATAFILE.ENABLED follows the tablespace state', () => {
  const enabled = async () => (await sql("SELECT status, enabled FROM v$datafile WHERE name LIKE '%users01%';")).replace(/\s+/g, ' ');

  it('an online tablespace is ONLINE and READ WRITE', async () => {
    expect(await enabled()).toContain('ONLINE READ WRITE');
  });

  it('an offline tablespace is OFFLINE and DISABLED', async () => {
    await sql('ALTER TABLESPACE users OFFLINE;');
    expect(await enabled()).toContain('OFFLINE DISABLED');
  });

  it('a read only tablespace is ONLINE and READ ONLY', async () => {
    await sql('ALTER TABLESPACE users READ ONLY;');
    expect(await enabled()).toContain('ONLINE READ ONLY');
    await sql('ALTER TABLESPACE users READ WRITE;');
    expect(await enabled()).toContain('ONLINE READ WRITE');
  });
});
