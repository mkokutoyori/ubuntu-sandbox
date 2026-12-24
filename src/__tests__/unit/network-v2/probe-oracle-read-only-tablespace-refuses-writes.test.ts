/**
 * A table whose tablespace is READ ONLY can be read but not written: INSERT, UPDATE and DELETE fail with ORA-00372 ("file %s cannot be modified at this time", whose cause names a read only tablespace) followed by
 * ORA-01110 naming the data file, both texts from the official error pages. Before the fix the simulator stored the READ ONLY status, refused new segments in it (ORA-01647) and wrote the rows anyway.
 * Discriminated with git stash on src/database: 2 of 5 cases fall (INSERT, UPDATE/DELETE). Pass either way: the witness (an insert before READ ONLY), reads of the read-only table, and an OFFLINE tablespace still
 * answering ORA-00376 (its message moved to the catalogue unchanged).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;
const sql = (statement: string): string => lab.sql(lab.prod, statement);
const REFUSED = /ORA-00372: file 4 cannot be modified at this time\nORA-01110: data file 4: '\S+users01\.dbf'/;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('CREATE TABLE system.notes (id NUMBER, texte VARCHAR2(20)) TABLESPACE users;');
});

describe('a read-only tablespace refuses writes', () => {
  it('WITNESS: a read-write tablespace takes the insert', () => {
    expect(sql("INSERT INTO system.notes VALUES (1, 'avant');")).toContain('1 row created.');
  });

  it('INSERT is refused with ORA-00372 and ORA-01110', () => {
    sql('ALTER TABLESPACE users READ ONLY;');
    const answer = sql("INSERT INTO system.notes VALUES (2, 'pendant');");
    expect(answer).toMatch(REFUSED);
    expect(answer).not.toContain('row created');
  });

  it('UPDATE and DELETE are refused too', () => {
    sql("INSERT INTO system.notes VALUES (1, 'avant');");
    sql('COMMIT;');
    sql('ALTER TABLESPACE users READ ONLY;');
    expect(sql("UPDATE system.notes SET texte = 'change';")).toMatch(REFUSED);
    expect(sql('DELETE FROM system.notes;')).toMatch(REFUSED);
    expect(sql('SELECT texte FROM system.notes;')).toMatch(/^avant$/m);
  });

  it('reads still work, and READ WRITE gives the writes back', () => {
    sql("INSERT INTO system.notes VALUES (1, 'avant');");
    sql('COMMIT;');
    sql('ALTER TABLESPACE users READ ONLY;');
    expect(sql('SELECT COUNT(*) FROM system.notes;')).toMatch(/^\s+1$/m);
    sql('ALTER TABLESPACE users READ WRITE;');
    expect(sql("INSERT INTO system.notes VALUES (2, 'apres');")).toContain('1 row created.');
  });

  it('an OFFLINE tablespace still answers ORA-00376', () => {
    sql('ALTER TABLESPACE users OFFLINE;');
    expect(sql("INSERT INTO system.notes VALUES (3, 'hors ligne');")).toMatch(/ORA-00376: file 4 cannot be read at this time\nORA-01110: data file 4: '\S+users01\.dbf'/);
  });
});
