/**
 * The whole server is lost and only the backups remain, measured on Oracle 19.3 EE (container ora19): RECOVER DATABASE with a restored control file applies every log it knows, then stops on RMAN-06054; the database is consistent at that point, so
 * ALTER DATABASE OPEN RESETLOGS opens it. What was committed after the last backed-up log is lost.
 * Discriminated with git stash on src/database and src/terminal: the two RESETLOGS cases fall (the accepted one and the ORA-01194 refusal, which answered ORA-01113); the RMAN-06054 case is a witness and the plain OPEN refusal a non-regression.
 */
import { it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const DATA = '/u01/app/oracle/oradata/ORCL';
let lab: RmanLab;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
};

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sh(lab.prod, 'mkdir -p /sauvegardes');
  lab.sh(lab.prod, 'chown oracle:oinstall /sauvegardes');
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'CREATE TABLE gifts (id NUMBER);', 'INSERT INTO gifts VALUES (1);', 'COMMIT;');
  rman("CONFIGURE CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK TO '/sauvegardes/%F';", 'CONFIGURE CONTROLFILE AUTOBACKUP ON;', "BACKUP DATABASE FORMAT '/sauvegardes/%U';");
  sql('INSERT INTO gifts VALUES (2);', 'COMMIT;');
  rman("BACKUP ARCHIVELOG ALL FORMAT '/sauvegardes/%U';");
  sql('INSERT INTO gifts VALUES (3);', 'COMMIT;', 'SHUTDOWN ABORT');
  const logs = [...lab.sh(lab.prod, 'find /u01/app/oracle -name "1_*.dbf"').matchAll(/\S+\.dbf/g)].map(match => match[0]);
  for (const file of [`${DATA}/*`, ...logs]) lab.sh(lab.prod, `rm ${file}`);
});

const recoverFrom = (which: 'oldest' | 'newest'): string => {
  const autobackups = lab.sh(lab.prod, 'ls /sauvegardes').split(/\s+/).filter(name => name.startsWith('c-')).sort();
  expect(autobackups).toHaveLength(2);
  rman('STARTUP NOMOUNT;', `RESTORE CONTROLFILE FROM '/sauvegardes/${autobackups.at(which === 'oldest' ? 0 : -1)}';`, 'ALTER DATABASE MOUNT;');
  return rman('RESTORE DATABASE;', 'RECOVER DATABASE;');
};

it('WITNESS — RECOVER stops where the backed-up redo stops', () => {
  expect(recoverFrom('newest')).toMatch(/RMAN-06054: media recovery requesting unknown archived log for thread 1 with sequence \d+ and starting SCN of \d+/);
});

it('a plain OPEN is refused', () => {
  recoverFrom('newest');
  expect(sql('ALTER DATABASE OPEN;')).toContain('ORA-01589');
});

it('OPEN RESETLOGS opens it; the row committed after the last backed-up log is lost', () => {
  recoverFrom('newest');
  expect(sql('ALTER DATABASE OPEN RESETLOGS;')).toContain('Database altered.');
  const rows = sql('SELECT id FROM gifts ORDER BY id;');
  expect(rows).toMatch(/^\s+1$/m);
  expect(rows).toMatch(/^\s+2$/m);
  expect(rows).not.toMatch(/^\s+3$/m);
});

it('with a control file that does not know the log backup, no redo is applied and OPEN RESETLOGS is refused', () => {
  expect(recoverFrom('oldest')).toContain('RMAN-06054');
  expect(sql('ALTER DATABASE OPEN RESETLOGS;')).toContain('ORA-01194: file 1 needs more recovery to be consistent');
});
