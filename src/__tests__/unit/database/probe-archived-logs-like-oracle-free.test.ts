/**
 * Archiving as measured on Oracle Free 23.26 (`sqlplus -s / as sysdba`), the destination and LOG_ARCHIVE_FORMAT deciding the file name:
 * LOG_ARCHIVE_FORMAT defaults to `%t_%s_%r.dbf`; `LOCATION=/dir` gives `/dir/1_<seq>_<resetlogs id>.dbf`; `%T` is the thread on 4 digits, `%S`
 * the sequence on 10, `%a` the activation number and `%d` the DBID in lower-case hexadecimal; `LOCATION=USE_DB_RECOVERY_FILE_DEST` writes an OMF
 * file `<FRA>/<DB_UNIQUE_NAME>/archivelog/YYYY_MM_DD/o1_mf_1_<seq>_<8 chars>_.arc`; with no destination and no recovery area the name is
 * `$ORACLE_HOME/dbs/arch` followed by the format. RESETLOGS_ID is the resetlogs time encoded as
 * ((((((year-1988)*12+month-1)*31+day-1)*24+hour)*60+minute)*60+second), checked on both incarnations of the reference database
 * (2026-10-17 17:52:56 = 1246902776, 2026-11-17 19:13:30 = 1249586010). The files are `-rw-r----- oracle oinstall`. ARCHIVE LOG LIST has no
 * format line and shows the bare directory (USE_DB_RECOVERY_FILE_DEST for the recovery area, `$ORACLE_HOME/dbs/arch` otherwise), the
 * "Next log sequence" line only in Archive Mode. LOG_ARCHIVE_FORMAT is static (ORA-02095 under SCOPE=BOTH and MEMORY); a value written with
 * SCOPE=SPFILE applies at the next STARTUP, and a format lacking %s, %t or %r refuses that STARTUP with ORA-19905, in NOARCHIVELOG too.
 * Across SHUTDOWN IMMEDIATE / STARTUP the current group and its sequence stay current and the others keep their sequences; the group a
 * switch leaves is ACTIVE until the next checkpoint. `ALTER SYSTEM SET p=''` empties a parameter.
 * Measured before the fix (git stash on OracleInstance.ts, SQLPlusSession.ts, InstanceAdminExecutor.ts, staticParameters.ts, OracleConfig.ts,
 * OracleFilesystemSync.ts, v_archived_log.ts, v_database.ts, the event and runtime-state types, database.ts, LinuxRmanContext.ts, with the new
 * ArchivedLogNaming.ts, RedoTimestamp.ts and OracleManagedFiles.ts helpers left in place): 13 of the 14 cases fail. Pass either way: the
 * witness that a fresh database reports No Archive Mode, the first line ARCHIVE LOG LIST always printed.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';

const ARCHIVE_DIR = ORACLE_CONFIG.ARCHIVELOG_DIR;
const FRA = ORACLE_CONFIG.FRA;
const INTO_ARCHIVELOG = ['shutdown immediate', 'startup mount', 'alter database archivelog;', 'alter database open;'];
const RESTART = ['shutdown immediate', 'startup'];
const BARE = ['set heading off feedback off pagesize 0 linesize 200'];

function encodedResetlogsTime(text: string): number {
  const [year, month, day, hour, minute, second] = text.split(' ').map(Number);
  return (((((year - 1988) * 12 + month - 1) * 31 + day - 1) * 24 + hour) * 60 + minute) * 60 + second;
}

describe('archived logs are named and listed like Oracle Free', () => {
  let server: LinuxServer;
  beforeEach(() => {
    resetCounters();
    resetDeviceCounters();
    resetAllOracleInstances();
    Logger.reset();
    server = new LinuxServer('linux-server', 'db1', 0, 0);
    SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell.dispose();
  });

  async function sqlplus(...lines: string[]): Promise<string> {
    server.writeFileFromEditor?.('/tmp/probe.sql', [...lines, 'exit', ''].join('\n'));
    return server.executeCommand(`su - oracle -c 'sqlplus -s / as sysdba @/tmp/probe.sql'`);
  }

  async function archivedLogNames(): Promise<string[]> {
    const out = await sqlplus(...BARE, 'select name from v$archived_log order by recid;');
    return out.split('\n').map(line => line.trim()).filter(line => line.startsWith('/'));
  }

  it('WITNESS: a fresh database reports No Archive Mode', async () => {
    expect(await sqlplus('archive log list')).toContain('Database log mode              No Archive Mode');
  });

  it('defaults LOG_ARCHIVE_FORMAT to %t_%s_%r.dbf', async () => {
    expect(await sqlplus('show parameter log_archive_format')).toContain(`${'log_archive_format'.padEnd(36)} ${'string'.padEnd(11)} %t_%s_%r.dbf`);
  });

  it('prints ARCHIVE LOG LIST without a format line and with the bare destination', async () => {
    expect(await sqlplus('archive log list')).toBe([
      'Database log mode              No Archive Mode',
      'Automatic archival             Disabled',
      `Archive destination            ${ARCHIVE_DIR}`,
      'Oldest online log sequence     1',
      'Current log sequence           1',
    ].join('\n'));
  });

  it('adds the next sequence to archive in Archive Mode, the oldest being the lowest online sequence', async () => {
    const out = await sqlplus(...INTO_ARCHIVELOG, 'alter system switch logfile;', 'alter system switch logfile;', 'archive log list');
    expect(out).toContain([
      'Database log mode              Archive Mode',
      'Automatic archival             Enabled',
      `Archive destination            ${ARCHIVE_DIR}`,
      'Oldest online log sequence     1',
      'Next log sequence to archive   3',
      'Current log sequence           3',
    ].join('\n'));
  });

  it('names an archived log <dir>/<thread>_<sequence>_<resetlogs id>.dbf, the id encoding RESETLOGS_TIME', async () => {
    const out = await sqlplus(...INTO_ARCHIVELOG, 'alter system switch logfile;', ...BARE,
      "select to_char(resetlogs_time, 'YYYY MM DD HH24 MI SS') from v$database;",
      "select name || ' ' || resetlogs_id from v$archived_log;");
    const time = /^\d{4} \d\d \d\d \d\d \d\d \d\d$/m.exec(out)?.[0] ?? '';
    const id = encodedResetlogsTime(time);
    expect(time).not.toBe('');
    expect(out).toContain(`${ARCHIVE_DIR}/1_1_${id}.dbf ${id}`);
  });

  it('expands %T, %S, %a and %d like Oracle', async () => {
    const out = await sqlplus("alter system set log_archive_format='%T_%S_%a_%d_%r.arc' scope=spfile;", ...INTO_ARCHIVELOG,
      'alter system switch logfile;', ...BARE, 'select activation# || \' \' || dbid from v$database;', 'select name from v$archived_log;');
    const [activation, dbid] = (/^(\d+) (\d+)$/m.exec(out) ?? ['', '0', '0']).slice(1).map(Number);
    expect(out).toMatch(new RegExp(`^${ARCHIVE_DIR}/0001_0000000001_${activation.toString(16)}_${dbid.toString(16)}_\\d+\\.arc$`, 'm'));
  });

  it('writes an OMF file in the recovery area for LOCATION=USE_DB_RECOVERY_FILE_DEST', async () => {
    const out = await sqlplus(...INTO_ARCHIVELOG, "alter system set log_archive_dest_1='LOCATION=USE_DB_RECOVERY_FILE_DEST';",
      'alter system switch logfile;', 'archive log list');
    expect(out).toContain('Archive destination            USE_DB_RECOVERY_FILE_DEST');
    expect(await archivedLogNames()).toEqual([expect.stringMatching(new RegExp(`^${FRA}/ORCL/archivelog/\\d{4}_\\d\\d_\\d\\d/o1_mf_1_1_[a-z0-9]{8}_\\.arc$`))]);
  });

  it('falls back to $ORACLE_HOME/dbs/arch when there is no destination and no recovery area', async () => {
    const out = await sqlplus(...INTO_ARCHIVELOG, "alter system set log_archive_dest_1='';", "alter system set db_recovery_file_dest='';",
      'alter system switch logfile;', 'archive log list');
    expect(out).toContain(`Archive destination            ${ORACLE_CONFIG.HOME}/dbs/arch`);
    expect(await archivedLogNames()).toEqual([expect.stringMatching(new RegExp(`^${ORACLE_CONFIG.HOME}/dbs/arch1_1_\\d+\\.dbf$`))]);
  });

  it('creates the archived log as -rw-r----- oracle oinstall', async () => {
    await sqlplus(...INTO_ARCHIVELOG, 'alter system switch logfile;');
    expect(await server.executeCommand(`ls -l ${ARCHIVE_DIR}`)).toMatch(/^-rw-r----- 1 oracle oinstall +\d+ .* 1_1_\d+\.dbf$/m);
  });

  it('refuses LOG_ARCHIVE_FORMAT under SCOPE=BOTH, it is static', async () => {
    expect(await sqlplus("alter system set log_archive_format='%t_%S_%r.arc' scope=both;")).toContain('ORA-02095: specified initialization parameter cannot be modified');
  });

  it('applies a SCOPE=SPFILE value at the next startup and forgets a SCOPE=MEMORY one', async () => {
    const out = await sqlplus("alter system set log_archive_format='%t_%S_%r.arc' scope=spfile;", 'alter system set open_cursors=400 scope=memory;',
      ...RESTART, ...BARE, "select name || '=' || value from v$parameter where name in ('log_archive_format', 'open_cursors') order by name;");
    expect(out).toMatch(/^log_archive_format=%t_%S_%r\.arc$/m);
    expect(out).toMatch(/^open_cursors=300$/m);
  });

  it('refuses the startup with ORA-19905 when the format lacks %t, even in NOARCHIVELOG', async () => {
    const out = await sqlplus("alter system set log_archive_format='abc_%s_%r.dbf' scope=spfile;", ...RESTART);
    expect(out).toContain('ORA-19905: LOG_ARCHIVE_FORMAT must contain sequence %s, thread %t, and\nresetlogs ID %r for files to be unique.');
    expect(out).not.toContain('ORACLE instance started.');
  });

  it('keeps the current group and the sequences across a clean restart, a switched group staying ACTIVE until a checkpoint', async () => {
    const out = await sqlplus('alter system switch logfile;', 'alter system switch logfile;', ...BARE,
      "select group# || ' ' || sequence# || ' ' || status from v$log order by group#;", ...RESTART, ...BARE,
      "select 'after ' || group# || ' ' || sequence# || ' ' || status from v$log order by group#;");
    expect(out).toMatch(/^1 1 INACTIVE\n2 2 ACTIVE\n3 3 CURRENT$/m);
    expect(out).toMatch(/^after 1 1 INACTIVE\nafter 2 2 INACTIVE\nafter 3 3 CURRENT$/m);
  });

  it('empties a parameter set to an empty string', async () => {
    const out = await sqlplus("alter system set log_archive_dest_1='';", ...BARE,
      "select '[' || value || ']' from v$parameter where name = 'log_archive_dest_1';");
    expect(out).toMatch(/^\[\]$/m);
  });
});
