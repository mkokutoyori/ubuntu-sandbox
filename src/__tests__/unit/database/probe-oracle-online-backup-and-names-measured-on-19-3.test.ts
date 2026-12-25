/**
 * Measured on a real 19.3 (container ora19). fixtures/oracle-19-3-online-backup holds scripts typed at SQL*Plus and what the real server answered: BEGIN/END BACKUP and
 * V$BACKUP, refusals tied to the state of a tablespace, DROP DATAFILE/TEMPFILE, Oracle-managed files, reserved words as names, columns and expressions,
 * DBMS_UTILITY.COMPILE_SCHEMA, FLASHBACK TABLE refusals, REUSE, RECOVER and ALTER DATABASE RECOVER on an open database, offline data files and temporary files in the dictionary. The real server had eleven data files, the simulated one has four: files 12 and 13 there are files 5 and 6 here.
 *
 * Discriminated in a worktree at HEAD: 16 of 18 cases fail before. The two that pass either way are reserved-expressions.sql (non-regression, those refusals already existed) and the WITNESS (an ordinary tablespace is created, used and dropped).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { restoreProductionDefaults } from '../../support/productionDefaults';

const CAPTURES = join(__dirname, 'fixtures', 'oracle-19-3-online-backup');
const ARCHIVELOG = 'shutdown immediate\nstartup mount\nalter database archivelog;\nalter database open;';
const REAL_DATA = '/opt/oracle/oradata';
const SIMULATED_DATA = '/u01/app/oracle/oradata';

let server: LinuxServer;

async function oracle(command: string, input: string): Promise<string[]> {
  return String(await server.executeCommand(`su - oracle -c "${command}" <<'EOF'\n${input}\nEOF`)).split('\n');
}

const sqlplus = (script: string): Promise<string[]> => oracle('sqlplus -s / as sysdba', script);
const captured = (name: string): string => readFileSync(join(CAPTURES, name), 'utf8');
const comparable = (lines: readonly string[]): string[] => lines
  .map(line => line.replaceAll(REAL_DATA, SIMULATED_DATA).replace(/\bfile 12\b/g, 'file 5').replace(/\bfile 13\b/g, 'file 6').replace(/^(?: +\d+ )+ (?=\S)/, '').replace(/\s+/g, ' ').trim().replace(/^12(?= (?:ZT|NO)\b|$)/, '5'))
  .filter(line => line !== '' && !/^-[- ]*$/.test(line));

beforeEach(async () => {
  restoreProductionDefaults();
  server = new LinuxServer('linux-server', 'ORA', 0, 0);
  await sqlplus(ARCHIVELOG);
});

describe('the scripts answered by the real 19.3', () => {
  it.each(['online-backup', 'tablespace-states', 'drop-datafile', 'managed-files', 'reuse', 'media-recovery', 'offline-datafile', 'tempfiles', 'reserved-names', 'reserved-columns', 'reserved-expressions', 'compile-schema', 'flashback-refusals'])('%s.sql gets the same lines', async name => {
    const script = captured(`${name}.sql`).replaceAll(REAL_DATA, SIMULATED_DATA);
    expect(comparable(await sqlplus(`set pages 100 lines 160\n${script}`))).toEqual(comparable(captured(`${name}.txt`).split('\n')));
  });
});

describe('a file left in backup mode', () => {
  const CREATED = `create tablespace zt datafile '${SIMULATED_DATA}/ORCL/zt1.dbf' size 5m;\nalter tablespace zt begin backup;`;

  it('stops the opening after an abort until END BACKUP, typed on the file or on the database', async () => {
    const lines = await sqlplus(`set lines 160\n${CREATED}\nshutdown abort\nstartup\nalter database datafile 5 end backup;\nalter database open;\nselect count(*) n from v$backup where status='ACTIVE';`);
    expect(lines).toContain('ORA-10873: file 5 needs to be either taken out of backup mode or media recovered');
    expect(lines).toContain(`ORA-01110: data file 5: '${SIMULATED_DATA}/ORCL/zt1.dbf'`);
    expect(lines.filter(line => line === 'Database altered.')).toHaveLength(2);
  });

  it('is announced by RMAN with RMAN-06554 when it is backed up, copied or validated', async () => {
    await sqlplus(CREATED);
    for (const command of ['backup datafile 5;', 'backup as copy datafile 5;', 'validate datafile 5;', 'backup tablespace zt;']) {
      expect(await oracle('rman target /', command)).toContain('RMAN-06554: warning: file 5 is in backup mode');
    }
    expect(await oracle('rman target /', 'backup datafile 4;')).not.toContain('RMAN-06554: warning: file 5 is in backup mode');
  });

  it('is named in the alert log by an END BACKUP of the whole database', async () => {
    await sqlplus(`${CREATED}\nalter database end backup;`);
    const alert = String(await server.executeCommand('cat /u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log'));
    expect(alert).toContain('WARNING: datafile #1 was not in online backup mode');
    expect(alert).not.toContain('WARNING: datafile #5 was not in online backup mode');
  });
});

describe('the files of the machine', () => {
  it('lose a dropped datafile and a dropped managed tablespace, and keep the file of an ordinary tablespace', async () => {
    const lines = await sqlplus(`alter system set db_create_file_dest='${SIMULATED_DATA}';\ncreate tablespace zm;\ncreate tablespace zt datafile '${SIMULATED_DATA}/ORCL/zt1.dbf' size 5m;\nalter tablespace zt add datafile '${SIMULATED_DATA}/ORCL/zt2.dbf' size 5m;\nhost ls ${SIMULATED_DATA}/ORCL/datafile\nalter tablespace zt drop datafile '${SIMULATED_DATA}/ORCL/zt2.dbf';\ndrop tablespace zm;\ndrop tablespace zt;`);
    expect(lines.some(line => /^o1_mf_zm_[a-z0-9]{8}_\.dbf$/.test(line))).toBe(true);
    expect(String(await server.executeCommand(`ls ${SIMULATED_DATA}/ORCL/datafile`))).not.toContain('o1_mf_zm_');
    const left = String(await server.executeCommand(`ls ${SIMULATED_DATA}/ORCL`));
    expect(left).toContain('zt1.dbf');
    expect(left).not.toContain('zt2.dbf');
  });

  it('WITNESS: an ordinary tablespace is created, used and dropped', async () => {
    const lines = await sqlplus(`create tablespace zt datafile '${SIMULATED_DATA}/ORCL/zt1.dbf' size 5m;\ncreate table ztt (a number) tablespace zt;\ninsert into ztt values (7);\nselect a from ztt;\ndrop tablespace zt including contents and datafiles;`);
    expect(lines.map(line => line.trim())).toEqual(expect.arrayContaining(['Tablespace created.', 'Table created.', '1 row created.', '7', 'Tablespace dropped.']));
  });
});
