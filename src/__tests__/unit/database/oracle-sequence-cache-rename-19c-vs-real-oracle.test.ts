/**
 * Measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b135 and b137: a CYCLE sequence whose CACHE exceeds CEIL((MAXVALUE-MINVALUE)/ABS(INCREMENT)) is ORA-04013 (CREATE and ALTER, a NOCYCLE one is free), ORA-08004 reads "sequence X.NEXTVAL exceeds MAXVALUE and cannot be instantiated" (lower case, no final period; the 23ai text was capitalised and ended with a period), RENAME works on a sequence and discards the cached values, and a cache block is cut where the sequence wraps (a descending 1..10 cycle cached by 3 hands 2, 1, 10 then, after the RENAME, 7).
 * Discrimination (git stash -- src/database): 6 of 8 cases fail before; the witnesses (a NOCYCLE sequence may cache 20, a cycle cache at the limit) pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('19c sequence cache, cycle and RENAME', () => {
  it('WITNESS: a NOCYCLE sequence may cache more than its range', async () => {
    expect(await sql('create sequence c##z_a maxvalue 10 cache 20;')).toContain('Sequence created.');
  });

  it('WITNESS: a cycle cache at the limit is accepted', async () => {
    expect(await sql('create sequence c##z_a maxvalue 10 cycle cache 9;')).toContain('Sequence created.');
  });

  it.each([
    ['create sequence c##z_a maxvalue 10 cycle cache 10;'],
    ['create sequence c##z_a maxvalue 100 cycle cache 200;'],
  ])('%s is ORA-04013', async statement => {
    expect(await sql(statement)).toContain('ORA-04013: number to CACHE must be less than one cycle');
  });

  it('ALTER SEQUENCE to a cache beyond one cycle is ORA-04013', async () => {
    expect(await sql('create sequence c##z_a maxvalue 10 cycle cache 9;', 'alter sequence c##z_a cache 20;')).toContain('ORA-04013');
  });

  it('ORA-08004 is spelled as 19c does', async () => {
    const out = await sql('create sequence c##z_a start with 1 maxvalue 2 minvalue 0 nocache;', 'select c##z_a.nextval from dual;', 'select c##z_a.nextval from dual;', 'select c##z_a.nextval from dual;');
    expect(out).toContain('ORA-08004: sequence C##Z_A.NEXTVAL exceeds MAXVALUE and cannot be instantiated\n');
  });

  it('RENAME moves a sequence and discards the cached values of a wrapped cache block', async () => {
    const out = flat(await sql('create sequence c##z_h minvalue 1 maxvalue 10 increment by -1 start with 2 cycle cache 3;', ...Array(3).fill('select c##z_h.nextval from dual;'), 'rename c##z_h to c##z_i;', 'select c##z_i.nextval from dual;'));
    expect(out).toContain('Table renamed.');
    expect(out).toMatch(/ 2 1 10 Table renamed\. 7 $/);
  });

  it('a renamed sequence is gone under its old name', async () => {
    expect(await sql('create sequence c##z_h;', 'rename c##z_h to c##z_i;', 'select c##z_h.nextval from dual;')).toContain('ORA-02289: sequence does not exist');
  });
});
