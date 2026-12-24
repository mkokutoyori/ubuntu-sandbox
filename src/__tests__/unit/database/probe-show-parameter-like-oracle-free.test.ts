/**
 * SHOW PARAMETER is a query that SQL*Plus renders through built-in COLUMN definitions, measured on Oracle Free 23.26 (`sqlplus -s / as sysdba`,
 * SET TAB OFF): `name_col_plus_show_param` FORMAT a36 HEADING 'NAME', `value_col_plus_show_param` FORMAT a30 HEADING 'VALUE', TYPE 11 wide; the
 * value wraps at 30 and its continuation starts at column 49; no record separator even under SET RECSEP EACH; a wider VALUE format sends VALUE to a
 * second line; `COLUMN … CLEAR` and `CLEAR COLUMNS` remove the built-ins (`SP2-0046`, `SP2-0045`) and the headings fall back to the column names.
 * SHOW SPPARAMETER uses SID a8, NAME a29, VALUE a28. The paths derive from ORACLE_HOME and the SID (spfile, *_dump_dest, dg_broker_config_file*,
 * dispatchers `(SERVICE=<SID>XDB)`), V$PARAMETER.DISPLAY_VALUE follows VALUE, a pfile written FROM MEMORY carries no `spfile=` line, and
 * `oradebug tracefile_name` names the trace file of the session's own server process once `setmypid` attached it (`ORA-00074` before).
 * Measured before the fix (git stash on SQLPlusSession.ts, ColumnCommand.ts, _params.ts, OracleConfig.ts, OracleInstance.ts,
 * InstanceAdminExecutor.ts, database.ts, OracleFilesystemSync.ts, LinuxRmanContext.ts): 13 of the 15 cases fail. Pass either way: `show parameter
 * nonexistent` printing nothing (witness that an empty match stays silent), and SHOW SPPARAMETER (structural: the hand-written layout it replaced
 * already padded to 8/29/11/28, so a short value cannot tell the two apart; the case guards that the built-in definitions keep those widths).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';
import { ORACLE_CONFIG } from '@/database/oracle/OracleConfig';

const HOME = ORACLE_CONFIG.HOME;
const SID = ORACLE_CONFIG.SID;
const VALUE_AT = 49;

const header = ['', `${'NAME'.padEnd(36)} ${'TYPE'.padEnd(11)} VALUE`, `${'-'.repeat(36)} ${'-'.repeat(11)} ${'-'.repeat(30)}`];

function row(name: string, type: string, value: string): string[] {
  const pieces = value.match(/.{1,30}/g) ?? [''];
  return [`${name.padEnd(36)} ${type.padEnd(11)} ${pieces[0]}`, ...pieces.slice(1).map(piece => `${' '.repeat(VALUE_AT)}${piece}`)];
}

describe('SHOW PARAMETER renders like SQL*Plus on Oracle Free', () => {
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

  it('wraps the spfile path at 30 characters under the built-in headings', async () => {
    expect(await sqlplus('show parameter spfile')).toBe([...header, ...row('spfile', 'string', `${HOME}/dbs/spfile${SID}.ora`)].join('\n'));
  });

  it('lists several matches without a record separator, even under SET RECSEP EACH', async () => {
    expect(await sqlplus('set recsep each', 'show parameter dump_dest')).toBe([
      ...header,
      ...row('background_dump_dest', 'string', `${HOME}/rdbms/log`),
      ...row('core_dump_dest', 'string', `${ORACLE_CONFIG.BASE}/diag/rdbms/${SID.toLowerCase()}/${SID}/cdump`),
      ...row('user_dump_dest', 'string', `${HOME}/rdbms/log`),
    ].join('\n'));
  });

  it('sends VALUE to a second line when its format no longer fits the line', async () => {
    expect(await sqlplus('column value_col_plus_show_param format a60', 'show parameter spfile')).toBe([
      '',
      `${'NAME'.padEnd(36)} TYPE`,
      `${'-'.repeat(36)} ${'-'.repeat(11)}`,
      'VALUE',
      '-'.repeat(60),
      `${'spfile'.padEnd(36)} string`,
      `${HOME}/dbs/spfile${SID}.ora`,
    ].join('\n'));
  });

  it('drops the rows under SET HEADING OFF', async () => {
    expect(await sqlplus('set heading off', 'show parameter spfile')).toBe(['', ...row('spfile', 'string', `${HOME}/dbs/spfile${SID}.ora`)].join('\n'));
  });

  it('witness: a name that matches nothing prints nothing', async () => {
    expect(await sqlplus('show parameter nonexistent', 'prompt [after]')).toBe('[after]');
  });

  it('lists its built-in column definitions', async () => {
    const listing = await sqlplus('column name_col_plus_show_param', 'column value_col_plus_show_param');
    expect(listing).toMatch(/^COLUMN\s+name_col_plus_show_param ON\nHEADING  'NAME'\nFORMAT\s+a36$/m);
    expect(listing).toMatch(/^COLUMN\s+value_col_plus_show_param ON\nHEADING  'VALUE'\nFORMAT\s+a30$/m);
  });

  it('loses a built-in definition that COLUMN … CLEAR removed', async () => {
    expect(await sqlplus('column value_col_plus_show_param clear', 'column value_col_plus_show_param'))
      .toBe("SP2-0046: COLUMN 'value_col_plus_show_param' not defined");
  });

  it('has no column left after CLEAR COLUMNS', async () => {
    expect(await sqlplus('clear columns', 'column')).toBe('SP2-0045: * no COLUMN defined');
  });

  it('falls back to the column names once CLEAR COLUMNS removed the built-ins', async () => {
    expect(await sqlplus('clear columns', 'show parameter db_name')).toBe([
      '', 'NAME_COL_PLUS_SHOW_PARAM', '-'.repeat(80), 'TYPE', '-'.repeat(11), 'VALUE_COL_PLUS_SHOW_PARAM', '-'.repeat(80), 'db_name', 'string', SID,
    ].join('\n'));
  });

  it('SHOW SPPARAMETER uses its own built-in widths', async () => {
    expect(await sqlplus('show spparameter db_name')).toBe([
      '',
      `${'SID'.padEnd(8)} ${'NAME'.padEnd(29)} ${'TYPE'.padEnd(11)} VALUE`,
      `${'-'.repeat(8)} ${'-'.repeat(29)} ${'-'.repeat(11)} ${'-'.repeat(28)}`,
      `${'*'.padEnd(8)} ${'db_name'.padEnd(29)} ${'string'.padEnd(11)} ${SID}`,
    ].join('\n'));
  });

  it('names the broker configuration files after the SID', async () => {
    expect(await sqlplus('show parameter dg_broker_config_file')).toBe([
      ...header,
      ...row('dg_broker_config_file1', 'string', `${HOME}/dbs/dr1${SID}.dat`),
      ...row('dg_broker_config_file2', 'string', `${HOME}/dbs/dr2${SID}.dat`),
    ].join('\n'));
  });

  it('names the XDB dispatcher after the SID', async () => {
    expect(await sqlplus('set heading off', 'show parameter dispatchers')).toContain(row('dispatchers', 'string', `(PROTOCOL=TCP) (SERVICE=${SID}XDB)`).join('\n'));
  });

  it('V$PARAMETER displays the value the instance runs with', async () => {
    const answer = await sqlplus('set heading off', 'set linesize 200', "select value || '|' || display_value from v$parameter where name in ('db_name', 'spfile') order by name;");
    expect(answer.split('\n').filter(line => line !== '')).toEqual([`${SID}|${SID}`, `${HOME}/dbs/spfile${SID}.ora|${HOME}/dbs/spfile${SID}.ora`]);
  });

  it('writes no spfile line into a pfile created from memory', async () => {
    expect(await sqlplus("create pfile='/tmp/memory.ora' from memory;")).toBe('\nFile created.\n');
    const pfile = await server.executeCommand('cat /tmp/memory.ora');
    expect(pfile).toMatch(/^core_dump_dest=/m);
    expect(pfile).not.toMatch(/^spfile=|^background_dump_dest=|^user_dump_dest=|^dg_broker_config_file/m);
  });

  it('oradebug names the trace file of the session server process once setmypid attached it', async () => {
    const answer = await sqlplus(
      'oradebug tracefile_name', 'oradebug setmypid', 'oradebug tracefile_name', 'set heading off',
      "select spid from v$process where addr = (select paddr from v$session where sid = sys_context('userenv', 'sid'));",
    );
    const [refused, processed, traceFile, , spid] = answer.split('\n');
    expect(refused).toBe('ORA-00074: No process specified for debugging.');
    expect(processed).toBe('Statement processed.');
    expect(traceFile).toBe(`${ORACLE_CONFIG.BASE}/diag/rdbms/${SID.toLowerCase()}/${SID}/trace/${SID}_ora_${spid.trim()}.trc`);
  });
});
