/*
 * Probe: losing the control files and the SPFILE. Texts measured on Oracle 19.3 EE (container ora19, captures p20 to p28 of the session).
 *   - V$DATABASE and every view read from the control file answered in NOMOUNT (ORA-01507 on a real instance, the caret under the view).
 *   - RESTORE CONTROLFILE FROM AUTOBACKUP found the piece without a DBID, and with a wrong one; the recovery area search was not printed.
 *   - OPEN RESETLOGS was accepted without recovery and lost the rows of the online redo; V$DATABASE.CONTROLFILE_TYPE stayed CURRENT.
 *   - RECOVER printed no implicit crosscheck and did not list the online redo groups it needs with a backup control file.
 *   - a restored control file kept knowing the backups and the archived logs made after it.
 *   - STARTUP without a parameter file worked; RMAN had no dummy instance to restore the SPFILE from.
 *   - SHUTDOWN IMMEDIATE ignored a lost control file; RMAN SHUTDOWN printed three stages whatever the state.
 *   - ALTER DATABASE BACKUP CONTROLFILE TO TRACE or TO 'file' wrote nothing; V$BACKUP_SPFILE did not exist.
 *
 * Discriminated with git stash on src: 15 of the 17 cases fall before the fix. Two pass either way: "checks the backups only once" (it reads an absence) and the
 * WITNESS, a clean stop and start that proves the lab, its row and its autobackup are sound.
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
import { HOSTS } from '@/labs/rmanZeroToHero/plan';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const ORADATA = '/u01/app/oracle/oradata/ORCL';
const DBS = '/u01/app/oracle/product/19c/dbhome_1/dbs';
const FORMAT = "SET CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/home/oracle/%F';";

let lab: RefugeLab;
let database: Equipment;
let commandFiles = 0;

beforeEach(async () => {
  __setDefaultScheduler(new VirtualTimeScheduler());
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
  await sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;',
    'CREATE TABLE system.pets (name VARCHAR2(10)) TABLESPACE users;', "INSERT INTO system.pets VALUES ('Rex');", 'COMMIT;');
  await rman('CONFIGURE CONTROLFILE AUTOBACKUP ON;', "CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/home/oracle/%F';", "BACKUP DATABASE FORMAT '/home/oracle/%U';");
});

const shell = (command: string): Promise<string> => lab.bench.shell(database, command);

async function rman(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.rman`;
  await lab.bench.writeFile(database, path, statements.join('\n'));
  return shell(`su - oracle -c "rman target / cmdfile=${path}"`);
}

async function sql(...statements: string[]): Promise<string> {
  const path = `/home/oracle/probe_${++commandFiles}.sql`;
  await lab.bench.writeFile(database, path, [...statements, 'EXIT'].join('\n'));
  return shell(`su - oracle -c "sqlplus -s / as sysdba @${path}"`);
}

const scalar = async (statement: string): Promise<string> => (await sql('SET PAGESIZE 0', 'SET FEEDBACK OFF', statement)).split('\n').map((line) => line.trim()).filter((line) => line !== '')[0] ?? '';
const names = (): Promise<string> => scalar("SELECT 'n=' || LISTAGG(name, ',') WITHIN GROUP (ORDER BY name) FROM system.pets;");
const dbid = (): Promise<string> => scalar('SELECT dbid FROM v$database;');
const loseControlFiles = async (): Promise<string> => {
  await shell(`rm ${ORADATA}/control01.ctl ${ORADATA}/control02.ctl`);
  return sql('SHUTDOWN ABORT', 'STARTUP');
};
const restoreControlFile = (id: string, ...after: string[]): Promise<string> => rman(`SET DBID ${id};`, 'RUN {', FORMAT, 'RESTORE CONTROLFILE FROM AUTOBACKUP;', '}', ...after);

describe('the control files are lost', () => {
  it('leaves the instance started, where the views read from the control file answer ORA-01507', async () => {
    expect(await loseControlFiles()).toContain('ORA-00205: error in identifying control file, check alert log for more info');
    const out = await sql('SELECT status FROM v$instance;', 'SELECT name FROM v$database;', 'SELECT group# FROM v$log;', 'SELECT name FROM v$controlfile;', 'ALTER DATABASE OPEN;');
    expect(out).toContain('STARTED');
    expect(out).toContain('SELECT name FROM v$database\n                 *\nERROR at line 1:\nORA-01507: database not mounted');
    expect(out).toContain('SELECT group# FROM v$log\n                   *\nERROR at line 1:\nORA-01507: database not mounted');
    expect(out).toContain('no rows selected');
    expect(out).toContain('ALTER DATABASE OPEN\n*\nERROR at line 1:\nORA-01507: database not mounted');
  });

  it('demands FROM AUTOBACKUP, then the DBID', async () => {
    await loseControlFiles();
    const bare = await rman('RESTORE CONTROLFILE;');
    expect(bare).toMatch(/Starting restore at \S+\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\nchannel ORA_DISK_1: SID=\d+ device type=DISK\n/);
    expect(bare).toContain('RMAN-06563: control file or SPFILE must be restored using FROM AUTOBACKUP');
    const anonymous = await rman('RESTORE CONTROLFILE FROM AUTOBACKUP;');
    expect(anonymous).toContain([
      'recovery area destination: /u01/app/oracle/fast_recovery_area',
      'database name (or database unique name) used for search: ORCL',
      'channel ORA_DISK_1: no AUTOBACKUPS found in the recovery area',
      'AUTOBACKUP search with format "%F" not attempted because DBID was not set',
    ].join('\n'));
    expect(anonymous).toContain('RMAN-06172: no AUTOBACKUP found or specified handle is not a valid copy or piece');
    const formatted = await rman('RUN {', FORMAT, 'RESTORE CONTROLFILE FROM AUTOBACKUP;', '}');
    expect(formatted).toContain('AUTOBACKUP search with format "/home/oracle/%F" not attempted because DBID was not set');
  });

  it('looks for the autobackup of the DBID it is given, seven days back', async () => {
    await loseControlFiles();
    const out = await restoreControlFile('1234567890');
    expect(out.match(/looking for AUTOBACKUP on day: \d{8}/g)).toHaveLength(7);
    expect(out).toContain('channel ORA_DISK_1: no AUTOBACKUP in 7 days found');
    expect(out).toContain('RMAN-06172');
  });

  it('recovers through the online redo and opens with RESETLOGS without losing a row', async () => {
    const id = await dbid();
    await sql("INSERT INTO system.pets VALUES ('Coco');", 'COMMIT;');
    await loseControlFiles();
    const restored = await restoreControlFile(id, 'ALTER DATABASE MOUNT;');
    expect(restored).toMatch(new RegExp(`looking for AUTOBACKUP on day: \\d{8}\\nchannel ORA_DISK_1: AUTOBACKUP found: (/home/oracle/c-${id}-\\d{8}-\\d\\d)\\nchannel ORA_DISK_1: restoring control file from AUTOBACKUP \\1\\nchannel ORA_DISK_1: control file restore from AUTOBACKUP complete\\noutput file name=${ORADATA}/control01.ctl\\noutput file name=${ORADATA}/control02.ctl\\nFinished restore at`));
    expect(restored).toContain('released channel: ORA_DISK_1\nStatement processed');
    expect(await sql('SELECT controlfile_type, open_resetlogs FROM v$database;')).toMatch(/BACKUP\s+ALLOWED/);
    expect(await sql('ALTER DATABASE OPEN;')).toContain('ORA-01589: must use RESETLOGS or NORESETLOGS option for database open');
    expect(await sql('ALTER DATABASE OPEN RESETLOGS;')).toContain(`ORA-01194: file 1 needs more recovery to be consistent\nORA-01110: data file 1: '${ORADATA}/system01.dbf'`);
    const recovered = await rman('RECOVER DATABASE;');
    expect(recovered).toMatch(/Starting recover at \S+\nStarting implicit crosscheck backup at \S+\nusing target database control file instead of recovery catalog\nallocated channel: ORA_DISK_1\n.*\nCrosschecked \d+ objects\nFinished implicit crosscheck backup at \S+\n\nStarting implicit crosscheck copy at \S+\nusing channel ORA_DISK_1\nFinished implicit crosscheck copy at \S+\n\nsearching for all files in the recovery area\ncataloging files\.\.\.\nno files cataloged\n\nusing channel ORA_DISK_1\n\nstarting media recovery\n\n/);
    expect(recovered).toMatch(new RegExp(`archived log for thread 1 with sequence (\\d+) is already on disk as file (${ORADATA}/redo\\d+\\.log)\\narchived log file name=\\2 thread=1 sequence=\\1\\nmedia recovery complete`));
    await rman('ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Rex');
    expect(await sql('SELECT controlfile_type, open_resetlogs FROM v$database;')).toMatch(/CURRENT\s+NOT ALLOWED/);
  });

  it('checks the backups only once after the restored control file is mounted', async () => {
    const id = await dbid();
    await loseControlFiles();
    await restoreControlFile(id, 'ALTER DATABASE MOUNT;', 'RECOVER DATABASE;');
    expect(await rman('RECOVER DATABASE;')).not.toContain('implicit crosscheck');
  });

  it('forgets the logs archived after the autobackup, then applies and records them again', async () => {
    const id = await dbid();
    await sql(...['Coco', 'Milo', 'Luna', 'Nala', 'Oslo'].flatMap((name) => [`INSERT INTO system.pets VALUES ('${name}');`, 'COMMIT;', 'ALTER SYSTEM SWITCH LOGFILE;']));
    const logs = "SELECT 'logs=' || COUNT(*) FROM v$archived_log;";
    const before = await scalar(logs);
    await loseControlFiles();
    await restoreControlFile(id, 'ALTER DATABASE MOUNT;');
    expect(Number((await scalar(logs)).slice(5))).toBe(Number(before.slice(5)) - 5);
    const out = await rman('RESTORE DATABASE;', 'RECOVER DATABASE;');
    expect(out.match(/implicit crosscheck backup/g)).toHaveLength(2);
    expect(await scalar(logs)).not.toBe('logs=0');
    expect(out).toMatch(/archived log file name=\/u01\/app\/oracle\/\S+\.dbf thread=1 sequence=\d+/);
    expect(out).not.toMatch(/already on disk as file \S+\.dbf/);
    await sql('ALTER DATABASE OPEN RESETLOGS;');
    expect(await names()).toBe('n=Coco,Luna,Milo,Nala,Oslo,Rex');
  });

  it('refuses a control file older than the last RESETLOGS', async () => {
    const id = await dbid();
    const autobackup = (await shell('ls /home/oracle')).split(/\s+/).find((file) => file.startsWith(`c-${id}`)) as string;
    await loseControlFiles();
    await restoreControlFile(id, 'ALTER DATABASE MOUNT;', 'RECOVER DATABASE;', 'ALTER DATABASE OPEN RESETLOGS;');
    await loseControlFiles();
    const out = await rman(`RESTORE CONTROLFILE FROM '/home/oracle/${autobackup}';`, 'ALTER DATABASE MOUNT;', 'RECOVER DATABASE;');
    expect(out).toContain('channel ORA_DISK_1: restoring control file\nchannel ORA_DISK_1: restore complete, elapsed time: 00:00:01\noutput file name=');
    expect(out).toContain('media recovery failed');
    expect(out).toContain('alter database recover\n if needed start until cancel using backup controlfile\nORA-00283: recovery session canceled due to errors\nORA-19909: datafile 1 belongs to an orphan incarnation');
    expect(await sql('ALTER DATABASE OPEN RESETLOGS;')).toContain('ORA-01190: control file or data file 1 is from before the last RESETLOGS');
  });

  it('keeps the instance up when one copy is lost, and starts again from the other', async () => {
    await shell(`rm ${ORADATA}/control02.ctl`);
    expect(await sql('SHUTDOWN IMMEDIATE')).toContain(`ORA-00210: cannot open the specified control file\nORA-00202: control file: '${ORADATA}/control02.ctl'\nORA-27041: unable to open file\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 3`);
    expect(await names()).toBe('n=Rex');
    await sql('SHUTDOWN ABORT');
    await shell(`su - oracle -c "cp ${ORADATA}/control01.ctl ${ORADATA}/control02.ctl"`);
    expect(await sql('STARTUP')).toContain('Database opened.');
    expect(await names()).toBe('n=Rex');
  });
});

describe('the SPFILE is lost', () => {
  it('starts a dummy instance and restores the SPFILE from its autobackup', async () => {
    const id = await dbid();
    await sql('SHUTDOWN IMMEDIATE');
    await shell(`rm ${DBS}/spfileORCL.ora`);
    expect(await sql('STARTUP')).toContain(`ORA-01078: failure in processing system parameters\nLRM-00109: could not open parameter file '${DBS}/initORCL.ora'`);
    const started = await rman('STARTUP NOMOUNT;', 'RESTORE SPFILE FROM AUTOBACKUP;');
    expect(started.match(/connected to target database \(not started\)/g)).toHaveLength(1);
    expect(started).toContain(`startup failed: ORA-01078: failure in processing system parameters\nLRM-00109: could not open parameter file '${DBS}/initORCL.ora'\n\nstarting Oracle instance without parameter file for retrieval of spfile\nOracle instance started\n\nTotal System Global Area`);
    expect(started).toContain('RMAN-06495: must explicitly specify DBID with SET DBID command');
    const restored = await rman(`SET DBID ${id};`, 'RUN {', FORMAT, 'RESTORE SPFILE FROM AUTOBACKUP;', '}', 'STARTUP FORCE;');
    expect(restored).toContain('connected to target database: DUMMY (not mounted)');
    expect(restored).toContain('channel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete');
    expect(restored).not.toContain('recovery area destination');
    expect(restored).toContain('Oracle instance started\ndatabase mounted\ndatabase opened\n\nTotal System Global Area');
    expect(await scalar("SELECT value FROM v$parameter WHERE name = 'spfile';")).toBe(`${DBS}/spfileORCL.ora`);
    expect(await names()).toBe('n=Rex');
  });

  it('breaks ALTER SYSTEM SET while the instance runs, not CREATE PFILE FROM MEMORY', async () => {
    await shell(`rm ${DBS}/spfileORCL.ora`);
    expect(await sql('ALTER SYSTEM SET open_cursors = 400;')).toMatch(new RegExp(`ORA-01565: error in identifying file\\s+'${DBS}/spfileORCL.ora'\\nORA-27037: unable to obtain file status`));
    expect(await sql("CREATE PFILE='/tmp/p.ora' FROM MEMORY;", "CREATE SPFILE FROM MEMORY;")).toMatch(/File created\.[\s\S]*ORA-32002: cannot create SPFILE already being used by the instance/);
  });

  it('starts from a text parameter file, which cannot record SCOPE=SPFILE', async () => {
    await sql("CREATE PFILE='/home/oracle/p.ora' FROM SPFILE;", 'SHUTDOWN IMMEDIATE');
    expect(await sql("STARTUP PFILE='/home/oracle/nowhere.ora'")).toMatch(/LRM-00109: could not open parameter file '\/home\/oracle\/nowhere\.ora'\s+ORA-01078/);
    expect(await sql("STARTUP PFILE='/home/oracle/p.ora'")).toContain('Database opened.');
    expect(await sql('ALTER SYSTEM SET open_cursors = 400 SCOPE=SPFILE;')).toContain('ORA-32001: write to SPFILE requested but no SPFILE is in use');
    expect(await sql('ALTER SYSTEM SET open_cursors = 400;', "CREATE SPFILE FROM PFILE='/home/oracle/p.ora';")).toMatch(/System altered\.[\s\S]*File created\./);
  });

  it('demands TO while the instance runs on its SPFILE', async () => {
    const piece = `/home/oracle/${(await shell('ls /home/oracle')).split(/\s+/).find((file) => file.startsWith('c-'))}`;
    expect(await rman(`RESTORE SPFILE FROM '${piece}';`)).toContain('RMAN-06564: must use the TO clause when the instance is started with SPFILE');
    expect(await rman(`RESTORE SPFILE TO '/tmp/s.ora' FROM '${piece}';`)).toContain(`channel ORA_DISK_1: restoring spfile from AUTOBACKUP ${piece}\nchannel ORA_DISK_1: SPFILE restore from AUTOBACKUP complete\nFinished restore at`);
  });
});

describe('ALTER DATABASE BACKUP CONTROLFILE', () => {
  it('writes the statements that would create the control file again', async () => {
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '/tmp/ctl.sql';")).toContain('Database altered.');
    const script = await shell('cat /tmp/ctl.sql');
    expect(script).toContain('--     Set #1. NORESETLOGS case');
    expect(script).toContain('CREATE CONTROLFILE REUSE DATABASE "ORCL" NORESETLOGS  ARCHIVELOG\n    MAXLOGFILES 16');
    expect(script).toContain('RECOVER DATABASE USING BACKUP CONTROLFILE\n\n-- Database can now be opened zeroing the online logs.\nALTER DATABASE OPEN RESETLOGS;');
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '/tmp/ctl.sql';")).toContain("ORA-01277: file '/tmp/ctl.sql' already exists");
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '/tmp/ctl.sql' REUSE NORESETLOGS;")).toContain('Database altered.');
    expect(await shell('cat /tmp/ctl.sql')).not.toContain('Set #1');
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO TRACE AS '/nowhere/ctl.sql';")).toContain("ORA-01278: error creating file '/nowhere/ctl.sql'\nORA-27300: OS system dependent operation:open failed failed with status: 2\nORA-27301: OS failure message: No such file or directory\nORA-27302: failure occurred at: SlfFopen1");
  });

  it('writes a binary copy that RESTORE CONTROLFILE accepts', async () => {
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO '/home/oracle/ctl.bkp';")).toContain('Database altered.');
    expect(await sql("ALTER DATABASE BACKUP CONTROLFILE TO '/home/oracle/ctl.bkp';")).toContain('ORA-01580: error creating control backup file /home/oracle/ctl.bkp\nORA-27038: created file already exists\nAdditional information: 1');
    await loseControlFiles();
    expect(await rman("RESTORE CONTROLFILE FROM '/home/oracle/ctl.bkp';")).toContain(`channel ORA_DISK_1: copied control file copy\noutput file name=${ORADATA}/control01.ctl\noutput file name=${ORADATA}/control02.ctl\nFinished restore at`);
  });
});

describe('the views and the stages', () => {
  it('describes the control files, their sections and the SPFILE backups', async () => {
    expect(await scalar("SELECT is_recovery_dest_file || ',' || block_size || ',' || file_size_blks || ',' || con_id FROM v$controlfile WHERE ROWNUM = 1;")).toBe('NO,16384,972,0');
    expect(await scalar("SELECT 'n=' || COUNT(*) FROM v$controlfile_record_section;")).toBe('n=42');
    expect(await scalar("SELECT record_size || ',' || records_total FROM v$controlfile_record_section WHERE type = 'BACKUP PIECE';")).toBe('780,2090');
    expect(await scalar("SELECT 'n=' || COUNT(*) || ',' || MAX(bytes) || ',' || MAX(db_unique_name) FROM v$backup_spfile;")).toBe('n=1,32768,ORCL');
  });

  it('prints in RMAN only the stages the instance goes through', async () => {
    const out = await rman('SHUTDOWN IMMEDIATE;', 'STARTUP NOMOUNT;', 'STARTUP MOUNT;', 'SHUTDOWN IMMEDIATE;', 'STARTUP NOMOUNT;', 'SHUTDOWN IMMEDIATE;');
    expect(out).toContain('database closed\ndatabase dismounted\nOracle instance shut down');
    expect(out).toContain('database is already started\ndatabase mounted\n');
    expect(out.match(/database closed/g)).toHaveLength(1);
    expect(out.match(/database dismounted/g)).toHaveLength(2);
    expect(out.match(/Oracle instance shut down/g)).toHaveLength(3);
  });
});

it('WITNESS: a clean stop and start of the same lab keep the row and the autobackup on disk', async () => {
  expect(await sql('SHUTDOWN IMMEDIATE', 'STARTUP')).toContain('Database opened.');
  expect(await names()).toBe('n=Rex');
  expect(await shell('ls /home/oracle')).toMatch(/c-\d+-\d{8}-\d\d/);
});
