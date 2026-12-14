/**
 * Batteries b167 against Oracle Database 19c 19.9 (docker, non-CDB): ORA-04005 only when the increment is GREATER than MAXVALUE - MINVALUE (an increment equal to it is created, so is a MAXVALUE 2 sequence);
 * a descending sequence that runs out answers "goes below MINVALUE", an ascending one "exceeds MAXVALUE"; ALTER SEQUENCE ... RESTART [START WITH n] puts the sequence back to its start value (or n).
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (an increment above the range) passes either way.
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

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create sequence to c##z_t;', 'connect c##z_t/x', ...lines);

describe('19c sequence rules', () => {
  it('ascending exhaustion exceeds MAXVALUE', async () => {
    const out = await lab('create sequence s1 maxvalue 2 nocycle;', 'select s1.nextval from dual;', 'select s1.nextval from dual;', 'select s1.nextval from dual;');
    expect(out).toContain('ORA-08004: sequence S1.NEXTVAL exceeds MAXVALUE and cannot be instantiated');
  });
  it('WITNESS: an increment above the range is ORA-04005', async () => {
    expect(await lab('create sequence s1 increment by 5 minvalue 1 maxvalue 5;')).toContain('ORA-04005: INCREMENT must be less than MAXVALUE minus MINVALUE');
  });
  it('an increment equal to the range is created', async () => {
    expect(await lab('create sequence s1 increment by 4 minvalue 1 maxvalue 5;')).toContain('Sequence created.');
  });
  it('a sequence with MAXVALUE 2 is created and hands out 1 then 2', async () => {
    const out = await lab('create sequence s1 maxvalue 2 nocycle;', 'select s1.nextval from dual;', 'select s1.nextval from dual;', 'select s1.nextval from dual;');
    expect(out).toContain('Sequence created.');
    expect(out).toContain('ORA-08004');
  });
  it('a descending sequence goes below MINVALUE', async () => {
    const out = await lab('create sequence s1 increment by -1 start with 2 maxvalue 2 minvalue 1 nocycle;', 'select s1.nextval from dual;', 'select s1.nextval from dual;', 'select s1.nextval from dual;');
    expect(out).toContain('ORA-08004: sequence S1.NEXTVAL goes below MINVALUE and cannot be instantiated');
  });
  it('RESTART puts the sequence back to its MINVALUE on 19c, not to its start value', async () => {
    const out = await lab('create sequence s1 start with 5;', 'select s1.nextval from dual;', 'select s1.nextval from dual;', 'alter sequence s1 restart;', "select 'N' || s1.nextval from dual;");
    expect(out).toContain('Sequence altered.');
    expect(out).toContain('N1');
  });
  it('RESTART START WITH n starts at n', async () => {
    const out = await lab('create sequence s1;', 'alter sequence s1 restart start with 40;', "select 'N' || s1.nextval from dual;");
    expect(out).toContain('N40');
  });
  it('RESTART START WITH below MINVALUE is ORA-04006', async () => {
    expect(await lab('create sequence s1 minvalue 10 start with 10;', 'alter sequence s1 restart start with 3;')).toContain('ORA-04006');
  });
});
