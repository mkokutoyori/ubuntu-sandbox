/*
 * Probe: going back in time with RMAN. Texts measured on Oracle 19.3 EE (container ora19, captures p7 and p8 of the session): `executing command: SET
 * until clause` with no kind, ORA-01589 on a plain open, ORA-16005 on OPEN READ ONLY, LIST INCARNATION after RESETLOGS. SCN_TO_TIMESTAMP, TIMESTAMP_TO_SCN
 * and ORA_ROWSCN follow the 19c SQL reference; RMAN-20207 and RESET DATABASE TO INCARNATION the 19c error messages and backup reference.
 *   - SET UNTIL TIME "TO_DATE('...','...')", with or without arithmetic, was refused (RMAN-01009).
 *   - an absolute date was read as UTC whatever the time zone of the host.
 *   - after STARTUP FORCE MOUNT, opening with RESETLOGS wrote the memory of the crashed instance over the recovered files.
 *   - RECOVER ignored SET UNTIL RESTORE POINT and rolled forward to the end, error included.
 *   - UNTIL SCN n included the change of SCN n (19c RMAN reference: noninclusive limit); RESETLOGS_CHANGE# is n + 1 (p7).
 *   - RESET DATABASE TO INCARNATION answered without changing anything (texts of p18: RMAN-03009, ORA-19910, ORA-19902, RMAN-20008, ORA-19909, ORPHAN).
 *   - after OPEN RESETLOGS, a restore could take a backup of the abandoned branch, and RECOVER replayed its redo: the mistake came back.
 *
 * Discriminated with git stash on src: 11 of the 12 cases fall before the fix. The complete recovery that replays the mistake passes either way: it is the WITNESS
 * that proves the lab restores and rolls forward soundly.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import type { Equipment } from '@/network';
import { MACAddress, resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { Logger } from '@/network/core/Logger';
import { VirtualTimeScheduler, __setDefaultScheduler } from '@/events/Scheduler';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { useNetworkStore } from '@/store/networkStore';
import { buildRefuge, type RefugeLab } from '@/labs/rmanZeroToHero/build';
import { BACKUP_MOUNT, HOSTS } from '@/labs/rmanZeroToHero/plan';
import { restoreProductionDefaults } from '../../support/productionDefaults';

let clock: VirtualTimeScheduler;
let lab: RefugeLab;
let database: Equipment;
let commandFiles = 0;

beforeEach(async () => {
  clock = new VirtualTimeScheduler();
  __setDefaultScheduler(clock);
  restoreProductionDefaults();
  resetAllOracleInstances();
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  EquipmentRegistry.resetInstance();
  Logger.reset();
  useNetworkStore.getState().clearAll();
  lab = await buildRefuge();
  database = lab.devices.get(HOSTS.oracle.device) as Equipment;
  await lab.bench.shell(database, 'mount -a');
  await lab.bench.writeFile(database, '/home/oracle/archivelog.sql', 'SHUTDOWN IMMEDIATE\nSTARTUP MOUNT\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nEXIT');
  await lab.bench.shell(database, 'su - oracle -c "sqlplus -s / as sysdba @/home/oracle/archivelog.sql"');
});

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return lab.bench.shell(database, `su - oracle -c "rman target / cmdfile=${path}"`);
}

async function sql(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.sql`;
  await lab.bench.writeFile(database, path, [...statements, 'EXIT'].join('\n'));
  return lab.bench.shell(database, `su - oracle -c "sqlplus -s / as sysdba @${path}"`);
}

const scalar = async (statement: string): Promise<string> => (await sql('SET PAGESIZE 0', 'SET FEEDBACK OFF', statement)).split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^SQL\*Plus|^Version|^Copyright|^Connected|^Oracle|^Disconnected|^Last/.test(line))[0] ?? '';
const names = async (): Promise<string> => scalar("SELECT 'n=' || LISTAGG(name, ',') WITHIN GROUP (ORDER BY name) FROM system.pets;");
const wait = (minutes: number): void => clock.advance(minutes * 60_000);
const wallClock = async (): Promise<string> => scalar("SELECT TO_CHAR(SYSDATE, 'DD/MM/YYYY HH24:MI:SS') FROM dual;");
const until = (clause: string): string[] => ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RUN {', `SET UNTIL ${clause};`, 'RESTORE DATABASE;', 'RECOVER DATABASE;', '}'];
const petsThenBackup = async (): Promise<void> => {
  await sql('CREATE TABLE system.pets (name VARCHAR2(10)) TABLESPACE users;', "INSERT INTO system.pets VALUES ('Rex');", 'COMMIT;');
  await rman("BACKUP DATABASE FORMAT '/home/oracle/%U';");
  wait(10);
  await sql("INSERT INTO system.pets VALUES ('Coco');", 'COMMIT;');
  wait(10);
};

describe('SET UNTIL TIME', () => {
  it.each(['UTC', 'Europe/Paris'])('stops at a TO_DATE written in the time zone of the host (%s)', async (zone) => {
    await lab.bench.shell(database, `timedatectl set-timezone ${zone}`);
    await petsThenBackup();
    const target = await wallClock();
    wait(10);
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    const output = await rman(...until(`TIME "TO_DATE('${target}', 'DD/MM/YYYY HH24:MI:SS')"`));
    expect(output).toMatch(/^executing command: SET until clause$/m);
    expect(output).toMatch(/^Finished recover at /m);
    const refused = await sql('ALTER DATABASE OPEN;', 'ALTER DATABASE OPEN READ ONLY;');
    expect(refused).toMatch(/^ORA-01589: must use RESETLOGS or NORESETLOGS option for database open$/m);
    expect(refused).toMatch(/^ORA-16005: database requires recovery$/m);
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
  });

  it('evaluates SYSDATE - 5/1440', async () => {
    await petsThenBackup();
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    wait(2);
    await rman(...until("TIME 'SYSDATE - 5/1440'"), 'ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
  });

  it('WITNESS: a complete recovery replays the mistake', async () => {
    await petsThenBackup();
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    await rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RESTORE DATABASE;', 'RECOVER DATABASE;', 'ALTER DATABASE OPEN;');
    expect(await names()).toBe('n=Medor,Medor');
  });
});

describe('SET UNTIL SCN', () => {
  it('stops before the SCN it names: the SCN of the mistake leaves the mistake out', async () => {
    await petsThenBackup();
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    const mistake = (await scalar("SELECT 's=' || MAX(ORA_ROWSCN) FROM system.pets;")).slice(2);
    await rman(...until(`SCN ${mistake}`), 'ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
    expect(await scalar("SELECT 'd=' || (resetlogs_change# - " + mistake + ") FROM v$database;")).toBe('d=1');
  });
});

describe('a restore point', () => {
  it('brings back a table dropped after it', async () => {
    await petsThenBackup();
    await sql('CREATE RESTORE POINT before_cleaning;');
    wait(5);
    await sql('DROP TABLE system.pets PURGE;');
    const output = await rman(...until('RESTORE POINT before_cleaning'), 'ALTER DATABASE OPEN RESETLOGS;');
    expect(output).toMatch(/^Statement processed$/m);
    expect(await names()).toBe('n=Coco,Rex');
  });

  it('holds after STARTUP FORCE: instance recovery does not write the abandoned changes back', async () => {
    await petsThenBackup();
    expect(await sql('CREATE RESTORE POINT before_cleaning;', 'COLUMN time FORMAT a32', 'SELECT time FROM v$restore_point;')).toMatch(/^\d\d-[A-Z]{3}-\d\d \d\d\.\d\d\.\d\d\.000000000 [AP]M$/m);
    wait(5);
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    await rman('STARTUP FORCE MOUNT;', ...until('RESTORE POINT before_cleaning').slice(2), 'ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
  });
});

describe('finding the instant', () => {
  it('ORA_ROWSCN and SCN_TO_TIMESTAMP date the last change of a table, TIMESTAMP_TO_SCN is the way back', async () => {
    await petsThenBackup();
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;');
    const changed = await wallClock();
    wait(30);
    await sql('CREATE TABLE system.other (n NUMBER) TABLESPACE users;', 'INSERT INTO system.other VALUES (1);', 'COMMIT;');
    expect(await scalar("SELECT TO_CHAR(SCN_TO_TIMESTAMP(MAX(ORA_ROWSCN)), 'DD/MM/YYYY HH24:MI') FROM system.pets;")).toBe(changed.slice(0, 16));
    expect(await scalar("SELECT 'd=' || (MAX(ORA_ROWSCN) - TIMESTAMP_TO_SCN(SYSDATE - 20/1440)) FROM system.pets;")).toBe('d=0');
    expect(await sql('SELECT SCN_TO_TIMESTAMP(999999999) FROM dual;')).toContain('ORA-08181: specified number is not a valid system change number');
    expect(await sql('SELECT SCN_TO_TIMESTAMP(MAX(ORA_ROWSCN)) FROM system.pets;')).toMatch(/^\d\d-[A-Z]{3}-\d\d \d\d\.\d\d\.\d\d\.000000000 [AP]M$/m);
  });
});

describe('incarnations', () => {
  it('refuses an instant before RESETLOGS, until the database is reset to the former incarnation', async () => {
    await petsThenBackup();
    const early = await wallClock();
    wait(10);
    await sql("INSERT INTO system.pets VALUES ('Bella');", 'COMMIT;');
    wait(10);
    const late = await wallClock();
    wait(10);
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
    wait(10);
    const at = (text: string): string => `TIME "TO_DATE('${text}', 'DD/MM/YYYY HH24:MI:SS')"`;
    await rman(...until(at(early)), 'ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
    wait(10);
    expect(await rman(...until(at(late)))).toMatch(/^RMAN-20207: UNTIL TIME or RECOVERY WINDOW is before RESETLOGS time$/m);
    const back = await rman('RESET DATABASE TO INCARNATION 1;', 'LIST INCARNATION;', ...until(at(late)).slice(2), 'ALTER DATABASE OPEN RESETLOGS;', 'LIST INCARNATION;');
    expect(back).toMatch(/^database reset to incarnation 1$/m);
    expect(back).toMatch(/^1\s+1\s+ORCL\s+\d+\s+CURRENT 1 /m);
    expect(back).toMatch(/^2\s+2\s+ORCL\s+\d+\s+ORPHAN  /m);
    expect(back).toMatch(/^3\s+3\s+ORCL\s+\d+\s+CURRENT /m);
    expect(await names()).toBe('n=Bella,Coco,Rex');
    expect(await scalar("SELECT 'p=' || prior_incarnation# FROM v$database_incarnation WHERE status = 'CURRENT';")).toBe('p=1');
  });

  it('numbers the new branch from the instant that was reached, and never replays the abandoned one', async () => {
    await petsThenBackup();
    const reached = Number((await scalar("SELECT 's=' || current_scn FROM v$database;")).slice(2));
    const target = await wallClock();
    wait(10);
    await sql("UPDATE system.pets SET name = 'Medor';", 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;');
    await rman("BACKUP DATABASE FORMAT '/home/oracle/late_%U';");
    wait(10);
    await rman(...until(`TIME "TO_DATE('${target}', 'DD/MM/YYYY HH24:MI:SS')"`), 'ALTER DATABASE OPEN RESETLOGS;');
    const reset = Number((await scalar("SELECT 's=' || resetlogs_change# FROM v$database_incarnation WHERE status = 'CURRENT';")).slice(2));
    expect(Math.abs(reset - reached)).toBeLessThan(5);
    wait(10);
    await sql("INSERT INTO system.pets VALUES ('Bella');", 'COMMIT;');
    const output = await rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RESTORE DATABASE;', 'RECOVER DATABASE;', 'ALTER DATABASE OPEN;');
    expect(output).toContain('channel ORA_DISK_1: reading from backup piece /home/oracle/');
    expect(output).not.toContain('late_');
    expect(await names()).toBe('n=Bella,Coco,Rex');
  });

  it('RESET DATABASE is refused open, without a key, and with an unknown key', async () => {
    const refusal = /^RMAN-03009: failure of reset database command on default channel at /m;
    const opened = await rman('RESET DATABASE TO INCARNATION 1;');
    expect(opened).toMatch(refusal);
    expect(opened).toMatch(/^ORA-19910: can not change recovery target incarnation in control file$/m);
    const mounted = await rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RESET DATABASE TO INCARNATION 99;');
    expect(mounted).toMatch(refusal);
    expect(mounted).toMatch(/^ORA-19902: incarnation key 99 not found$/m);
    expect(await rman('RESET DATABASE;')).toMatch(/^RMAN-20008: incarnation key must be specified in NOCATALOG mode$/m);
  });

  it('RECOVER without RESTORE refuses the files of the abandoned branch', async () => {
    await petsThenBackup();
    const target = await wallClock();
    wait(10);
    await rman(...until(`TIME "TO_DATE('${target}', 'DD/MM/YYYY HH24:MI:SS')"`), 'ALTER DATABASE OPEN RESETLOGS;');
    const output = await rman('SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'RESET DATABASE TO INCARNATION 1;', 'RECOVER DATABASE;');
    expect(output).toMatch(/^ORA-19909: datafile 1 belongs to an orphan incarnation$/m);
    expect(await sql('ALTER DATABASE OPEN;')).toMatch(/^ORA-01589: /m);
  });
});
