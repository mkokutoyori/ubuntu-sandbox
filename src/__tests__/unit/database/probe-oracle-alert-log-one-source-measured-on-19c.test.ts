/**
 * One alert log, read by the trace file, alert/log.xml, adrci and V$DIAG_ALERT_EXT, and the views that
 * name the same diagnostic files. Texts, column sets and exit codes captured on Oracle 19.9 (ORCLCDB,
 * non-CDB) with adrci, cat and SQL*Plus.
 *
 * Before the fix: V$DIAG_ALERT_EXT dated its rows from 2026-01-01 plus one second per line and kept the
 * timestamp inside MESSAGE_TEXT, adrci printed the banner with exec=, V$DIAG_INFO had 5 rows, V$TEMPFILE
 * gave BYTES as '100M' in invented columns, a dropped user stayed in V$PWFILE_USERS, and three
 * security-monitor lines no Oracle writes went to the alert log.
 *
 * Discriminated on the previous commit: 24 of 26 cases fall; 'still sorts DUAL' (non-regression) and the first unknown sort column (a top-level statement was already refused) pass either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { getOracleDatabase } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

const HOME = '/u01/app/oracle/diag/rdbms/orcl/ORCL';
let server: LinuxServer;
const sh = (command: string): string => server.executeShellCommandSync(command);
const sql = (statement: string): string => {
  const { subShell } = SqlPlusSubShell.create(server, ['-s', '/', 'as', 'sysdba']);
  subShell.processLine('SET PAGESIZE 0 LINESIZE 300 FEEDBACK OFF');
  const output = (subShell.processLine(statement) as { output: string[] }).output.join('\n');
  subShell.dispose();
  return output.trim();
};
const log = (text: string): void => getOracleDatabase(server.getId()).instance.logAlertEvent(text);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'DB1');
  sh('lsnrctl status');
  sql('SELECT 1 FROM dual;');
});

describe('one alert log', () => {
  it('writes an ISO stamp line then the bare message in the trace file', () => {
    log('zz marker one');
    const lines = sh(`cat ${HOME}/trace/alert_ORCL.log`).trimEnd().split('\n');
    expect(lines[lines.length - 1]).toBe('zz marker one');
    expect(lines.some(line => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}[+-]\d\d:\d\d$/.test(line))).toBe(true);
    expect(lines.some(line => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d: /.test(line))).toBe(false);
  });

  it('dates the row of V$DIAG_ALERT_EXT with the time of the message', () => {
    log('zz marker two');
    const at = sql("SELECT to_char(originating_timestamp,'YYYY-MM-DD HH24:MI') || '|' || to_char(systimestamp,'YYYY-MM-DD HH24:MI') FROM v$diag_alert_ext WHERE message_text LIKE 'zz marker two%';").split('|');
    expect(at).toHaveLength(2);
    expect(Math.abs(Date.parse(`${at[0]}Z`) - Date.parse(`${at[1]}Z`))).toBeLessThanOrEqual(60_000);
  });

  it('gives the message text alone, a growing RECORD_ID and the log.xml it comes from', () => {
    log('zz marker three');
    expect(sql("SELECT trim(chr(10) from message_text) || '|' || filename || '|' || component_id || '|' || message_level FROM v$diag_alert_ext WHERE record_id = (SELECT max(record_id) FROM v$diag_alert_ext);"))
      .toBe(`zz marker three|${HOME}/alert/log.xml|rdbms|16`);
  });

  it('writes the same message in alert/log.xml, escaped', () => {
    log("zz <four> 'quoted'");
    const xml = sh(`cat ${HOME}/alert/log.xml`);
    expect(xml).toMatch(/<msg time='\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}[+-]\d\d:\d\d' org_id='oracle' comp_id='rdbms'\n type='UNKNOWN' level='16' host_id='DB1'\n/);
    expect(xml).toContain(' <txt>zz &lt;four&gt; &apos;quoted&apos;\n </txt>\n</msg>');
  });

  it('counts the same messages in the view and in log.xml', () => {
    expect(sql('SELECT count(*) FROM v$diag_alert_ext;')).toBe(sh(`grep -c "^<msg time" ${HOME}/alert/log.xml`).trim());
  });

  it('leaves out the security-monitor lines no Oracle writes', () => {
    sql('CREATE TABLE sys.zzmarker (x NUMBER);');
    expect(sql('SELECT reason_id FROM dba_alert_history;')).toContain('DDL_ON_SYS_OBJECT');
    expect(sh(`cat ${HOME}/trace/alert_ORCL.log`)).not.toContain('DDL_ON_SYS_OBJECT');
  });
});

describe('adrci', () => {
  it('prints no banner with exec= and lists the homes', () => {
    const lines = sh('adrci exec="show homes"').split('\n');
    expect(lines[0]).toBe('ADR Homes: ');
    expect(lines[1]).toBe('diag/rdbms/orcl/ORCL');
  });

  it('shows the last n messages of the selected home', () => {
    log('zz tail a');
    log('zz tail b');
    const lines = sh('adrci exec="set home diag/rdbms/orcl/ORCL; show alert -tail 1"').split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{6} [+-]\d\d:\d\d$/);
    expect(lines[1]).toBe('zz tail b');
  });

  it('refuses -tail while several homes are selected', () => {
    expect(sh('adrci exec="show homes"')).toContain('diag/tnslsnr/db1/listener');
    expect(sh('adrci exec="show alert -tail 2"')).toBe('DIA-48449: Tail alert can only apply to single ADR home');
  });

  it('filters on message_text', () => {
    log('zz needle');
    const out = sh(`adrci exec="set home ORCL; show alert -p \\"message_text like '%needle%'\\" -term"`);
    expect(out).toContain(`ADR Home = ${HOME}:`);
    expect(out.trimEnd().split('\n').slice(-1)).toEqual(['zz needle']);
    expect(sh(`adrci exec="set home ORCL; show alert -p \\"message_text like '%absent%'\\" -term"`)).toContain('No readable alert log in selected home');
  });

  it.each([
    ['show bogus', 'DIA-48415: Syntax error found in string [show bogus] at column [10]'],
    ['bogus', 'DIA-48415: Syntax error found in string [bogus] at column [5]'],
    ['show', 'DIA-48417: SHOW command needs arguments'],
    ['set foo', 'DIA-48470: Unknown "SET" command'],
    ['set home nope', 'DIA-48447: The input path [nope] does not contain any ADR homes'],
  ])('answers %s', (command, message) => {
    expect(sh(`adrci exec="${command}"`).split('\n')[0]).toBe(message);
  });

  it('refuses a positional parameter with status 1', () => {
    expect(sh('adrci show; echo rc=$?').trimEnd()).toBe("LRM-00108: invalid positional parameter value 'show'\nrc=1");
  });

  it('reads commands from its standard input behind the banner', () => {
    const out = sh("printf 'show base\\nexit\\n' | adrci");
    expect(out).toMatch(/ADRCI: Release 19\.0\.0\.0\.0 - Production on \w{3} \w{3} \d\d \d\d:\d\d:\d\d \d{4}/);
    expect(out).toContain('ADR base = "/u01/app/oracle"\nadrci> ADR base is "/u01/app/oracle"\nadrci> ');
  });

  it('lists the listener home where lsnrctl says its log is', () => {
    const home = /Listener Log File\s+(\S+)\/alert\/log\.xml/.exec(sh('lsnrctl status'))?.[1];
    expect(home).toBe('/u01/app/oracle/diag/tnslsnr/db1/listener');
    expect(sh(`ls ${home}/alert ${home}/trace`)).toMatch(/log\.xml[\s\S]*listener\.log/);
  });
});

describe('views on the files of the database', () => {
  it('names the twelve diagnostic locations, and they exist', () => {
    const rows = sql("SELECT name || '=' || value FROM v$diag_info;").split('\n').map(row => row.trim());
    expect(rows.map(row => row.split('=')[0])).toEqual(['Diag Enabled', 'ADR Base', 'ADR Home', 'Diag Trace', 'Diag Alert', 'Diag Incident', 'Diag Cdump',
      'Health Monitor', 'Default Trace File', 'Active Problem Count', 'Active Incident Count', 'ORACLE_HOME']);
    for (const name of ['Diag Trace', 'Diag Alert', 'Diag Incident', 'Diag Cdump', 'Health Monitor']) {
      const path = rows.find(row => row.startsWith(`${name}=`))?.split('=')[1];
      expect(sh(`test -d ${path} && echo yes`).trim(), name).toBe('yes');
    }
  });

  it('gives the size of a temp file in bytes, equal to DBA_TEMP_FILES', () => {
    const [view, dictionary] = [sql('SELECT bytes, blocks, block_size FROM v$tempfile;'), sql('SELECT bytes, blocks, bytes/blocks FROM dba_temp_files;')];
    expect(view.split(/\s+/)).toEqual(dictionary.split(/\s+/));
    expect(sql('SELECT status, enabled FROM v$tempfile;')).toMatch(/^ONLINE\s+READ WRITE$/);
  });

  it('gives GV$DIAG_INFO one INST_ID column', () => {
    expect(sql("SELECT inst_id FROM gv$diag_info WHERE name = 'ADR Base';")).toBe('1');
  });

  it('has a null STATUS and the size of the control file', () => {
    expect(sql("SELECT nvl(status,'null') || '|' || is_recovery_dest_file || '|' || block_size || '|' || file_size_blks FROM v$controlfile WHERE rownum = 1;")).toBe('null|NO|16384|972');
  });

  it('removes a dropped user from the password file', () => {
    sql('CREATE USER zzpw IDENTIFIED BY zzpw_2026;');
    sql('GRANT SYSDBA TO zzpw;');
    expect(sql("SELECT sysdba FROM v$pwfile_users WHERE username = 'ZZPW';")).toBe('TRUE');
    sql('DROP USER zzpw;');
    expect(sql("SELECT count(*) FROM v$pwfile_users WHERE username = 'ZZPW';")).toBe('0');
  });

  it.each([
    'SELECT 1 a FROM dual ORDER BY nocol;',
    'SELECT a FROM (SELECT 1 a FROM dual ORDER BY nocol);',
  ])('refuses the unknown sort column of %s', (statement) => {
    expect(sql(statement)).toContain('ORA-00904: "NOCOL": invalid identifier');
  });

  it('still sorts DUAL on an alias or a position', () => {
    expect(sql('SELECT 1 a FROM dual ORDER BY a;')).toBe('1');
    expect(sql('SELECT 7 FROM dual ORDER BY 1;')).toBe('7');
  });
});
