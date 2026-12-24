/**
 * The Data Guard broker as 19.9.1 runs it, measured on a pair of real databases (primary ORCLCDB, physical standby ORCLSTB) driven by
 * dgmgrl 19c, and on a database whose broker is stopped; the ORA- texts are those of its message file.
 *
 * Before: dg_broker_start was stored and ignored, so dgmgrl worked on a database whose broker was not started and
 * V$DATABASE.DATAGUARD_BROKER said ENABLED as soon as the parameter was TRUE, with no DMON process, no dr1/dr2 file and nothing in the alert
 * log; any db_unique_name was accepted by ADD DATABASE; `dgmgrl /` switched over to another machine, which has no password to give; an unknown
 * command answered an invented DGM-16905; commands read from a pipe were echoed; -silent printed the prompt; a failed command left exit code 0;
 * the conditions of fast-start failover answered ORA-16524 for every refusal.
 *
 * Discriminated with `git stash push -- src/terminal src/database src/adapters src/network`: 21 of the 22 cases fail before. The WITNESS (redo
 * transport set up by hand in the same lab, without a broker) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { BackupKey, DeviceCatalogRegistry } from '@/terminal/subshells/rman';
import { addStandbyRedoLogs, buildRmanLab, prepareBrokers, type RmanLab } from '../../support/rmanLab';

const ALERT_LOG = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
const DBS = '/u01/app/oracle/product/19c/dbhome_1/dbs';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset(); BackupKey._reset(); DeviceCatalogRegistry._reset();
  lab = await buildRmanLab();
});

type Device = Parameters<RmanLab['sh']>[0];

const silent = (device: Device, commands: string, identifier = '/'): string =>
  lab.sh(device, `dgmgrl -silent ${identifier} <<'EOF'\n${commands}\nEOF`);
const answer = (device: Device, command: string): string => silent(device, command).replace(/^Connected to "\w+"\n/, '');
const ofPrimary = (columns: string, view: string): string[] =>
  lab.sql(lab.prod, `SELECT ${columns} FROM ${view};`).split('\n').map((line) => line.trim()).filter((line) => line !== '');

function duplicatedPair(): void {
  for (const statement of ['SHUTDOWN IMMEDIATE;', 'STARTUP MOUNT;', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  prepareBrokers(lab);
  lab.sql(lab.dr, 'SHUTDOWN IMMEDIATE;');
  lab.sql(lab.dr, 'STARTUP NOMOUNT;');
  lab.sh(lab.prod, `rman target / <<'EOF'\nCONNECT AUXILIARY sys/oracle@${lab.drIp}:1521/ORCL;\nDUPLICATE TARGET DATABASE FOR STANDBY FROM ACTIVE DATABASE DORECOVER NOFILENAMECHECK;\nEOF`);
  addStandbyRedoLogs(lab);
}

const CREATE = 'create configuration lumiere_dg as primary database is ORCL connect identifier is orcl;';
const add = (): string => `add database orcl_stb as connect identifier is '${lab.drIp}:1521/ORCL';`;

function enabledPair(): void {
  duplicatedPair();
  silent(lab.prod, `${CREATE}\n${add()}\nenable configuration;`);
}

describe('a broker that is not started', () => {
  it('SHOW CONFIGURATION answers ORA-16525, not the absence of a configuration', () => {
    expect(answer(lab.prod, 'show configuration;')).toBe('ORA-16525: The Oracle Data Guard broker is not yet available.\n\nConfiguration details cannot be determined by DGMGRL');
  });

  it('CREATE CONFIGURATION is refused and creates nothing', () => {
    expect(answer(lab.prod, CREATE)).toContain('Error: \nORA-16525: The Oracle Data Guard broker is not yet available.');
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    expect(answer(lab.prod, 'show configuration;')).toContain('ORA-16532: Oracle Data Guard broker configuration does not exist');
  });
});

describe('dg_broker_start starts and stops the broker', () => {
  it('starts DMON and INSV, seen alike by V$BGPROCESS, V$SESSION and ps', () => {
    expect(lab.sh(lab.prod, 'ps -ef')).not.toContain('ora_dmon_ORCL');
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    expect(ofPrimary('COUNT(*)', "v$bgprocess WHERE paddr <> '00' AND name IN ('DMON', 'INSV')").at(-1)).toBe('2');
    expect(ofPrimary('COUNT(*)', "v$session WHERE program LIKE '%(DMON)' OR program LIKE '%(INSV)'").at(-1)).toBe('2');
    expect(lab.sh(lab.prod, 'ps -ef')).toMatch(/ora_dmon_ORCL[\s\S]*ora_insv_ORCL/);
  });

  it('writes the two configuration files and the alert log lines', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    expect(lab.sh(lab.prod, `ls -l ${DBS}`)).toMatch(/ 8192 .* dr1ORCL\.dat\n.* 8192 .* dr2ORCL\.dat/);
    const alert = lab.sh(lab.prod, `cat ${ALERT_LOG}`);
    expect(alert).toMatch(/Starting background process DMON\nDMON started with pid=\d+, OS id=\d+ \nStarting Data Guard Broker \(DMON\)\nStarting background process INSV\nINSV started with pid=\d+, OS id=\d+ /);
  });

  it('stops them, and dgmgrl is refused again', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=FALSE;');
    expect(lab.sh(lab.prod, 'ps -ef')).not.toContain('ora_dmon_ORCL');
    expect(lab.sh(lab.prod, `cat ${ALERT_LOG}`)).toContain('Completed: Data Guard Broker shutdown');
    expect(answer(lab.prod, 'show configuration;')).toContain('ORA-16525');
  });

  it('the configuration files cannot be renamed while it runs: ORA-02097 and ORA-16573', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    const out = lab.sql(lab.prod, "ALTER SYSTEM SET dg_broker_config_file1='/tmp/a.dat';");
    expect(out.replace(/\s+/g, ' ')).toContain('ORA-02097: parameter cannot be modified because specified value is invalid ORA-16573: attempt to change or access configuration file for an enabled broker configuration');
  });
});

describe('what dgmgrl prints', () => {
  it('an unknown command, an incomplete one and a wrong word are told apart', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    expect(answer(lab.prod, 'frobnicate;')).toBe('Unrecognized command "frobnicate", try "help"');
    expect(answer(lab.prod, 'show')).toContain('Syntax error before or at "end-of-line"');
  });

  it('a command read from a pipe is not echoed, and -silent prints no prompt', () => {
    const out = silent(lab.prod, 'show configuration;');
    expect(out).not.toContain('DGMGRL>');
    expect(lab.sh(lab.prod, "dgmgrl / <<'EOF'\nshow configuration;\nEOF")).not.toContain('show configuration');
  });

  it('-silent keeps what was created or updated and drops Enabled, Disabled and the Succeeded of an EDIT', () => {
    lab.sql(lab.prod, 'ALTER SYSTEM SET dg_broker_start=TRUE;');
    expect(answer(lab.prod, CREATE)).toBe('Configuration "lumiere_dg" created with primary database "orcl"');
    expect(answer(lab.prod, 'enable configuration;')).toBe('Connected to "ORCL"');
    expect(answer(lab.prod, 'edit configuration set protection mode as maxperformance;')).toBe('Connected to "ORCL"');
    expect(answer(lab.prod, 'edit configuration set property operationtimeout=40;')).toBe('Property "operationtimeout" updated');
    expect(answer(lab.prod, 'enable fast_start failover condition 240;')).toBe('Succeeded.');
    expect(lab.sh(lab.prod, 'dgmgrl / "disable configuration"')).toContain('Disabled.');
  });

  it('the exit code is 1 when the command given as argument fails, 0 when commands are piped', () => {
    expect(lab.sh(lab.prod, 'dgmgrl -silent / "show configuration" > /dev/null; echo $?').trim()).toBe('1');
    expect(lab.sh(lab.prod, 'echo "show configuration;" | dgmgrl -silent / > /dev/null; echo $?').trim()).toBe('0');
  });
});

describe('the streams of the Oracle consoles', () => {
  it.each([
    ['dgmgrl -silent / "show configuration"', 'ORA-16525'],
    ['sqlplus -s -L zznobody/x@nosuch', 'ORA-12154'],
    ['rman target zznobody/x@nosuch', 'ORA-12154'],
    ['tnsping nosuch', 'TNS-03505'],
  ])('%s fails on its standard output, and standard error stays empty', async (command, error) => {
    const terminal = await lab.prod.executeCommand(`${command} > /tmp/out < /dev/null`);
    expect(String(await lab.prod.executeCommand('cat /tmp/out'))).toContain(error);
    expect(String(terminal)).toBe('');
  });
});

describe('a pair of databases', () => {
  it('ADD DATABASE checks the db_unique_name the member announces', () => {
    duplicatedPair();
    const out = answer(lab.prod, `${CREATE}\nadd database nosuch as connect identifier is '${lab.drIp}:1521/ORCL';\n${add()}`);
    expect(out).toContain('Configuration "lumiere_dg" created with primary database "orcl"\nError: ORA-16642: DB_UNIQUE_NAME mismatch\n\nFailed.\nDatabase "orcl_stb" added');
  });

  it('DATAGUARD_BROKER is ENABLED only while the configuration is, and the parameters are those the broker writes', () => {
    duplicatedPair();
    silent(lab.prod, `${CREATE}\n${add()}`);
    expect(ofPrimary('dataguard_broker', 'v$database').at(-1)).toBe('DISABLED');
    expect(silent(lab.prod, 'show configuration;')).toContain('Configuration Status:\nDISABLED');
    silent(lab.prod, 'enable configuration;');
    expect(ofPrimary('dataguard_broker', 'v$database').at(-1)).toBe('ENABLED');
    expect(ofPrimary('value', "v$parameter WHERE name = 'log_archive_config'").at(-1)).toBe('dg_config=(orcl,orcl_stb)');
    expect(lab.sh(lab.prod, 'ps -ef')).toMatch(/ora_rsm0_ORCL/);
  });

  it('WITNESS — the pair ships and applies the redo without any broker, set up by hand', () => {
    duplicatedPair();
    lab.sql(lab.dr, 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT FROM SESSION;');
    for (const device of [lab.prod, lab.dr]) lab.sql(device, "ALTER SYSTEM SET log_archive_config='DG_CONFIG=(ORCL,ORCL_STB)';");
    lab.sql(lab.prod, `ALTER SYSTEM SET log_archive_dest_2='SERVICE=${lab.drIp}:1521/ORCL ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=ORCL_STB';`);
    lab.sql(lab.prod, 'CREATE TABLE t (id NUMBER);');
    lab.sql(lab.prod, 'INSERT INTO t VALUES (7);\nCOMMIT;');
    lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
    lab.sql(lab.dr, 'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL;');
    lab.sql(lab.dr, 'ALTER DATABASE OPEN READ ONLY;');
    expect(lab.sql(lab.dr, 'SELECT id FROM t;')).toMatch(/^\s*7\s*$/m);
  });

  it('a standby whose broker is stopped is an error in the configuration of the primary', () => {
    enabledPair();
    lab.sql(lab.dr, 'ALTER SYSTEM SET dg_broker_start=FALSE;');
    expect(silent(lab.prod, 'show configuration;')).toMatch(/orcl_stb - Physical standby database \n\s+Error: ORA-16525: The Oracle Data Guard broker is not yet available\./);
    expect(silent(lab.prod, 'show configuration;')).toMatch(/Configuration Status:\nERROR/);
  });

  it('dgmgrl / has no password for the other machine: the switchover stops at ORA-01017 and changes no role', () => {
    enabledPair();
    expect(silent(lab.prod, 'switchover to orcl_stb;')).toContain('ORA-01017: invalid username/password; logon denied\n\nWarning: You are no longer connected to ORACLE.');
    expect(ofPrimary('database_role', 'v$database').at(-1)).toBe('PRIMARY');
  });

  it('with credentials it opens the new primary, mounts the old one, and both views agree with SHOW CONFIGURATION', () => {
    enabledPair();
    const out = silent(lab.prod, 'switchover to orcl_stb;\nshow configuration;', `sys/oracle@${lab.prodIp}:1521/ORCL`);
    expect(out).toContain('New primary database "orcl_stb" is opening...\nOperation requires start up of instance "ORCL" on database "orcl"');
    expect(out).toContain('Switchover succeeded, new primary is "orcl_stb"');
    expect(out).toMatch(/orcl_stb - Primary database\n\s+orcl - Physical standby database/);
    expect(lab.sql(lab.dr, 'SELECT database_role, open_mode FROM v$database;')).toMatch(/PRIMARY\s+READ WRITE/);
    expect(lab.sql(lab.prod, 'SELECT database_role, open_mode FROM v$database;')).toMatch(/PHYSICAL STANDBY\s+MOUNTED/);
  });

  it('fast-start failover conditions: already enabled ORA-16619, not set ORA-16538, unknown name ORA-16540, any ORA number accepted', () => {
    enabledPair();
    expect(answer(lab.prod, "enable fast_start failover condition 'Stuck Archiver';")).toContain('Succeeded.');
    expect(answer(lab.prod, "enable fast_start failover condition 'Stuck Archiver';")).toContain('ORA-16619: condition for fast-start failover is already enabled');
    expect(answer(lab.prod, 'disable fast_start failover condition 240;')).toContain('ORA-16538: no match on requested item');
    expect(answer(lab.prod, "enable fast_start failover condition 'foo';")).toContain('ORA-16540: invalid argument');
    expect(answer(lab.prod, 'enable fast_start failover condition 27102;')).toContain('Succeeded.');
  });

  it('REMOVE CONFIGURATION leaves log_archive_config at nodg_config', () => {
    enabledPair();
    expect(answer(lab.prod, 'remove configuration;')).toBe('Removed configuration');
    expect(ofPrimary('value', "v$parameter WHERE name = 'log_archive_config'").at(-1)).toBe('nodg_config');
    expect(ofPrimary('dataguard_broker', 'v$database').at(-1)).toBe('DISABLED');
  });
});
