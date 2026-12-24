/*
 * RMAN's view of the disk answered an absent file with an empty one. `BACKUP ARCHIVELOG ALL DELETE INPUT` removes the archived
 * log, whose redo is still in its online group: RECOVER read the missing file as an archived log without redo, preferred it to
 * the online group, said "media recovery complete" and lost the committed change (the Lumiere lab showed a stock of 120
 * instead of 115). An absent file is now a read error (ORA-27037), and the online group is read.
 * Before the fix 2 of the 3 cases fail; the WITNESS (the archived log is still on disk) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  lab = await buildRmanLab();
});

const rman = (script: string): string => lab.sh(lab.prod, `printf '${script}\\n' | rman target /`);
const sql = (statement: string): string => lab.sql(lab.prod, statement);

function stockAfterRecovery(sales: number, archiveBackup: string): string {
  rman('SHUTDOWN IMMEDIATE;\\nSTARTUP MOUNT;\\nSQL "ALTER DATABASE ARCHIVELOG";\\nALTER DATABASE OPEN;');
  sql('CREATE TABLE products (id NUMBER, stock NUMBER) TABLESPACE users;');
  sql('INSERT INTO products VALUES (1, 120);\nCOMMIT;');
  rman('BACKUP DATABASE;');
  for (let sale = 0; sale < sales; sale++) sql('UPDATE products SET stock = stock - 5 WHERE id = 1;\nCOMMIT;');
  sql('ALTER SYSTEM SWITCH LOGFILE;');
  rman(archiveBackup);
  lab.sh(lab.prod, 'rm -f /u01/app/oracle/oradata/ORCL/users01.dbf');
  rman('SHUTDOWN ABORT;');
  rman('STARTUP MOUNT;');
  expect(rman('RESTORE DATAFILE 4;\\nRECOVER DATAFILE 4;')).toContain('media recovery complete');
  sql('ALTER DATABASE OPEN;');
  return sql('SELECT stock FROM products WHERE id = 1;');
}

describe('RECOVER when the archived log was deleted after its backup but is still online', () => {
  it('keeps the committed change', () => {
    expect(stockAfterRecovery(1, 'BACKUP ARCHIVELOG ALL DELETE INPUT;')).toMatch(/\b115\b/);
  });

  it('keeps every committed change', () => {
    expect(stockAfterRecovery(3, 'BACKUP ARCHIVELOG ALL DELETE INPUT;')).toMatch(/\b105\b/);
  });

  it('WITNESS: with the archived log still on disk the change was already kept', () => {
    expect(stockAfterRecovery(1, 'BACKUP ARCHIVELOG ALL;')).toMatch(/\b115\b/);
  });
});
